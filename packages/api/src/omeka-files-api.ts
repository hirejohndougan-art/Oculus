/**
 * Bring files over from Omeka S, files only (T-121a, D-529): on an item
 * being edited, staff paste an Omeka S site's address and (optionally) a
 * read-only API key, browse or search its items, choose media, and copy
 * their originals in as scans of the item: new digital assets representing
 * it, each through the normal upload (`mayAttachFile`, the store's
 * `receive`, `attachFile`: size limits, checksums, virus scan queue,
 * thumbnails), made with `createRecord` so every permission and check of a
 * hand-made scan applies. Not the Phase 6 import: no item, collection or
 * redirect comes over.
 *
 * - `POST /api/omeka-files/items` `{ address, keyIdentity?, keyCredential?,
 *   allowPrivate?, search?, page? }`: a page of the site's items (ID, title,
 *   media count);
 * - `POST /api/omeka-files/media` `{ …, itemId }`: one item's media (ID,
 *   title, type, whether it has an original to copy, its rights words);
 * - `POST /api/omeka-files/copy` `{ …, itemId, mediaIds, recordId,
 *   templateKey, rights? }`: copies up to `MAX_OMEKA_FILES_A_COPY` of that
 *   item's media onto `recordId`, one after another with a pause between
 *   downloads; answers each one's new record or why not.
 *
 * **The key** is read from the body only, sent to the Omeka site's API in
 * its query (as Omeka asks) and to nothing else: never a file download, a
 * redirect to another origin (refused), an answer, a record or a log.
 * **The address** is checked as any outside address (public addresses only,
 * every redirect checked); a private or local one only for a system manager
 * who says so (`allowPrivate`, a test install). **Rights** follow core's
 * `omekaFileRights`: a rights note by default (Q-29 is John's), a statement
 * only when the request's setting asks for one. A file whose SHA-256 isn't
 * the one Omeka recorded is refused (`checksum_mismatch`).
 */
import type { IncomingMessage } from "node:http";
import { isRecordId, isTemplateKey, type RecordId } from "@oculus/core";
import {
  omekaFileCopyable,
  omekaFileRights,
  omekaFileTitle,
  omekaSource,
  parseOmekaItem,
  parseOmekaMedia,
  readOmekaFileRights,
  type OmekaItem,
  type OmekaMedia,
} from "@oculus/core/omeka";
import type { FileStore, RecordService, ServiceContext } from "@oculus/service";
import { Refusal } from "./errors.js";
import {
  DownloadError,
  checkedUrl,
  confirmedPrivateGet,
  publicGet,
  startDownload,
  type RawGet,
} from "./public-download.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

/** The most media one copy takes. */
export const MAX_OMEKA_FILES_A_COPY = 20;
/** Items a page lists. */
export const OMEKA_FILES_PER_PAGE = 20;
/** The pause between two downloads of one copy (the Omeka server is never hurried). */
export const OMEKA_FILES_PAUSE_MS = 500;
/** Media an API page lists, and the most pages read of one item's (a bound issue has hundreds). */
const MEDIA_PER_PAGE = 100;
const MAX_MEDIA_PAGES = 20;
/** The largest API answer read. */
const MAX_API_BYTES = 8 * 2 ** 20;
/** Copies running at once in the process. */
const COPIES_AT_ONCE = 2;
const KEY_PART = /^[A-Za-z0-9_-]{1,200}$/u;
const COMMON_KEYS = ["address", "keyIdentity", "keyCredential", "allowPrivate"] as const;

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  readonly files?: FileStore;
  /** For tests: the GET (the real one checks addresses) and the pause. */
  readonly get?: RawGet;
  readonly sleep?: (ms: number) => Promise<void>;
}

interface Connection {
  readonly source: string;
  readonly identity: string;
  readonly credential: string;
  readonly allowPrivate: boolean;
}

function keysOnly(body: Readonly<Record<string, unknown>>, extra: readonly string[]): void {
  const allowed = new Set<string>([...COMMON_KEYS, ...extra]);
  if (Object.keys(body).some((k) => !allowed.has(k))) throw new Refusal(400, "bad_body");
}

const positive = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;

/** The item's title as Omeka shows it. */
function titleOf(item: OmekaItem): string {
  if (item.title !== undefined && item.title.trim() !== "") return item.title.trim();
  for (const v of item.values["dcterms:title"] ?? []) {
    if (v.kind === "literal" && v.text.trim() !== "") return v.text.trim();
  }
  return `Omeka item ${String(item.id)}`;
}

/** Words of the rights values a resource shows publicly. */
function rightsWords(r: OmekaMedia | OmekaItem): string {
  const out: string[] = [];
  for (const v of r.values["dcterms:rights"] ?? []) {
    if (!v.public) continue;
    if (v.kind === "literal") out.push(v.text);
    else if (v.kind === "uri") out.push(v.label ?? v.uri);
  }
  return out.join("; ");
}

export function omekaFilesApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const sleep =
    shared.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let copies = 0;
  const copying = new Set<string>();

  /** The address and key from the body, checked; a private address only for a system manager. */
  async function connection(
    body: Readonly<Record<string, unknown>>,
    context: ServiceContext,
  ): Promise<Connection> {
    const source = omekaSource(body.address);
    if (source === undefined) throw new Refusal(400, "bad_url");
    const identity = typeof body.keyIdentity === "string" ? body.keyIdentity : "";
    const credential = typeof body.keyCredential === "string" ? body.keyCredential : "";
    if ((identity === "") !== (credential === "")) throw new Refusal(400, "key_incomplete");
    if (identity !== "" && (!KEY_PART.test(identity) || !KEY_PART.test(credential))) {
      throw new Refusal(400, "key_incomplete");
    }
    const allowPrivate = body.allowPrivate === true;
    if (allowPrivate) {
      const access = await service.myAccess(context);
      if (!access.ok || !access.value.systemManager) throw new Refusal(403, "not_permitted");
    }
    try {
      checkedUrl(`${source}/api`, undefined, allowPrivate);
    } catch (error) {
      throw new Refusal(
        400,
        error instanceof DownloadError && error.code === "not_public" ? "not_public" : "bad_url",
      );
    }
    return { source, identity, credential, allowPrivate };
  }

  const getFor = (c: Connection): RawGet =>
    shared.get ?? (c.allowPrivate ? confirmedPrivateGet : publicGet);

  /** One API answer as JSON (the key in its query, never followed to another origin). */
  async function apiJson(
    c: Connection,
    path: string,
    params: Record<string, string>,
  ): Promise<{ body: unknown; total: number | undefined }> {
    const query = new URLSearchParams(params);
    if (c.identity !== "") {
      query.set("key_identity", c.identity);
      query.set("key_credential", c.credential);
    }
    let url = checkedUrl(`${c.source}/api/${path}?${query.toString()}`, undefined, c.allowPrivate);
    const origin = url.origin;
    const signal = AbortSignal.timeout(30_000);
    for (let hop = 0; ; hop += 1) {
      let reply: IncomingMessage;
      try {
        reply = await getFor(c)(url, signal);
      } catch (error) {
        const code = (error as { code?: unknown }).code;
        throw new Refusal(502, code === "EOCULUSPRIVATEADDRESS" ? "not_public" : "unreachable");
      }
      const status = reply.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        const location = reply.headers.location;
        reply.destroy();
        let next: URL;
        try {
          next = checkedUrl(location, url, c.allowPrivate);
        } catch {
          throw new Refusal(502, "redirected_away");
        }
        if (hop >= 5 || next.origin !== origin) throw new Refusal(502, "redirected_away");
        url = next;
        continue;
      }
      if (status !== 200) {
        reply.destroy();
        throw new Refusal(
          502,
          status === 401 || status === 403
            ? "key_refused"
            : status === 404
              ? "not_found"
              : "http_error",
        );
      }
      const chunks: Buffer[] = [];
      let size = 0;
      try {
        for await (const chunk of reply as AsyncIterable<Buffer>) {
          size += chunk.length;
          if (size > MAX_API_BYTES) {
            reply.destroy();
            throw new Refusal(502, "too_large");
          }
          chunks.push(chunk);
        }
      } catch (error) {
        // Cut off, or too slow, partway: the other site's fault, said as such (S-1725).
        throw error instanceof Refusal ? error : new Refusal(502, "unreachable");
      }
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        throw new Refusal(502, "not_omeka");
      }
      const totalText = reply.headers["omeka-s-total-results"];
      const total =
        typeof totalText === "string" && /^\d{1,9}$/u.test(totalText)
          ? Number(totalText)
          : undefined;
      return { body, total };
    }
  }

  async function itemAndMedia(
    c: Connection,
    itemId: number,
  ): Promise<{ item: OmekaItem; media: OmekaMedia[] }> {
    const itemBody = (await apiJson(c, `items/${String(itemId)}`, {})).body;
    const item = parseOmekaItem(itemBody);
    if (item?.id !== itemId) throw new Refusal(502, "not_omeka");
    // Every page of its media (S-1725), as far as the site says there are more.
    const listed: unknown[] = [];
    for (let page = 1; page <= MAX_MEDIA_PAGES; page += 1) {
      const { body: list, total } = await apiJson(c, "media", {
        item_id: String(itemId),
        per_page: String(MEDIA_PER_PAGE),
        sort_by: "id",
        ...(page === 1 ? {} : { page: String(page) }),
      });
      if (!Array.isArray(list)) throw new Refusal(502, "not_omeka");
      listed.push(...(list as unknown[]));
      const more = total === undefined ? list.length >= MEDIA_PER_PAGE : listed.length < total;
      if (list.length === 0 || !more) break;
    }
    const media = listed.map(parseOmekaMedia).filter((m): m is OmekaMedia => m?.itemId === itemId);
    // In the item's own order.
    const order = new Map(item.mediaIds.map((id, i) => [id, i] as const));
    media.sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
    return { item, media };
  }

  return [
    {
      method: "POST",
      path: "/api/omeka-files/items",
      handler: signedIn("import", true, async (request, _reply, { context }) => {
        const body = objectBody(request);
        keysOnly(body, ["search", "page"]);
        const c = await connection(body, context);
        const page = body.page === undefined ? 1 : body.page;
        if (!positive(page) || page > 10_000) throw new Refusal(400, "bad_body");
        const search = body.search;
        if (search !== undefined && (typeof search !== "string" || search.length > 200)) {
          throw new Refusal(400, "bad_body");
        }
        const params: Record<string, string> = {
          page: String(page),
          per_page: String(OMEKA_FILES_PER_PAGE),
          sort_by: "id",
          sort_order: "asc",
        };
        if (typeof search === "string" && search.trim() !== "") {
          params.fulltext_search = search.trim();
        }
        const { body: list, total } = await apiJson(c, "items", params);
        if (!Array.isArray(list)) throw new Refusal(502, "not_omeka");
        const items = (list as unknown[])
          .map(parseOmekaItem)
          .filter((i): i is OmekaItem => i !== undefined)
          .map((i) => ({ id: i.id, title: titleOf(i), media: i.mediaIds.length }));
        const more =
          total === undefined
            ? items.length === OMEKA_FILES_PER_PAGE
            : page * OMEKA_FILES_PER_PAGE < total;
        return { items, page, more, ...(total === undefined ? {} : { total }) };
      }),
    },
    {
      method: "POST",
      path: "/api/omeka-files/media",
      handler: signedIn("import", true, async (request, _reply, { context }) => {
        const body = objectBody(request);
        keysOnly(body, ["itemId"]);
        const c = await connection(body, context);
        if (!positive(body.itemId)) throw new Refusal(400, "bad_body");
        const { item, media } = await itemAndMedia(c, body.itemId);
        return {
          item: { id: item.id, title: titleOf(item), rights: rightsWords(item) },
          media: media.map((m) => ({
            id: m.id,
            title: omekaFileTitle(m),
            mediaType: m.mediaType ?? null,
            copyable: omekaFileCopyable(m),
            rights: rightsWords(m),
          })),
        };
      }),
    },
    {
      method: "POST",
      path: "/api/omeka-files/copy",
      handler: signedIn("import", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        keysOnly(body, ["itemId", "mediaIds", "recordId", "templateKey", "rights"]);
        const files = shared.files;
        if (files === undefined) throw new Refusal(503, "files_unavailable");
        const c = await connection(body, context);
        const { itemId, mediaIds, recordId, templateKey } = body;
        if (
          !positive(itemId) ||
          !Array.isArray(mediaIds) ||
          mediaIds.length === 0 ||
          mediaIds.length > MAX_OMEKA_FILES_A_COPY ||
          !mediaIds.every(positive) ||
          new Set(mediaIds).size !== mediaIds.length ||
          typeof recordId !== "string" ||
          !isRecordId(recordId) ||
          typeof templateKey !== "string" ||
          !isTemplateKey(templateKey)
        ) {
          throw new Refusal(400, "bad_body");
        }
        const setting = readOmekaFileRights(body.rights);
        if (setting === undefined) throw new Refusal(400, "bad_rights");
        const template = await service.readTemplate(context, templateKey);
        if (!template.ok) return refused(template, reply, log);
        // The item being edited, as the person sees it (else unknown_record).
        const target = await service.readRecord(context, recordId);
        if (!target.ok) return refused(target, reply, log);
        const key = session.sessionId;
        if (copying.has(key)) throw new Refusal(409, "copy_running");
        if (copies >= COPIES_AT_ONCE) throw new Refusal(503, "busy");
        copying.add(key);
        copies += 1;
        try {
          const { item, media } = await itemAndMedia(c, itemId);
          const byId = new Map(media.map((m) => [m.id, m] as const));
          const results: {
            mediaId: number;
            recordId?: string;
            fileId?: string;
            rights?: string;
            code?: string;
          }[] = [];
          let downloads = 0;
          for (const id of mediaIds) {
            const m = byId.get(id);
            if (m === undefined) {
              results.push({ mediaId: id, code: "not_found" });
              continue;
            }
            if (!omekaFileCopyable(m) || m.originalUrl === undefined) {
              results.push({ mediaId: id, code: "no_file" });
              continue;
            }
            if (downloads > 0) await sleep(OMEKA_FILES_PAUSE_MS);
            downloads += 1;
            results.push({
              mediaId: id,
              ...(await copyOne(c, files, context, session.sessionId, {
                media: m,
                item,
                recordId: recordId,
                templateKey,
                fields: omekaFileRights(m, item, template.value.template, setting),
              })),
            });
          }
          return {
            copied: results.filter((r) => r.fileId !== undefined).length,
            results,
          };
        } finally {
          copying.delete(key);
          copies -= 1;
        }
      }),
    },
  ];

  /** Downloads one original, checks it, and makes its scan record with the file. */
  async function copyOne(
    c: Connection,
    files: FileStore,
    context: ServiceContext,
    sessionId: string,
    one: {
      media: OmekaMedia;
      item: OmekaItem;
      recordId: RecordId;
      templateKey: string;
      fields: ReturnType<typeof omekaFileRights>;
    },
  ): Promise<{ recordId?: string; fileId?: string; rights?: string; code?: string }> {
    const { media } = one;
    const limit = Math.min(service.fileUploadLimit() ?? files.maxFileBytes, files.maxFileBytes);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, 10 * 60_000);
    let received: Awaited<ReturnType<FileStore["receive"]>>;
    try {
      // The original's address: no key goes with it.
      const download = await startDownload(media.originalUrl, {
        signal: controller.signal,
        maxBytes: limit,
        allowPrivate: c.allowPrivate,
        ...(shared.get === undefined ? {} : { get: shared.get }),
      });
      try {
        received = await files.receive(context.organizationId, download.chunks, {
          signal: controller.signal,
          maxBytes: limit,
          ...(download.declaredBytes === undefined
            ? {}
            : { declaredBytes: download.declaredBytes }),
        });
      } finally {
        download.close();
      }
    } catch (error) {
      return { code: error instanceof DownloadError ? error.code : "unreachable" };
    } finally {
      clearTimeout(timer);
    }
    if (!received.ok) return { code: received.code };
    const file = received.file;
    const discard = () => files.discard(file).catch(() => undefined);
    if (media.sha256 !== undefined && media.sha256.toLowerCase() !== file.sha256) {
      await discard();
      return { code: "checksum_mismatch" };
    }
    const made = await service.createRecord(
      context,
      {
        kind: "digital_asset",
        title: omekaFileTitle(media),
        templateKey: one.templateKey,
        fields: one.fields.fields,
        mediaType: media.mediaType ?? "application/octet-stream",
        represents: one.recordId,
      },
      { reason: `Copied from Omeka S media ${String(media.id)} (T-121)` },
    );
    if (!made.ok) {
      await discard();
      return { code: made.issues[0]?.code ?? "refused" };
    }
    const assetId = made.value.record.id;
    const may = await service.mayAttachFile(context, assetId, {
      expectedVersion: made.value.version,
      declaredBytes: file.size,
    });
    if (!may.ok) {
      await discard();
      return { recordId: assetId, code: may.issues[0]?.code ?? "refused" };
    }
    const attached = await service.attachFile(context, assetId, file, {
      expectedVersion: made.value.version,
      sessionId,
      name: media.filename ?? media.source ?? `omeka-${String(media.id)}`,
      ...(media.mediaType === undefined ? {} : { claimedType: media.mediaType }),
    });
    if (!attached.ok) return { recordId: assetId, code: attached.issues[0]?.code ?? "refused" };
    return { recordId: assetId, fileId: attached.value.file.id, rights: one.fields.kept };
  }
}
