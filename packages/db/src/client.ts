/**
 * The only file that calls the `pg` driver's `query` (D-050, enforced by lint).
 *
 * Every query sent from here is an `Sql` value made by the `sql` tag and goes
 * through the extended protocol (text and parameters sent separately, one
 * statement only). The two exceptions are internal and not exported from the
 * package: `runScript`, which runs a whole migration file from
 * `packages/db/migrations` for the runner, and `createDatabase` /
 * `dropDatabase`, which take only names matching `DATABASE_NAME`.
 *
 * Type parsers are set explicitly (D-050): `int8` and `numeric` come back as
 * strings (never lossy numbers), and `date`, `timestamp`, `timestamptz` and
 * `interval` come back as the server's text, never as JavaScript Dates, so a
 * day stays the day D-008 stored. Sessions use UTC, ISO dates and ISO 8601
 * intervals so that text is the same on every server.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import pg from "pg";
import { isSql, sql, type Sql } from "./sql.js";
import { resolveConnection } from "./backup-connection.js";
import { passwordFromEnvironment, type PasswordLookup } from "./password-file.js";

/** A row as `pg` returns it. */
export type Row = object;

export interface Queryable {
  /** Runs a query and returns its rows. */
  rows<R extends Row = Row>(query: Sql): Promise<R[]>;
  /** Runs a statement and returns the number of rows it touched. */
  execute(query: Sql): Promise<number>;
}

export interface Database extends Queryable {
  /**
   * Runs `work` in one Read Committed transaction (whatever the server's
   * default): committed if it resolves, rolled back if it throws.
   */
  transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T>;
  /** Closes every connection. */
  close(): Promise<void>;
}

export interface DatabaseOptions {
  /** Most connections in the pool (default 10). */
  max?: number;
  /** Name shown in pg_stat_activity. */
  applicationName?: string;
  /** Give up connecting after this long (default: the URL's `connect_timeout`, else never). */
  connectionTimeoutMillis?: number;
  /**
   * Give up on a query the server doesn't answer within this long (pg's
   * `query_timeout`, S-051). Set it above every `statement_timeout` the pool's
   * work uses, so it only fires when the server or network has stopped.
   */
  queryTimeoutMillis?: number;
  /**
   * Session defaults sent when each connection opens (S-063): the server's
   * `lock_timeout`, `statement_timeout` and
   * `idle_in_transaction_session_timeout`, in milliseconds. A `SET LOCAL` or
   * `set_config(…, true)` in a transaction still overrides them for that
   * transaction. Left out, the role's or server's own setting applies.
   */
  lockTimeoutMillis?: number;
  statementTimeoutMillis?: number;
  idleInTransactionTimeoutMillis?: number;
}

const OID = {
  int8: 20,
  numeric: 1700,
  date: 1082,
  timestamp: 1114,
  timestamptz: 1184,
  interval: 1186,
  textArray: 1009,
  int8Array: 1016,
  numericArray: 1231,
  dateArray: 1182,
  timestampArray: 1115,
  timestamptzArray: 1185,
  intervalArray: 1187,
} as const;

const asText = (value: string): string => value;
/** pg's own parsers, looked up by plain OID number. */
const builtinParser = pg.types.getTypeParser as (
  oid: number,
  format: "text" | "binary",
) => (value: string) => unknown;
const textArrayParser = builtinParser(OID.textArray, "text");

const TEXT_TYPES = new Set<number>([
  OID.int8,
  OID.numeric,
  OID.date,
  OID.timestamp,
  OID.timestamptz,
  OID.interval,
]);
const TEXT_ARRAY_TYPES = new Set<number>([
  OID.int8Array,
  OID.numericArray,
  OID.dateArray,
  OID.timestampArray,
  OID.timestamptzArray,
  OID.intervalArray,
]);

/** The type parsers every Oculus connection uses (not pg's global ones). */
export const typeParsers = {
  getTypeParser(oid: number, format?: "text" | "binary"): (value: string) => unknown {
    if (format !== "binary") {
      if (TEXT_TYPES.has(oid)) return asText;
      if (TEXT_ARRAY_TYPES.has(oid)) return textArrayParser;
    }
    return builtinParser(oid, format ?? "text");
  },
};

/** Server settings for every session (the server's own text formats). */
export const SESSION_OPTIONS = "-c TimeZone=UTC -c DateStyle=ISO,YMD -c IntervalStyle=iso_8601";

/**
 * A connection given field by field rather than as a URL: what backup and
 * restore use, so the driver connects to exactly what pg_dump and pg_restore
 * are told (D-064). TLS options are Node's (`tls.connect`).
 */
export interface ConnectionSettings {
  host: string;
  port: number;
  database: string;
  user: string;
  /** Absent: PGPASSWORD or the password file, as libpq does. */
  password?: string;
  ssl:
    | false
    | {
        rejectUnauthorized: true;
        ca?: string;
        cert?: string;
        key?: string;
        /** Only for verify-ca: the chain is checked, the host name is not. */
        checkServerIdentity?: () => undefined;
      };
  connectionTimeoutMillis?: number;
}

/** A connection URL (from the environment, never the repo) or settings. */
export type ConnectionTarget = string | ConnectionSettings;

/**
 * The driver's settings for a target. A URL is never handed to the driver as
 * `connectionString`: node-pg would connect without TLS when it has no
 * `sslmode`, and without checking the certificate for `no-verify` or libpq's
 * `require`, and would take keywords such as `options`. Every URL (migrations,
 * cleanup, the app, as well as backups) goes through `resolveConnection`, so
 * one rule holds everywhere (D-064, S-017): a socket or this machine may skip
 * TLS; any other host always gets a verified certificate.
 */
/**
 * pg 8 calls a password function with its connection parameters and takes
 * `undefined` as "no password" (lib/client.js `_getPassword`); @types/pg
 * types it as taking nothing and always giving a string.
 */
const driverPassword = ((info: PasswordLookup) =>
  passwordFromEnvironment(info)) as unknown as () => Promise<string>;

export function clientConfig(target: ConnectionTarget): pg.ClientConfig {
  const common = { types: typeParsers, options: SESSION_OPTIONS };
  const settings = typeof target === "string" ? resolveConnection(target).node : target;
  // No password of its own: PGPASSWORD or the password file, read here
  // rather than by pg's deprecated pgpass path (S-034d, D-127).
  if (settings.password === undefined) {
    return { ...settings, password: driverPassword, ...common };
  }
  return { ...settings, ...common };
}

/**
 * Always the extended protocol, even with no values: pg would otherwise send a
 * value-less query with the simple protocol, which runs several statements.
 * (`queryMode` is in pg 8.x but missing from @types/pg.)
 */
function checked(query: Sql): pg.QueryConfig {
  if (!isSql(query)) throw new TypeError("Queries must be made with the sql tag.");
  const config: pg.QueryConfig & { queryMode: "extended" } = {
    text: query.text,
    values: query.values,
    queryMode: "extended",
  };
  return config;
}

function queryable(target: pg.Pool | pg.PoolClient | pg.Client): Queryable {
  return {
    async rows<R extends Row = Row>(query: Sql): Promise<R[]> {
      const result = await target.query(checked(query));
      return result.rows as R[];
    },
    async execute(query: Sql): Promise<number> {
      const result = await target.query(checked(query));
      return result.rowCount ?? 0;
    },
  };
}

/**
 * A transaction's connection was lost while it ran: nothing of it is
 * committed unless the server got the COMMIT (then it may be). The cause is
 * the driver's error, for the server log only. `code` is SQLSTATE 08006
 * (connection_failure), so callers that map database errors by code can.
 */
export class ConnectionLostError extends Error {
  readonly code = "08006";
  constructor(cause: unknown) {
    super("The database connection was lost during a transaction.", { cause });
    this.name = "ConnectionLostError";
  }
}

/**
 * A transaction whose connection the server ended for sitting idle in it
 * past `idle_in_transaction_session_timeout` (SQLSTATE 25P03; S-104). A
 * time limit that ran out, not a database that failed: `isDatabaseTimeout`
 * is true for it, so public routes answer `503 busy` (with OAI-PMH's
 * `Retry-After`), not `unavailable`. It is still a lost connection
 * (`ConnectionLostError`, SQLSTATE 08006), and never a statement's own
 * timeout (57014): the read may have waited behind another's JS work, so
 * nothing is concluded about what it was reading.
 */
export class IdleLimitError extends ConnectionLostError {
  constructor(cause: unknown) {
    super(cause);
    this.name = "IdleLimitError";
    this.message = "The server ended a connection left idle in its transaction too long.";
  }
}

/** Whether the server sent `error` to end a connection idle in its transaction (25P03). */
function isIdleEnd(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && (error as { code?: unknown }).code === "25P03"
  );
}

/** The error for a transaction whose connection was lost with `cause`. */
function lostWith(cause: unknown): ConnectionLostError {
  return isIdleEnd(cause) ? new IdleLimitError(cause) : new ConnectionLostError(cause);
}

/**
 * A read stopped by its own time limit on the client's side (S-043b): the
 * JS work between two of a public read's statements (or before its COMMIT)
 * took longer than the read's limit, so the connection sat idle in its
 * transaction that long. It carries SQLSTATE 57014 (query_canceled), as a
 * statement past `statement_timeout` does, so `isDatabaseTimeout` (and
 * `isDatabaseFailure`) read both the same way: `503 busy` on public routes.
 *
 * `own` is false when the time ran out because the read first waited for a
 * pooled connection (S-104: the wait is inside the read's whole budget) or
 * was given less than its own budget (S-105: `budgetCut`), so nothing is
 * concluded about what it was reading.
 */
export class TimeLimitError extends Error {
  readonly code = "57014";
  readonly own: boolean;
  constructor(
    message = "A read ran past its time limit between its statements.",
    options: { readonly own?: boolean; readonly cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "TimeLimitError";
    this.own = options.own ?? true;
  }
}

/** pg's own errors for a connection that failed or ended (they carry no code). */
const CONNECTION_FAILURES = new Set([
  "Connection terminated",
  "Connection terminated unexpectedly",
  "Connection terminated due to connection timeout",
  "timeout exceeded when trying to connect",
  "timeout expired",
  "Query read timeout",
  "Client has encountered a connection error and is not queryable",
  "The server does not support SSL connections",
  "There was an error establishing an SSL connection",
]);

/**
 * SQLSTATE classes that mean the database or the connection failed, not the
 * query (S-016): 08 connection exception, 40 transaction rollback (deadlock,
 * serialization), 53 insufficient resources, 57 operator intervention
 * (shutdown, cancel, timeout), 58 system error, XX internal error. Others
 * (42 syntax or permission, 22 data, 23 constraints …) are programming or
 * data errors and are rethrown.
 */
const FAILURE_CLASSES = new Set(["08", "40", "53", "57", "58", "XX"]);

/**
 * Whether `error` is the database's or the network's failure (answered with
 * a fixed refusal such as `database_unavailable`), rather than a programming
 * error, which callers rethrow (S-016). True for:
 * - an error the server sent whose SQLSTATE is in `FAILURE_CLASSES`;
 * - `ConnectionLostError` (SQLSTATE 08006);
 * - a Node system error from the socket or name lookup (`code` such as
 *   `ECONNREFUSED`, `ENOENT` for a missing Unix socket or `EAI_AGAIN`, with
 *   a `syscall`);
 * - an `AggregateError` (Node's dual-stack connect tries each address) whose
 *   `code` is such an `E…` code, or whose errors all are failures;
 * - pg's own code-less connection errors (`CONNECTION_FAILURES`).
 * False for everything else, including Node's `ERR_*` codes (an invalid
 * argument, a TLS misconfiguration), TypeErrors and our own errors.
 */
export function isDatabaseFailure(error: unknown): boolean {
  if (error instanceof ConnectionLostError) return true;
  if (typeof error !== "object" || error === null) return false;
  const { code, syscall } = error as { code?: unknown; syscall?: unknown };
  const systemCode =
    typeof code === "string" && /^E[A-Z0-9_]+$/.test(code) && !code.startsWith("ERR_");
  if (error instanceof AggregateError) {
    if (systemCode) return true;
    const errors: unknown = error.errors;
    return Array.isArray(errors) && errors.length > 0 && errors.every((e) => isDatabaseFailure(e));
  }
  if (typeof code === "string") {
    if (/^[0-9A-Z]{5}$/.test(code) && FAILURE_CLASSES.has(code.slice(0, 2))) return true;
    // A lock wait past `lock_timeout` (55P03, lock_not_available), which
    // S-063's staff pool sets: load, not a programming error. Only this one
    // code of class 55; the others (55000, 55006 …) are the caller's.
    if (code === "55P03") return true;
    return systemCode && typeof syscall === "string";
  }
  return (
    code === undefined &&
    error instanceof Error &&
    Object.getPrototypeOf(error) === Error.prototype &&
    CONNECTION_FAILURES.has(error.message)
  );
}

/**
 * A session time limit as pg sends it: a whole number of milliseconds from 1
 * to a day. pg drops a 0 silently and would send a fraction cut down, so
 * both are refused here (S-063).
 */
function positiveMillis(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 86_400_000) {
    throw new RangeError(`${name} must be a whole number of milliseconds from 1 to 86400000.`);
  }
  return value;
}

/** Opens a connection pool. The connection string comes from the environment, never the repo. */
export function openDatabase(connectionString: string, options: DatabaseOptions = {}): Database {
  const pool = new pg.Pool({
    ...clientConfig(connectionString),
    max: options.max ?? 10,
    ...(options.applicationName === undefined ? {} : { application_name: options.applicationName }),
    ...(options.connectionTimeoutMillis === undefined
      ? {}
      : { connectionTimeoutMillis: options.connectionTimeoutMillis }),
    // The client gives up on a server or network that stops answering
    // (S-051); `statement_timeout` only bounds a server that still does.
    ...(options.queryTimeoutMillis === undefined
      ? {}
      : { query_timeout: options.queryTimeoutMillis }),
    // Startup parameters of every connection (S-063), so a stuck lock or a
    // runaway statement ends with an error instead of holding the pool.
    ...(options.lockTimeoutMillis === undefined
      ? {}
      : { lock_timeout: positiveMillis("lockTimeoutMillis", options.lockTimeoutMillis) }),
    ...(options.statementTimeoutMillis === undefined
      ? {}
      : {
          statement_timeout: positiveMillis(
            "statementTimeoutMillis",
            options.statementTimeoutMillis,
          ),
        }),
    ...(options.idleInTransactionTimeoutMillis === undefined
      ? {}
      : {
          idle_in_transaction_session_timeout: positiveMillis(
            "idleInTransactionTimeoutMillis",
            options.idleInTransactionTimeoutMillis,
          ),
        }),
  });
  // An idle connection that fails (a server restart) is dropped by the pool;
  // without a listener the error would crash the process.
  pool.on("error", () => undefined);
  const base = queryable(pool);
  return {
    ...base,
    async transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      // Changed by the listener, so kept in an object the compiler doesn't narrow.
      const state: { broken: boolean; lost: unknown } = { broken: false, lost: undefined };
      // A checked-out client has no listener of the pool's: without this, a
      // connection that dies while `work` awaits something else (the server
      // ended it, the network dropped) emits an 'error' nobody handles,
      // which crashes the process. The transaction then fails cleanly and
      // the client is thrown away.
      const onError = (error: unknown): void => {
        state.broken = true;
        state.lost ??= error;
      };
      client.on("error", onError);
      try {
        // Explicitly, whatever the server's default_transaction_isolation:
        // the identifier writes' locking needs a new snapshot per statement
        // (D-061), and every caller expects Read Committed's behaviour.
        await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        const result = await work(queryable(client));
        await client.query("COMMIT");
        if (state.lost !== undefined) throw lostWith(state.lost);
        return result;
      } catch (error) {
        // The server's notice that it ended the idle connection can reach a
        // statement already sent (S-104): the same loss, and no ROLLBACK to try.
        if (isIdleEnd(error)) {
          state.broken = true;
          state.lost ??= error;
        }
        if (!state.broken) {
          try {
            await client.query("ROLLBACK");
          } catch {
            state.broken = true;
          }
        }
        // A read stopped by its own time limit stays that (S-043b), even when
        // the server has meanwhile ended the connection for idling in its
        // transaction (`idle_in_transaction_session_timeout`).
        if (
          state.lost !== undefined &&
          !(error instanceof ConnectionLostError) &&
          !(error instanceof TimeLimitError)
        ) {
          throw lostWith(state.lost);
        }
        throw error;
      } finally {
        client.removeListener("error", onError);
        client.release(state.broken);
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

/** The session's hash of the visitor whose request is being read for (T-172c), if any. */
const readingVisitor = new AsyncLocalStorage<string | undefined>();
const VISITOR_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** A visitor's session token as the database keeps it, and as the reads name it (T-172c, 0660). */
export function hashVisitorSession(token: string): string {
  return createHash("sha256").update(`visitor-session:${token}`).digest("hex");
}

/** The same for whatever a cookie holds: `undefined` for anything that isn't a token. */
export function visitorSessionHash(token: string | undefined): string | undefined {
  return token !== undefined && VISITOR_TOKEN.test(token) ? hashVisitorSession(token) : undefined;
}

/**
 * Runs `work` with its reads through a `visitorReads` pool made as the
 * visitor signed in with this token (their cookie's), or, for `undefined`
 * or anything that isn't a token, as anyone. The token is not checked here:
 * the database does, at each read. Only what one visitor is then shown may be
 * read inside it: anything kept for other visitors (a site's look, a cached
 * file) is read inside `asAnyone`.
 */
export function asVisitor<T>(token: string | undefined, work: () => T): T {
  return readingVisitor.run(visitorSessionHash(token), work);
}

/** Runs `work` with its reads made as someone not signed in, whoever is asking. */
export function asAnyone<T>(work: () => T): T {
  return readingVisitor.run(undefined, work);
}

/**
 * The public reader's pool, whose transactions inside `asVisitor` name the
 * visitor's session (`oculus.visitor_session`) for that transaction only:
 * 0660's `visitor_sees_protocol` checks it and lets them past the protocols
 * their groups allow. Outside `asVisitor` it is the pool as it was.
 */
export function visitorReads(db: Database): Database {
  const transaction = <T>(work: (tx: Queryable) => Promise<T>): Promise<T> => {
    const hash = readingVisitor.getStore();
    if (hash === undefined) return db.transaction(work);
    return db.transaction((tx) => {
      let named: Promise<unknown> | undefined;
      // Before the first statement, but after a SET TRANSACTION, which
      // PostgreSQL takes only while nothing has been read. Forgotten when
      // the transaction ends, however it ends.
      const ready = async (query: Sql): Promise<void> => {
        if (named === undefined && /^\s*SET TRANSACTION\b/.test(query.text)) return;
        named ??= tx.execute(
          sql`SELECT pg_catalog.set_config('oculus.visitor_session', ${hash}, true)`,
        );
        await named;
      };
      return work({
        async rows<R extends Row = Row>(query: Sql): Promise<R[]> {
          await ready(query);
          return tx.rows<R>(query);
        },
        async execute(query: Sql): Promise<number> {
          await ready(query);
          return tx.execute(query);
        },
      });
    });
  };
  return {
    transaction,
    rows: <R extends Row = Row>(query: Sql): Promise<R[]> =>
      readingVisitor.getStore() === undefined
        ? db.rows<R>(query)
        : transaction((tx) => tx.rows<R>(query)),
    execute: (query) =>
      readingVisitor.getStore() === undefined
        ? db.execute(query)
        : transaction((tx) => tx.execute(query)),
    close: () => db.close(),
  };
}

/**
 * pg-pool's error for a wait past `connectionTimeoutMillis` for a pooled
 * connection while every one is in use. Not its "Connection terminated due
 * to connection timeout", which means opening a new connection took too
 * long (an unreachable server): that is an outage, not load.
 */
const CONNECTION_WAITS = new Set(["timeout exceeded when trying to connect"]);

/**
 * Whether `error` means a time limit ran out (S-037), not that the database
 * failed: a statement cancelled by `statement_timeout` (SQLSTATE 57014,
 * query_canceled; or `TimeLimitError`, S-043b), a connection the server ended
 * for idling in its transaction (`IdleLimitError`, S-104), or no pooled
 * connection free within the pool's `connectionTimeoutMillis`, or a lock wait
 * past `lock_timeout` (55P03, lock_not_available; S-063's staff pool sets
 * one). Public reads answer these `503 busy`. Every such error is also an
 * `isDatabaseFailure`.
 */
export function isDatabaseTimeout(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code } = error as { code?: unknown };
  if (code === "57014" || code === "55P03") return true;
  if (error instanceof IdleLimitError) return true;
  return (
    code === undefined &&
    error instanceof Error &&
    Object.getPrototypeOf(error) === Error.prototype &&
    CONNECTION_WAITS.has(error.message)
  );
}

/** A single dedicated connection, for the migration runner (it holds a session lock). */
export interface Session extends Queryable {
  close(): Promise<void>;
  /**
   * Runs `BEGIN` (or the backup's read-only snapshot `BEGIN`), `COMMIT`,
   * `ROLLBACK` or one of the runner's savepoint statements.
   */
  control(statement: ControlStatement): Promise<void>;
  /** @internal Runs a whole migration file (several statements) with the simple protocol. */
  runScript(text: string): Promise<void>;
  /**
   * The transaction state the server reported after the last statement
   * (ReadyForQuery): outside a transaction block, inside one, inside a failed
   * one, or not known (no answer yet, or the connection is gone).
   */
  transactionState(): "idle" | "in_block" | "failed_block" | "unknown";
}

/** The fixed transaction-control statements a session may send. */
export type ControlStatement =
  | "BEGIN"
  | "BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY"
  | "COMMIT"
  | "ROLLBACK"
  | "SAVEPOINT oculus_migration"
  | "ROLLBACK TO SAVEPOINT oculus_migration";

export async function openSession(
  connectionString: ConnectionTarget,
  applicationName = "oculus",
  /** How long connecting may take (T-126's owner check); the driver's default (none) otherwise. */
  connectTimeoutMs?: number,
): Promise<Session> {
  const client = new pg.Client({
    ...clientConfig(connectionString),
    application_name: applicationName,
    ...(connectTimeoutMs === undefined ? {} : { connectionTimeoutMillis: connectTimeoutMs }),
  });
  // Errors after connecting (the server going away) surface on the next query.
  client.on("error", () => undefined);
  await client.connect();
  return {
    ...queryable(client),
    async close() {
      await client.end();
    },
    async control(statement) {
      await client.query(statement);
    },
    async runScript(text: string) {
      try {
        await client.query(text);
      } catch (error) {
        // pg rejects on the error before the server's ReadyForQuery arrives,
        // so the transaction state would still be the one from before the
        // file. An empty query (allowed even in a failed block) waits for it.
        await client.query("").catch(() => undefined);
        throw error;
      }
    },
    transactionState() {
      const status = client.getTransactionStatus();
      return status === "I"
        ? "idle"
        : status === "T"
          ? "in_block"
          : status === "E"
            ? "failed_block"
            : "unknown";
    },
  };
}

/** Database names `createDatabase` and `dropDatabase` accept: plain lower-case names. */
export const DATABASE_NAME = /^[a-z][a-z0-9_]{0,62}$/;

function databaseIdentifier(name: string): string {
  if (typeof name !== "string" || !DATABASE_NAME.test(name)) {
    throw new TypeError("Database names must match /^[a-z][a-z0-9_]{0,62}$/.");
  }
  return `"${name}"`;
}

/**
 * Creates an empty database (CREATE DATABASE can't take a parameter or run in
 * a transaction, so the name is checked against `DATABASE_NAME` and quoted).
 */
export async function createDatabase(adminConnectionString: string, name: string): Promise<void> {
  const statement = `CREATE DATABASE ${databaseIdentifier(name)} TEMPLATE template0 ENCODING 'UTF8'`;
  const client = new pg.Client(clientConfig(adminConnectionString));
  // Without a listener, the connection failing after connect (the server
  // ending it) would be an uncaught 'error' that crashes the process; the
  // query or end() rejects instead.
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

/** Drops a database, closing any connections still open to it. */
export async function dropDatabase(adminConnectionString: string, name: string): Promise<void> {
  const statement = `DROP DATABASE IF EXISTS ${databaseIdentifier(name)} WITH (FORCE)`;
  const client = new pg.Client(clientConfig(adminConnectionString));
  // Without a listener, the connection failing after connect (the server
  // ending it) would be an uncaught 'error' that crashes the process; the
  // query or end() rejects instead.
  client.on("error", () => undefined);
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

/** The same server URL with another database name. */
export function withDatabaseName(connectionString: string, name: string): string {
  databaseIdentifier(name);
  const url = new URL(connectionString);
  url.pathname = `/${name}`;
  // A `dbname` in the query would win over the path (libpq's rule, which
  // resolveConnection follows), so it is dropped.
  url.searchParams.delete("dbname");
  return url.toString();
}
