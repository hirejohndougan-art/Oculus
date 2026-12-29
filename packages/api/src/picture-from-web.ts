/**
 * A picture added to a site by its web address (S-2770; John, 2026-12-27:
 * "inserting an image by url for example from an archive with another
 * institution ... once you add by url it lets you add the citation and
 * source etc as well"). The server fetches it itself with the guards of
 * public-download.ts (public addresses only, every redirect checked) and
 * keeps its own copy through the same checks as an upload: size, type by its
 * bytes, the site's count, the quota and the virus scan.
 *
 * The address may be the picture's own or that of the page it is on; what
 * that page says of it in its own tags (its title, who made it, when, the
 * site's name) is filled in for the person to check. What another site says
 * is only ever words: cleaned, clipped and checked like typed ones. The
 * picture is kept off every live page until someone answers whether it may
 * be shown.
 */
import { issue } from "@oculus/core";
import {
  CITATION_LIMITS,
  checkPictureCitation,
  isCitationUrl,
  withoutPart,
} from "@oculus/core/picture-citation";
import type { PictureCitation } from "@oculus/core/picture-citation";
import type {
  FileStore,
  RecordService,
  ServiceContext,
  ServiceRefusal,
  ServiceResult,
  SiteMediaView,
} from "@oculus/service";
import { DownloadError, startDownload, type Download, type RawGet } from "./public-download.js";

/** The longest the whole thing may take, inside one request. */
export const WEB_PICTURE_MS = 25_000;
/** The most of a page read for what it says of its picture. */
const MAX_PAGE_BYTES = 512 * 1024;
const PAGE_TYPES: ReadonlySet<string> = new Set(["text/html", "application/xhtml+xml"]);

const WHY = {
  bad_url: "Give the picture's whole web address, starting with https://.",
  not_public: "That address isn't on the public web, so Oculus won't fetch it.",
  too_many_redirects: "That address sends Oculus on too many times.",
  not_found: "There is nothing at that address.",
  http_error: "That site didn't send the picture. Save it to your computer and upload it instead.",
  unreachable:
    "Oculus couldn't reach that site, or it took too long. Try again, or upload the picture instead.",
  too_large: "That picture is larger than 5 MB. Find a smaller copy of it, or upload one.",
  no_picture_on_page:
    "That is a page, and it doesn't say which picture is its own. Copy the picture's own address: right-click it and choose Copy image address.",
  empty_file: "That address sent nothing.",
  quota_exceeded: "Your organization has used all its space for files.",
  disk_full: "The server is running out of disk space.",
} as const;
type Why = keyof typeof WHY;
const refusal = (code: Why): ServiceRefusal => ({
  ok: false,
  issues: [issue(["address"], code, WHY[code])],
});

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function plain(text: string): string {
  return text
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}));/gi, (all, dec, hex, name) => {
      if (typeof name === "string") return ENTITIES[name.toLowerCase()] ?? all;
      const code = dec === undefined ? parseInt(String(hex), 16) : Number(dec);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\s]+/gu, " ")
    .trim();
}
const clip = (text: string, most: number): string =>
  Array.from(text).slice(0, most).join("").trim();

/** What a page says of its picture: the picture's address, and its citation's parts. */
export interface PageSays {
  readonly picture?: string;
  readonly citation: PictureCitation;
}

/**
 * A page's `<meta …>` tags of at most 4,000 characters inside, in one pass:
 * where the next `>` is gets looked for once, not again from each `<meta`, so
 * a page of unclosed ones takes no longer than any other.
 */
export function* metaTags(html: string): Generator<string> {
  const opening = /<meta\b/gi;
  let end = -1;
  for (let at = opening.exec(html); at !== null; at = opening.exec(html)) {
    if (end < opening.lastIndex) end = html.indexOf(">", opening.lastIndex);
    if (end === -1) return;
    if (end - opening.lastIndex > 4000) continue;
    yield html.slice(at.index, end + 1);
    opening.lastIndex = end + 1;
  }
}

/** Reads a page's own tags: Dublin Core, the scholarly ones and the ones for sharing. */
export function pageSays(html: string, address: string): PageSays {
  const said = new Map<string, string>();
  for (const tag of metaTags(html)) {
    const parts = new Map<string, string>();
    for (const m of tag.matchAll(/\s([a-z:-]{1,20})\s*=\s*(?:"([^"]*)"|'([^']*)')/gi))
      parts.set((m[1] ?? "").toLowerCase(), m[2] ?? m[3] ?? "");
    const name = (parts.get("name") ?? parts.get("property") ?? "").toLowerCase().trim();
    const content = plain(parts.get("content") ?? "");
    if (name !== "" && content !== "" && !said.has(name)) said.set(name, content);
  }
  const first = (...names: readonly string[]) =>
    names.map((name) => said.get(name)).find((v) => v !== undefined);
  const heading = /<title\b[^>]{0,200}>([^<]{1,1000})/i.exec(html)?.[1];
  const words: Record<string, string | undefined> = {
    title:
      first("dc.title", "dcterms.title", "citation_title", "og:title") ??
      (heading === undefined ? undefined : plain(heading)),
    creator: first("dc.creator", "dcterms.creator", "citation_author"),
    date: first(
      ...["dcterms.created", "dc.date.created", "dc.date", "dcterms.date"],
      ...["citation_publication_date", "citation_date"],
    ),
    holder: first("og:site_name", "citation_publisher"),
  };
  const picture = first("og:image:secure_url", "og:image", "og:image:url", "twitter:image");
  const citation: Record<string, string> = {};
  for (const [key, value] of Object.entries(words)) {
    const cut = clip(value ?? "", CITATION_LIMITS[key as "title"]);
    if (cut !== "" && checkPictureCitation({ [key]: cut }).ok) citation[key] = cut;
  }
  if (address.length <= CITATION_LIMITS.url && isCitationUrl(address)) citation.url = address;
  return { ...(picture === undefined ? {} : { picture }), citation };
}

/**
 * The page a picture's own address belongs to, where the address says so:
 * an archive's permanent ID (`/ark:/67531/metapth1/…`, as the Portal to
 * Texas History has) or a file on Wikimedia Commons.
 */
export function pageOfPicture(address: string): string | undefined {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  const ark = /^(?:\/[^/]+){0,2}?(\/ark:\/\d{5,9}\/[^/]+)\/.+/.exec(url.pathname)?.[1];
  if (ark !== undefined) return `${url.origin}${ark}/`;
  if (url.hostname === "upload.wikimedia.org") {
    const name = /^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(
      url.pathname,
    )?.[1];
    if (name !== undefined) return `https://commons.wikimedia.org/wiki/File:${name}`;
  }
  return undefined;
}

async function textOf(download: Download): Promise<string> {
  const parts: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of download.chunks) {
    parts.push(chunk);
    bytes += chunk.byteLength;
    if (bytes >= MAX_PAGE_BYTES) break;
  }
  return Buffer.concat(parts).subarray(0, MAX_PAGE_BYTES).toString("utf8");
}

const isPage = (download: Download): boolean => PAGE_TYPES.has(download.contentType ?? "");

/** The address as a person pastes it: spaces round it, or no `https://`. */
const typedAddress = (address: unknown): unknown => {
  if (typeof address !== "string") return address;
  const text = address.trim();
  return /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
};

export async function pictureFromWeb(
  service: RecordService,
  files: FileStore,
  context: ServiceContext,
  siteId: string,
  address: unknown,
  options: { readonly signal: AbortSignal; readonly get?: RawGet },
): Promise<ServiceResult<SiteMediaView>> {
  const may = await service.mayAddSiteMedia(context, siteId, {});
  if (!may.ok) return may;
  const signal = AbortSignal.any([options.signal, AbortSignal.timeout(WEB_PICTURE_MS)]);
  const open = (from: unknown, maxBytes: number) =>
    startDownload(from, {
      signal,
      maxBytes,
      ...(options.get === undefined ? {} : { get: options.get }),
    });
  let download: Download | undefined;
  try {
    const typed = typedAddress(address);
    // A page is never refused for its length: only its start is read.
    download = await open(typed, Number.MAX_SAFE_INTEGER);
    let citation: PictureCitation = {};
    if (isPage(download)) {
      const page = pageSays(await textOf(download), download.address);
      download.close();
      if (page.picture === undefined) return refusal("no_picture_on_page");
      citation = page.citation;
      const from = URL.canParse(page.picture, download.address)
        ? new URL(page.picture, download.address).href
        : page.picture;
      download = await open(from, may.value.maxFileBytes);
      if (isPage(download)) return refusal("no_picture_on_page");
    } else {
      if ((download.declaredBytes ?? 0) > may.value.maxFileBytes) return refusal("too_large");
      const itsPage = pageOfPicture(download.address) ?? pageOfPicture(String(typed));
      citation = { url: itsPage ?? download.address };
      if (itsPage !== undefined) {
        // What its page says is a help, never needed.
        const page = await open(itsPage, Number.MAX_SAFE_INTEGER).catch(() => undefined);
        if (page !== undefined && isPage(page)) {
          const says = await textOf(page).catch(() => "");
          citation = { ...citation, ...pageSays(says, page.address).citation };
        }
        page?.close();
      }
      if ((citation.url ?? "").length > CITATION_LIMITS.url || !isCitationUrl(citation.url ?? "")) {
        citation = withoutPart(citation, "url");
      }
    }
    const received = await files.receive(context.organizationId, download.chunks, {
      signal,
      usedBytes: may.value.usedBytes,
      maxBytes: may.value.maxFileBytes,
      ...(download.declaredBytes === undefined ? {} : { declaredBytes: download.declaredBytes }),
    });
    if (!received.ok) {
      return refusal(received.code === "file_too_large" ? "too_large" : received.code);
    }
    const host = new URL(download.address).hostname;
    return await service.addSiteMedia(context, siteId, received.file, {
      description: citation.title ?? clip(host, 250),
      citation: { ...citation, permission: "unsure" },
    });
  } catch (error) {
    if (error instanceof DownloadError) return refusal(error.code);
    if (options.signal.aborted) throw error;
    // It took too long, or stopped part way.
    return refusal("unreachable");
  } finally {
    download?.close();
  }
}
