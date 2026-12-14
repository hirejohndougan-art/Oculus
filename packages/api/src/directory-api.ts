/**
 * The add-on directory over HTTP (T-123c, D-283, D-519), mounted by
 * `staffApiRoutes` behind the same session, CSRF, origin, size, type and
 * per-session rules as every staff route (D-079). System managers only:
 * opening the directory makes the server's outbound requests, so nobody
 * else can cause one.
 *
 * - `GET /api/directory`: the signed index's entries, each with what is
 *   installed of it (`installed`: the installed version, or `null`), and
 *   where it was read from. `503 directory_unavailable` when this server
 *   has no directory (no update keys, or `OCULUS_UPDATE_SOURCE=off`);
 *   `502` with the refusal's code when the index can't be fetched or
 *   trusted (`bad_signature`, `unknown_key`, `timed_out`, `too_large`, …).
 * - `POST /api/directory/install` `{ kind, key }`: fetches the index again,
 *   then the entry's file, checks its size and SHA-256 against the signed
 *   index, and installs it through the service exactly as an uploaded file
 *   (core's full check again: `parsePack`, `validateTheme`), as a new one
 *   or as the next revision of the one installed. Recent sign-in. `201`
 *   with the service's answer; the service's refusals as for an upload.
 *
 * Nothing here is fetched in the background or for a visitor.
 */
import { issue } from "@oculus/core";
import type { RecordService } from "@oculus/service";
import { DIRECTORY_KINDS, type AddOnDirectory, type DirectoryKind } from "./directory.js";
import { Refusal } from "./errors.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  objectBody,
  onlyKeys,
  recentSignIn,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";
import { UpdateRefusal } from "./update-manager.js";

interface Shared {
  readonly directory: AddOnDirectory | undefined;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

function unavailable(reply: OculusReply) {
  reply.status(503);
  return {
    error: "directory_unavailable",
    issues: [
      issue(
        [],
        "directory_unavailable",
        "This server has no directory: it needs the update keys and an update source (OCULUS_UPDATE_SOURCE).",
      ),
    ],
  };
}

function outboundRefused(error: UpdateRefusal, reply: OculusReply) {
  reply.status(error.status);
  return { error: error.code, issues: [issue([], error.code, error.message)] };
}

export function directoryApiRoutes(shared: Shared): OculusRoute[] {
  const { directory, service, log, signedIn } = shared;

  /** What is installed now, by kind and key: its version and revision. */
  async function installed(
    context: unknown,
    reply: OculusReply,
  ): Promise<
    | { ok: true; versions: Map<string, { version: string; revision: number }> }
    | { ok: false; answer: unknown }
  > {
    const versions = new Map<string, { version: string; revision: number }>();
    const packs = await service.listPacks(context);
    if (!packs.ok) return { ok: false, answer: refused(packs, reply, log) };
    for (const p of packs.value) {
      if ("pack" in p)
        versions.set(`pack:${p.pack.key}`, { version: p.pack.version, revision: p.revision });
      else versions.set(`pack:${p.key}`, { version: "", revision: p.revision });
    }
    const themes = await service.listThemes(context);
    if (!themes.ok) return { ok: false, answer: refused(themes, reply, log) };
    for (const t of themes.value) {
      versions.set(`theme:${t.theme.key}`, { version: t.theme.version, revision: t.revision });
    }
    return { ok: true, versions };
  }

  return [
    {
      method: "GET",
      path: "/api/directory",
      handler: signedIn("read", false, async (_request, reply, { session, context }) => {
        // Who first: nobody else can make the server reach out.
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const have = await installed(context, reply);
        if (!have.ok) return have.answer;
        if (directory === undefined) return unavailable(reply);
        try {
          const index = await directory.list();
          return {
            source: directory.name,
            keyId: index.keyId,
            entries: index.entries.map((e) => ({
              ...e,
              installed: have.versions.get(`${e.kind}:${e.key}`)?.version ?? null,
            })),
          };
        } catch (error) {
          if (error instanceof UpdateRefusal) return outboundRefused(error, reply);
          throw error;
        }
      }),
    },
    {
      method: "POST",
      path: "/api/directory/install",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        recentSignIn(session);
        if (!session.systemAdmin) throw new Refusal(403, "not_permitted");
        const body = objectBody(request);
        const extra = onlyKeys(body, ["kind", "key"], reply);
        if (extra) return extra;
        const kind = DIRECTORY_KINDS.find((k): k is DirectoryKind => k === body.kind);
        if (
          kind === undefined ||
          typeof body.key !== "string" ||
          !/^[a-z][a-z0-9-]{1,39}$/.test(body.key)
        ) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [issue([], "invalid_request", 'Give { kind: "pack" | "theme", key }.')],
          };
        }
        if (directory === undefined) return unavailable(reply);
        const have = await installed(context, reply);
        if (!have.ok) return have.answer;
        let text: string;
        try {
          text = (await directory.fetch(kind, body.key)).text;
        } catch (error) {
          if (error instanceof UpdateRefusal) return outboundRefused(error, reply);
          throw error;
        }
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = undefined;
        }
        // The file must be the entry's own: its key is the one the index lists.
        const fileKey =
          typeof parsed === "object" && parsed !== null
            ? (parsed as { key?: unknown }).key
            : undefined;
        if (fileKey !== body.key) {
          reply.status(502);
          return {
            error: "key_mismatch",
            issues: [
              issue([], "key_mismatch", "The directory's file isn't the one its index names."),
            ],
          };
        }
        const expectedRevision = have.versions.get(`${kind}:${body.key}`)?.revision ?? 0;
        if (kind === "pack") {
          const result = await service.installPack(context, text, { expectedRevision });
          if (!result.ok) return refused(result, reply, log);
          reply.status(201);
          return result.value;
        }
        const theme = parsed;
        const result = await service.installTheme(context, theme, { expectedRevision });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201);
        return result.value;
      }),
    },
  ];
}
