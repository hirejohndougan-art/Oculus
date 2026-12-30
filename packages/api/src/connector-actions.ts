/**
 * The connector's tools for everything the admin's screens do (S-3410,
 * D-1507; staff-actions.ts says what is offered and how a call runs):
 *
 * - `find_actions`: the actions holding some words, with what each takes;
 * - `read_action`: runs one that only reads (any access);
 * - `run_action`: runs one that changes something. Ordinary cataloging and
 *   office work is a `change` (build and full access); the rest is `risky`
 *   (full access, asking the person first), by `actionKind`;
 * - `make_action_upload_address`: for an action that takes a file (a
 *   spreadsheet, a finding aid, a signed scan), an address that takes that
 *   one file for that one call, for `UPLOAD_ADDRESS_SECONDS`. Its token seals
 *   the call's fingerprint, so an address can't be turned to another call.
 *
 * Each use is in the Claude action log: the action and the IDs in its
 * address, never what was written.
 */
import { createHash } from "node:crypto";
import {
  openForConnection,
  sealForConnection,
  type ConnectorCaller,
  type SecretKeyring,
} from "@oculus/db";
import type { ServiceContext } from "@oculus/service";
import type { AssistantTool, ToolKind, ToolOutcome } from "./assistant-tools.js";
import { UPLOAD_ADDRESS_PATH, UPLOAD_ADDRESS_SECONDS } from "./connector-uploads.js";
import type { OculusRoute } from "./routes.js";
import {
  actionKey,
  actionKind,
  findActions,
  isCall,
  notOffered,
  readCall,
  runCall,
  type ActionCall,
  type StaffAction,
} from "./staff-actions.js";

export interface ActionDeps {
  /** Every staff route (staff-api.ts): asked for at the first call, once they are all made. */
  readonly routes: () => readonly OculusRoute[];
  readonly adminOrigin?: string;
  readonly keyring?: SecretKeyring;
  /** The largest body one request can carry here (S-3110). */
  readonly requestMaxBytes?: number | undefined;
  readonly clock?: () => number;
}

type Input = Readonly<Record<string, unknown>>;

const refused = (code: string, message: string): ToolOutcome => ({
  ok: false,
  code,
  issues: [{ path: [], code, message }],
});

/** The list, loaded with the first action (never at start-up). */
const theList = async (): Promise<Readonly<Record<string, StaffAction>>> =>
  (await import("./staff-action-list.js")).STAFF_ACTIONS;

const ACTION = {
  type: "string",
  description: 'The action, exactly as find_actions gives it, such as "GET /api/loans/:id".',
};
const PARAMS = {
  type: "object",
  description: 'What fills the :names of the action\'s address, such as { "id": "…" }.',
};
const QUERY = {
  type: "object",
  description: "What goes after the ? of the address (optional): search words, limits, choices.",
};
const SITE = {
  type: "string",
  description:
    "The working site's ID, for actions done on a site that don't name one in their address (list_sites).",
};
const VERSION = {
  type: ["integer", "string"],
  description:
    "For an action that changes something already saved: the version last read from it. 0 when nothing is saved there yet.",
};
const BODY = {
  type: "object",
  description: "What the action takes. Read the same thing first: it is sent in the same shape.",
};

/** What an upload address of an action holds, sealed: the call's fingerprint and when it ends. */
const FINGERPRINT_BYTES = 16;
const fingerprint = (call: string): Buffer =>
  createHash("sha256").update(call).digest().subarray(0, FINGERPRINT_BYTES);

export function sealActionCall(
  keyring: SecretKeyring,
  grantId: string,
  call: string,
  expiresAt: number,
): string {
  const body = Buffer.alloc(FINGERPRINT_BYTES + 4);
  fingerprint(call).copy(body);
  body.writeUInt32BE(Math.floor(expiresAt / 1000), FINGERPRINT_BYTES);
  return sealForConnection(keyring, "action-address", grantId, body);
}

/** Whether `token` was made for this call of this connection, and still works. */
export function opensActionCall(
  keyring: SecretKeyring,
  grantId: string,
  token: unknown,
  call: string,
  now: number,
): boolean {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,100}$/.test(token)) return false;
  const body = openForConnection(keyring, "action-address", grantId, token);
  return (
    body?.length === FINGERPRINT_BYTES + 4 &&
    body.subarray(0, FINGERPRINT_BYTES).equals(fingerprint(call)) &&
    body.readUInt32BE(FINGERPRINT_BYTES) * 1000 > now
  );
}

export interface ConnectorActions {
  readonly tools: readonly AssistantTool[];
  /** The call an upload address was made for, when it is whole, live and still allowed. */
  open(who: ConnectorCaller, token: unknown, call: string): ActionCall | undefined;
  readonly where: { readonly host: string; readonly protocol: string };
}

/** Whether a connection's access allows a call of `kind` (as connector-api.ts). */
const allows = (who: ConnectorCaller, kind: ToolKind): boolean =>
  kind === "read" || (kind === "change" ? who.access !== "read" : who.access === "full");

export function connectorActions(deps: ActionDeps): ConnectorActions {
  const clock = deps.clock ?? Date.now;
  const origin = new URL(deps.adminOrigin ?? "http://localhost");
  const where = { host: origin.host, protocol: origin.protocol.slice(0, -1) };
  let known: ReadonlyMap<string, OculusRoute> | undefined;
  const all = (): ReadonlyMap<string, OculusRoute> =>
    (known ??= new Map(
      deps
        .routes()
        .filter((r) => r.machine !== true && notOffered(r) === undefined)
        .map((r) => [actionKey(r), r]),
    ));
  /** Only what the list holds too: a route nobody decided on is never run. */
  async function offered(): Promise<ReadonlyMap<string, OculusRoute>> {
    const list = await theList();
    return new Map([...all()].filter(([key]) => Object.hasOwn(list, key)));
  }
  const routeOf = (input: Input): OculusRoute | undefined =>
    typeof input.action === "string" ? all().get(input.action.trim()) : undefined;
  /** An unknown action changes nothing: it is refused by the tool itself. */
  const kindOf = (input: Input): ToolKind => {
    const route = routeOf(input);
    return route === undefined ? "read" : actionKind(route);
  };
  const summary = (input: Input) => {
    const params = typeof input.params === "object" && input.params !== null ? input.params : {};
    const route = routeOf(input);
    return {
      action: route === undefined ? "" : actionKey(route),
      // IDs and keys, as in an address; a name nobody asked for is left out.
      ...Object.fromEntries(
        Object.entries(params)
          .filter(([k, v]) => route?.path.includes(`:${k}`) === true && typeof v === "string")
          .map(([k, v]) => [k, String(v).slice(0, 64)]),
      ),
    };
  };

  async function run(context: ServiceContext, input: Input, reading: boolean) {
    const call = readCall(await offered(), input);
    if (!isCall(call)) return call;
    if (reading !== (call.route.method === "GET")) {
      return refused(
        "wrong_tool",
        reading
          ? "This action changes something: use run_action."
          : "This one only reads: use read_action.",
      );
    }
    return runCall(call, context, where);
  }

  const schema = (properties: Record<string, unknown>, required: string[]) => ({
    type: "object",
    properties,
    required,
    additionalProperties: false,
  });

  const tools: AssistantTool[] = [
    {
      name: "find_actions",
      description:
        "Finds what else Oculus can do: every action of the admin's own screens (accessions, donors, loans, exhibitions, intakes, exits, condition and care, conservation, insurance, incidents, inventories, storage, memberships, gifts, researchers, reading room, NAGPRA, transcriptions, imports, reports, templates, themes, messages and more). Use the named tools first where one fits; search here for anything they don't cover. Give plain words, such as \"loan renew\". Each answer says what the action takes and whether it reads, changes, or asks the person first (risky).",
      input_schema: schema(
        { words: { type: "string", description: "What you are looking for, in a few words." } },
        ["words"],
      ),
      kind: "read",
      summary: () => ({}),
      run: async (_service, _context, input) => {
        if (typeof input.words !== "string" || input.words.trim() === "") {
          return refused("invalid_call", "Give a few words.");
        }
        const found = findActions(await offered(), await theList(), input.words.slice(0, 200));
        return {
          ok: true,
          value: {
            ...found,
            ...(found.actions.length === 0
              ? { next: "Nothing has those words: try others, such as the screen's name." }
              : {}),
          },
        };
      },
    },
    {
      name: "read_action",
      description:
        "Runs one of find_actions' GET actions and answers what the admin's screen would show. A version in the answer is what run_action needs to change the same thing.",
      input_schema: schema({ action: ACTION, params: PARAMS, query: QUERY, siteId: SITE }, [
        "action",
      ]),
      kind: "read",
      summary,
      run: async (_service, context, input) => run(context, input, true),
    },
    {
      name: "run_action",
      description:
        "Runs one of find_actions' actions that change something. Read the thing first and send it back whole with only what you mean to change. If the body is wrong the refusal names what it takes. A few steps that need the person's password again are refused: they do those in Oculus.",
      input_schema: schema(
        {
          action: ACTION,
          params: PARAMS,
          query: QUERY,
          siteId: SITE,
          version: VERSION,
          body: BODY,
        },
        ["action"],
      ),
      kind: "change",
      kindOf,
      summary,
      run: async (_service, context, input) => run(context, input, false),
    },
    {
      name: "make_action_upload_address",
      description:
        "For an action that takes a file (find_actions says takesFile), such as importing a spreadsheet or a finding aid, or adding a signed deed's scan: an address to POST that one file to, for 30 minutes. Run an import's plan action first and tell the person what it would do. Files on a record go through make_upload_address instead.",
      input_schema: schema(
        { action: ACTION, params: PARAMS, query: QUERY, siteId: SITE, version: VERSION },
        ["action"],
      ),
      kind: "change",
      kindOf,
      summary,
      run: async (_service, context, input) => {
        if (deps.keyring === undefined || deps.adminOrigin === undefined) {
          return refused("unavailable", "Upload addresses aren't set up on this server.");
        }
        const call = readCall(await offered(), input);
        if (!isCall(call)) return call;
        if (call.route.upload === undefined) {
          return refused("no_file_here", "This action takes no file: use run_action.");
        }
        const grantId = context.sessionId;
        if (typeof grantId !== "string") {
          return refused("unavailable", "Only the connector makes upload addresses.");
        }
        const text = JSON.stringify({
          action: actionKey(call.route),
          params: call.params,
          query: call.query,
          ...(typeof input.siteId === "string" ? { siteId: input.siteId } : {}),
          ...(input.version === undefined ? {} : { version: input.version }),
        });
        if (text.length > 1_500) return refused("invalid_call", "That call is too long.");
        const expiresAt = clock() + UPLOAD_ADDRESS_SECONDS * 1000;
        const token = sealActionCall(deps.keyring, grantId, text, expiresAt);
        const url = `${origin.origin}${UPLOAD_ADDRESS_PATH}/${grantId}/${token}?call=${encodeURIComponent(text)}`;
        return {
          ok: true,
          value: {
            url,
            expiresAt: new Date(expiresAt).toISOString(),
            maxFileBytes: Math.min(
              call.route.upload.maxBytes,
              deps.requestMaxBytes ?? Number.POSITIVE_INFINITY,
            ),
            howTo:
              "POST the file's bytes with no Origin header (as curl sends). The name goes percent-encoded in X-Oculus-File-Name. The answer is the action's own.",
            example: `curl --fail-with-body -X POST -H "Content-Type: application/octet-stream" -H "X-Oculus-File-Name: <percent-encoded name>" --data-binary "@<file>" "${url}"`,
            windows: "On Windows, run curl.exe (not PowerShell's curl alias).",
          },
        };
      },
    },
  ];

  return {
    tools: Object.freeze(tools),
    where,
    open(who, token, text) {
      if (deps.keyring === undefined || text.length > 1_500) return undefined;
      if (!opensActionCall(deps.keyring, who.grantId, token, text, clock())) return undefined;
      // Sealed for this very text, so it is what this server wrote.
      const call = readCall(all(), JSON.parse(text) as Input);
      if (!isCall(call) || call.route.upload === undefined) return undefined;
      return allows(who, actionKind(call.route)) ? call : undefined;
    },
  };
}
