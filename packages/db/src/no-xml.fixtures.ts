/**
 * A database without XML, for tests (S-327, D-347): SiteGround's PostgreSQL
 * is built without libxml, so every XML function fails there with
 * `unsupported XML feature` (SQLSTATE 0A000). The test server has libxml, so
 * this wraps a connection, pool or session and refuses any statement that
 * calls an XML function or casts to `xml`, exactly as such a server would.
 */
import type { Queryable } from "./client.js";

/** SQL that needs libxml: the XML functions, the xml type and XMLTABLE. */
export const XML_SQL =
  /\b(?:xpath(?:_exists)?|xmlexists|xmlparse|xmlelement|xmlforest|xmlagg|xmlconcat|xmlserialize|xmlroot|xmlpi|xmlcomment|xmltable|xmltext|xml_is_well_formed\w*|(?:query|table|cursor|schema|database)_to_xml\w*)\s*\(|xmlattributes\s*\(|\bis\s+(?:not\s+)?document\b|\bas\s+(?:pg_catalog\s*\.\s*)?xml\b|\bxml\s+'|::\s*(?:pg_catalog\s*\.\s*)?xml\b/i;

/** The error a server built without libxml gives. */
export class UnsupportedXmlError extends Error {
  readonly code = "0A000";
  constructor() {
    super("unsupported XML feature");
  }
}

function refuse(text: unknown): void {
  if (typeof text === "string" && XML_SQL.test(text)) throw new UnsupportedXmlError();
  if (typeof text === "object" && text !== null && "text" in text) {
    refuse(text.text);
  }
}

/** Statements seen by wrapped connections whose SQL would need libxml (should stay empty). */
export const xmlStatementsSeen: string[] = [];

/**
 * `target` with every query, statement, script and transaction checked first.
 * Methods are bound to the original, so private fields keep working.
 */
export function withoutXml<T extends object>(target: T): T {
  return new Proxy(target, {
    get(object, key) {
      const value: unknown = Reflect.get(object, key, object);
      if (typeof value !== "function") return value;
      const method = value as (...args: unknown[]) => unknown;
      if (key === "transaction") {
        return (work: (tx: Queryable) => Promise<unknown>) =>
          method.call(object, (tx: Queryable) => work(withoutXml(tx)));
      }
      if (key === "rows" || key === "execute" || key === "runScript" || key === "control") {
        return (query: unknown, ...rest: unknown[]) => {
          try {
            refuse(query);
          } catch (error) {
            if (!(error instanceof Error)) throw error;
            xmlStatementsSeen.push(
              typeof query === "string" ? query : String((query as { text?: unknown }).text),
            );
            return Promise.reject(error);
          }
          return method.call(object, query, ...rest);
        };
      }
      return method.bind(object);
    },
  });
}
