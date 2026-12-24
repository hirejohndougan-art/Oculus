/**
 * `npm run hub:check` (S-612, D-880): asks the Local Contexts Hub for one
 * project with a person's own API key, exactly as Oculus would, and says
 * plainly whether each thing Oculus assumes matches: the project's address,
 * the header the key goes in, and the names of the fields it reads. For
 * trying the Hub's sandbox before the fetch is turned on.
 *
 *   npm run hub:check                      a project of the key's own account
 *   npm run hub:check -- <project ID>      this project
 *   npm run hub:check -- --live [ID]       the live Hub instead of the sandbox
 *   npm run hub:check -- --organization <organization ID> [ID]
 *                                          that organization's own key (S-877)
 *
 * The key is asked for (typing isn't shown), or read from
 * `OCULUS_LOCAL_CONTEXTS_API_KEY`, or with `--organization` from that
 * organization's entry in `OCULUS_LOCAL_CONTEXTS_API_KEYS`. It goes only to the Hub's one host over
 * HTTPS, is stored nowhere and is **never printed**; anything the Hub sends
 * back is shown as field names only, and one that holds the key isn't shown.
 * It reads and changes nothing in Oculus: no database, no settings.
 *
 * Exit codes: 0 everything seen matches, 1 something doesn't (or couldn't be
 * checked), 2 usage.
 */
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  HUB_HOSTS,
  HUB_KEY_HEADER,
  MAX_HUB_REPLY_BYTES,
  hubProjectId,
  hubProjectUrl,
  labelsFromHubProject,
  type HubHost,
} from "@oculus/core/local-contexts-hub";
import { terminalAsk, type Ask } from "@oculus/db";
import {
  HUB_TIMEOUT_MS,
  LOCAL_CONTEXTS_KEYS_ENV,
  localContextsOptions,
  localContextsOwnKeys,
} from "./local-contexts-api.js";
import { httpsGet, type HttpGet } from "./update-github.js";

export interface HubCheckIo {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  readonly ask: Ask;
}

const USAGE =
  "Usage: npm run hub:check -- [--live] [--organization <organization ID>] [project ID]";

/** The other place Django REST Framework services commonly take a key. */
const OTHER_HEADER = "authorization";

type Json = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);

interface Answer {
  /** The HTTP status, or 0 when there was no answer. */
  readonly status: number;
  readonly json?: unknown;
}

async function ask(
  get: HttpGet,
  url: URL,
  headers: Readonly<Record<string, string>>,
): Promise<Answer> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, HUB_TIMEOUT_MS);
  try {
    const answer = await get(
      url,
      { accept: "application/json", "user-agent": "Oculus (collections software)", ...headers },
      controller.signal,
    );
    try {
      if (answer.status !== 200) return { status: answer.status };
      const parts: Buffer[] = [];
      let size = 0;
      for await (const chunk of answer.body) {
        size += chunk.length;
        if (size > MAX_HUB_REPLY_BYTES) return { status: 200 };
        parts.push(chunk);
      }
      try {
        return { status: 200, json: JSON.parse(Buffer.concat(parts).toString("utf8")) as unknown };
      } catch {
        return { status: 200 };
      }
    } finally {
      answer.close();
    }
  } catch {
    // Never the error's own words: they could hold what was sent.
    return { status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/** A reply's field names, plain ones only, never one holding the key. */
function fieldNames(value: Json, key: string): string {
  const names = Object.keys(value).filter(
    (n) => /^[A-Za-z][A-Za-z0-9_-]{0,39}$/u.test(n) && !n.includes(key),
  );
  return names.length === 0 ? "none" : names.slice(0, 40).join(", ");
}

/** One checked thing: what Oculus uses, and whether the Hub has it. */
class Report {
  failed = false;
  constructor(private readonly out: (line: string) => void) {}
  matches(what: string, detail: string): void {
    this.out(`MATCHES        ${what}: ${detail}`);
  }
  differs(what: string, detail: string): void {
    this.failed = true;
    this.out(`DOESN'T MATCH  ${what}: ${detail}`);
  }
  unseen(what: string, detail: string): void {
    this.failed = true;
    this.out(`NOT CHECKED    ${what}: ${detail}`);
  }
}

/** The first field of `names` the object has. */
const has = (obj: Json, names: readonly string[]): string | undefined =>
  names.find((n) => Object.hasOwn(obj, n));

function checkProject(reply: Json, id: string, key: string, report: Report): void {
  const seen = (what: string, obj: Json, names: readonly string[]): void => {
    const found = has(obj, names);
    if (found === undefined) {
      report.differs(
        what,
        `Oculus reads ${names.join(" or ")}; the Hub sent ${fieldNames(obj, key)}`,
      );
    } else report.matches(what, found);
  };
  seen("Field for the project's title", reply, ["title"]);
  const lists = [
    ["TK Labels", ["tk_labels", "tklabels"]],
    ["BC Labels", ["bc_labels", "bclabels"]],
    ["Notices", ["notice", "notices"]],
  ] as const;
  // A project has Labels or Notices, so one list may rightly be missing.
  const present = lists.flatMap(([what, names]) => {
    const name = has(reply, names);
    return name === undefined ? [] : [{ what, name }];
  });
  if (present.length === 0) {
    report.differs(
      "Fields for Labels and Notices",
      `Oculus reads tk_labels, bc_labels and notice; the Hub sent ${fieldNames(reply, key)}`,
    );
  }
  let labels = 0;
  let notices = 0;
  for (const { what, name } of present) {
    const value = reply[name];
    if (value === null) continue;
    if (!Array.isArray(value)) {
      report.differs(`Field for ${what}`, `${name} is there, but isn't a list`);
      continue;
    }
    report.matches(`Field for ${what}`, `${name} (${String(value.length)} on this project)`);
    const first: unknown = value.find(isObject);
    if (!isObject(first)) continue;
    if (what === "Notices") {
      notices += value.length;
      seen("Field for a Notice's type", first, ["notice_type", "name"]);
      continue;
    }
    labels += value.length;
    if (labels > value.length) continue; // both kinds of Label have the same fields
    seen("Field for a Label's type", first, ["label_type", "name"]);
    seen("Field for a Label's community", first, ["community"]);
    seen("Field for a Label's wording", first, ["label_text", "default_text"]);
    seen("Field for a Label's language", first, ["language_tag"]);
  }
  if (labels === 0) {
    report.unseen(
      "Fields inside a Label",
      "this project has no Labels; run it again with the ID of a project that has some",
    );
  }
  const read = labelsFromHubProject(reply, id);
  if (read !== undefined && labels + notices > 0) {
    const total = read.labels.length + read.unmatched.length;
    if (read.unmatched.length > 0) {
      report.differs(
        "Labels and Notices Oculus recognizes",
        `${String(read.labels.length)} of ${String(total)}`,
      );
    } else if (read.labels.length === 0) {
      report.differs("Labels and Notices Oculus recognizes", "none");
    } else {
      report.matches("Labels and Notices Oculus recognizes", `all ${String(read.labels.length)}`);
    }
  }
}

/** Runs the check; returns the exit code. */
export async function runHubCheck(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  io: HubCheckIo,
  get: HttpGet = httpsGet,
): Promise<number> {
  const rest = args.filter((a) => a !== "--live");
  const host: HubHost = args.includes("--live") ? "live" : "sandbox";
  // --organization <ID>: that organization's own key (S-877).
  const at = rest.indexOf("--organization");
  let organization: string | undefined;
  if (at >= 0) {
    const named = (rest[at + 1] ?? "").trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(named)) {
      io.err(USAGE);
      io.err("An organization ID looks like 8-4-4-4-12 letters and digits.");
      return 2;
    }
    organization = named;
    rest.splice(at, 2);
  }
  let id = rest[0] === undefined ? undefined : hubProjectId(rest[0]);
  if (rest.length > 1 || (rest.length === 1 && id === undefined)) {
    io.err(USAGE);
    // What was typed isn't repeated: it could be the key.
    if (rest.length === 1) io.err("A project ID looks like 8-4-4-4-12 letters and digits.");
    return 2;
  }
  let fromEnv = (env.OCULUS_LOCAL_CONTEXTS_API_KEY ?? "").trim();
  if (organization !== undefined) {
    const own = localContextsOwnKeys(env);
    fromEnv = own.keys.get(organization) ?? "";
    if (fromEnv === "") {
      io.out(
        own.malformed
          ? `${LOCAL_CONTEXTS_KEYS_ENV} has an entry that can't be read, so this organization's key wasn't found there.`
          : `${LOCAL_CONTEXTS_KEYS_ENV} has no key for this organization.`,
      );
    }
  }
  const typed =
    fromEnv ||
    (await io.ask("Your Local Contexts Hub API key (not shown as you type): ", { secret: true }));
  const key = localContextsOptions({ OCULUS_LOCAL_CONTEXTS_API_KEY: typed }).apiKey;
  if (key === undefined) {
    io.err("That isn't a usable API key. Copy it again from your Hub account's settings.");
    return 2;
  }
  io.out(`Asking ${HUB_HOSTS[host]} (${host === "live" ? "the live Hub" : "the sandbox"}).`);
  io.out("Your key is sent only there and is never shown or kept.");
  io.out("");

  const report = new Report(io.out);
  const headers = { [HUB_KEY_HEADER]: key };
  // No ID given: the key's own list of projects has one.
  const listUrl = new URL(`https://${HUB_HOSTS[host]}/api/v2/projects/`);
  if (id === undefined) {
    const list = await ask(get, listUrl, headers);
    const rows = isObject(list.json) ? list.json.results : list.json;
    const first: unknown = Array.isArray(rows)
      ? rows.find((r) => isObject(r) && hubProjectId(r.unique_id) !== undefined)
      : undefined;
    id = isObject(first) ? hubProjectId(first.unique_id) : undefined;
    if (id === undefined) {
      if (list.status === 401 || list.status === 403) {
        await refused(listUrl);
      } else if (list.status === 0) {
        report.unseen("Everything", "the Hub didn't answer; check the connection and try again");
      } else {
        report.unseen(
          "Everything",
          `no project was found with this key (the Hub answered ${String(list.status)}); run it again with a project's ID`,
        );
      }
      return finish();
    }
  }

  const url = hubProjectUrl(id, host);
  const got = await ask(get, url, headers);
  if (got.status === 401 || got.status === 403) await refused(url);
  else if (got.status === 0) {
    report.unseen("Everything", "the Hub didn't answer; check the connection and try again");
  } else if (got.status === 404) {
    report.differs(
      "Project address",
      `/api/v2/projects/<ID>/ answered 404: the address is wrong, or this project is private or on the ${host === "live" ? "sandbox" : "live Hub"}`,
    );
  } else if (got.status >= 300 && got.status < 400) {
    report.differs("Project address", `the Hub sends /api/v2/projects/<ID>/ somewhere else`);
  } else if (got.status !== 200) {
    report.unseen("Everything", `the Hub answered ${String(got.status)}; try again later`);
  } else if (!isObject(got.json)) {
    report.differs("Project address", "it answered, but not with a project");
  } else {
    report.matches("Project address", "/api/v2/projects/<ID>/");
    // The key's header only counts as right if the Hub refuses without it.
    const without = await ask(get, url, {});
    if (without.status === 401 || without.status === 403 || without.status === 404) {
      report.matches("Header for the key", HUB_KEY_HEADER);
    } else {
      report.unseen(
        "Header for the key",
        "this project can be read without a key; run it again with the ID of a project the Hub asks a key for",
      );
    }
    if (hubProjectId(got.json.unique_id) === id) {
      report.matches("Field for the project's ID", "unique_id");
      checkProject(got.json, id, key, report);
    } else {
      report.differs(
        "Field for the project's ID",
        `Oculus reads unique_id; the Hub sent ${fieldNames(got.json, key)}`,
      );
    }
  }
  return finish();

  /** The Hub refused: is it the header or the key? */
  async function refused(at: URL): Promise<void> {
    const other = await ask(get, at, { [OTHER_HEADER]: `Api-Key ${key ?? ""}` });
    if (other.status === 200) {
      report.differs(
        "Header for the key",
        `the Hub takes it as "Authorization: Api-Key …", not ${HUB_KEY_HEADER}`,
      );
    } else {
      report.unseen(
        "Header for the key",
        `the Hub refused the key, in ${HUB_KEY_HEADER} and as "Authorization: Api-Key …"; check that the key is from the ${host === "live" ? "live Hub" : "sandbox"} and still active`,
      );
    }
  }

  function finish(): number {
    io.out("");
    io.out(
      report.failed
        ? "Not everything matches yet. Give these lines to whoever looks after Oculus; they hold no key."
        : "Everything matches: the Local Contexts fetch can be turned on.",
    );
    return report.failed ? 1 : 0;
  }
}

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const terminal = terminalAsk();
  process.exitCode = await runHubCheck(process.argv.slice(2), process.env, {
    out: (line) => {
      console.log(line);
    },
    err: (line) => {
      console.error(line);
    },
    ask: terminal.ask,
  });
  terminal.close();
}
