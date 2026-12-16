/**
 * IIIF Presentation API 3.0 manifests for published digital assets (T-058b,
 * D-131).
 *
 * A manifest is built only from what the public sites already show: the
 * record's public output (its Dublin Core values and URL) and the files
 * `GET /records/:id` lists (T-058a), with each image's width and height read
 * from its header. One canvas per image, painted with the file itself;
 * T-058c adds an Image API service to each body. Nothing staff-only goes in:
 * no file names, no staff fields (the public output has none), no IDs but
 * the public URLs.
 *
 * Built as plain data and sent as `application/ld+json`; the context is the
 * Presentation 3 context (https://iiif.io/api/presentation/3.0/).
 */
import type { DublinCoreValues } from "@oculus/core";
import type { tagRegionPixels } from "@oculus/core/photo-tags";

export const PRESENTATION_CONTEXT = "http://iiif.io/api/presentation/3/context.json";

/** The image types a canvas may be painted with: those a browser decodes. */
export const MANIFEST_IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
]);

/** At most this many canvases in one manifest (the first images, oldest first). */
export const MAX_MANIFEST_CANVASES = 100;

/** The labels shown for the Dublin Core terms in a manifest's metadata (English). */
export const TERM_LABELS: Readonly<Record<string, string>> = Object.freeze({
  alternative: "Alternative title",
  creator: "Creator",
  contributor: "Contributor",
  publisher: "Publisher",
  date: "Date",
  created: "Date created",
  description: "Description",
  abstract: "Abstract",
  type: "Type",
  format: "Format",
  extent: "Extent",
  medium: "Medium",
  identifier: "Identifier",
  bibliographicCitation: "Citation",
  source: "Source",
  language: "Language",
  relation: "Relation",
  isPartOf: "Part of",
  hasPart: "Has part",
  isFormatOf: "Format of",
  hasFormat: "Has format",
  replaces: "Replaces",
  isReplacedBy: "Replaced by",
  coverage: "Coverage",
  spatial: "Place",
  temporal: "Time period",
  subject: "Subject",
  rights: "Rights",
  accessRights: "Access",
  license: "License",
  rightsHolder: "Rights holder",
  provenance: "Provenance",
});

/**
 * A rights URI IIIF's `rights` property takes (Presentation 3.0 §3.3.1):
 * a Creative Commons license or public domain mark, or a
 * RightsStatements.org statement, as those vocabularies write them. Others
 * stay in the metadata only.
 */
const RIGHTS_URI =
  /^https?:\/\/((?:rightsstatements\.org\/vocab\/[A-Za-z-]+\/[0-9]+\.[0-9]+\/|creativecommons\.org\/(?:licenses\/[a-z-]+\/[0-9]+\.[0-9]+\/(?:[a-z-]+\/)?|publicdomain\/(?:zero|mark)\/1\.0\/)))$/;

/**
 * The value for `rights`: the first rights value that is one of those
 * URIs, in the `http://` form both vocabularies define (a record may hold
 * the `https://` address people copy from a browser).
 */
export function manifestRights(values: readonly string[]): string | undefined {
  for (const value of values) {
    const match = RIGHTS_URI.exec(value);
    if (match?.[1] !== undefined) return `http://${match[1]}`;
  }
  return undefined;
}

/**
 * A person tagged in one of the images (T-195b, D-471), as a W3C Web
 * Annotation on that image's canvas: only the public tags the public pages
 * show (0550's `public_photo_tags`), in fractions of the image.
 */
export interface ManifestTag {
  readonly id: string;
  /** The image's file ID (its canvas). */
  readonly fileId: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** The person's public title, or the name typed; none for an unidentified person. */
  readonly label?: string;
  /** The person's public page, when the tag names a record public on the site. */
  readonly personUrl?: string;
  /** An unidentified person's public note ("man, second from left"). */
  readonly note?: string;
}

/** An image of the record, as it goes on a canvas. */
export interface ManifestImage {
  /** Where the image is sent (T-058a's file URL). */
  readonly url: string;
  /** The file's ID, which names its canvas. */
  readonly id: string;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
  /**
   * The image's IIIF image service (S-437b4), when `url` is its whole
   * picture (`full/max`): named on the body, so a viewer can zoom with it.
   */
  readonly service?: string;
}

type Language = Readonly<Record<string, readonly string[]>>;

const none = (values: readonly string[]): Language => ({ none: [...values] });
const en = (value: string): Language => ({ en: [value] });

/**
 * The manifest for a record at `manifestUrl`, whose public output is
 * `recordUrl` and `dublinCore`, painted with `images` (at most
 * `MAX_MANIFEST_CANVASES` are used).
 */
export function buildManifest(input: {
  readonly manifestUrl: string;
  readonly recordUrl: string;
  readonly dublinCore: DublinCoreValues;
  readonly images: readonly ManifestImage[];
  /** People tagged in the images (T-195b): annotations on their canvases. */
  readonly tags?: readonly ManifestTag[];
  /**
   * `@oculus/core/photo-tags`'s `tagRegionPixels`, passed in by the caller
   * that loaded it with the tags (never loaded at start-up); without it no
   * annotations are made.
   */
  readonly tagPixels?: typeof tagRegionPixels | undefined;
  /** The item's IIIF Content Search service (T-157b), where it has text to search. */
  readonly searchUrl?: string;
}): Record<string, unknown> {
  const { manifestUrl, recordUrl, dublinCore } = input;
  const titles = dublinCore.title ?? [];
  const label = titles.length > 0 ? none(titles) : en("Untitled");
  const metadata = Object.entries(dublinCore)
    .filter(
      (entry): entry is [string, readonly string[]] =>
        // The title is the label and the description the summary: not said twice.
        entry[0] !== "title" &&
        entry[0] !== "description" &&
        Object.hasOwn(TERM_LABELS, entry[0]) &&
        Array.isArray(entry[1]) &&
        entry[1].length > 0,
    )
    .map(([term, values]) => ({ label: en(TERM_LABELS[term] ?? term), value: none(values) }));
  const rights = manifestRights(dublinCore.rights ?? []);
  const summary = dublinCore.description ?? [];
  const items = input.images.slice(0, MAX_MANIFEST_CANVASES).map((image, index) => {
    const canvas = `${manifestUrl.replace(/\/manifest$/, "")}/canvas/${image.id}`;
    return {
      id: canvas,
      type: "Canvas",
      label: en(`Image ${String(index + 1)}`),
      width: image.width,
      height: image.height,
      items: [
        {
          id: `${canvas}/page`,
          type: "AnnotationPage",
          items: [
            {
              id: `${canvas}/page/image`,
              type: "Annotation",
              motivation: "painting",
              body: {
                id: image.url,
                type: "Image",
                format: image.mediaType,
                width: image.width,
                height: image.height,
                ...(image.service === undefined
                  ? {}
                  : { service: [{ id: image.service, type: "ImageService3", profile: "level1" }] }),
              },
              target: canvas,
            },
          ],
        },
      ],
      ...(input.tagPixels === undefined
        ? {}
        : tagAnnotations(canvas, image, input.tags ?? [], input.tagPixels)),
    };
  });
  return {
    "@context": PRESENTATION_CONTEXT,
    id: manifestUrl,
    type: "Manifest",
    label,
    ...(metadata.length > 0 ? { metadata } : {}),
    ...(summary.length > 0 ? { summary: none(summary) } : {}),
    ...(rights === undefined ? {} : { rights }),
    ...(input.searchUrl === undefined
      ? {}
      : { service: [{ id: input.searchUrl, type: "SearchService2" }] }),
    // The record's public reply is data, not a page for people: `seeAlso`.
    // (`homepage` waits for the item page, T-080b.)
    seeAlso: [{ id: recordUrl, type: "Dataset", label, format: "application/json" }],
    items,
  };
}

/**
 * A canvas's tags as one annotation page (T-195b, D-471): motivation
 * "identifying" when the tag names a person (a textual body with the name,
 * and the person's page), "tagging" otherwise (the name typed, or
 * "Unidentified person" and its note); the target is the canvas with the
 * box in pixels (`#xywh=`, from `pixels`, core's `tagRegionPixels`).
 */
function tagAnnotations(
  canvas: string,
  image: ManifestImage,
  tags: readonly ManifestTag[],
  pixels: typeof tagRegionPixels,
): { annotations?: unknown[] } {
  const mine = tags.filter((t) => t.fileId === image.id);
  if (mine.length === 0) return {};
  const items = mine.map((tag) => {
    const box = pixels(tag, image.width, image.height);
    const label =
      tag.label ??
      (tag.note === undefined ? "Unidentified person" : `Unidentified person (${tag.note})`);
    const text = {
      type: "TextualBody",
      value: label,
      format: "text/plain",
      purpose: "identifying",
    };
    return {
      id: `${canvas}/tags/${tag.id}`,
      type: "Annotation",
      motivation: tag.personUrl === undefined ? "tagging" : "identifying",
      body:
        tag.personUrl === undefined
          ? { ...text, purpose: "tagging" }
          : [text, { id: tag.personUrl, type: "Text", format: "text/html", label: none([label]) }],
      target: `${canvas}#xywh=${String(box.x)},${String(box.y)},${String(box.w)},${String(box.h)}`,
    };
  });
  return { annotations: [{ id: `${canvas}/tags`, type: "AnnotationPage", items }] };
}

export const SEARCH_CONTEXT = "http://iiif.io/api/search/2/context.json";

/** The most hits one content search answers with. */
export const MAX_CONTENT_SEARCH_HITS = 500;
/** The most characters of a content search's `q` read. */
export const MAX_CONTENT_SEARCH_QUERY = 500;

/** A word found on a page, in its page image's pixels (T-157b). */
export interface ContentSearchHit {
  readonly fileId: string;
  /** The page image's size the box is in. */
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly word: string;
}

/**
 * A IIIF Content Search 2.0 answer (T-157b): one annotation page of
 * `supplementing` annotations, each a word found (its text as the body),
 * targeting its canvas with the box in the canvas's pixels (`#xywh=`):
 * the page image's box scaled to the canvas's size (a capped copy, T-158,
 * is the same picture smaller). Hits on files with no canvas are left
 * out. Every hit is listed; nothing is paged.
 */
export function contentSearchPage(input: {
  readonly searchUrl: string;
  /** `<origin>/iiif/<id>/canvas/`: a canvas is this and its file's ID, as in the manifest. */
  readonly canvasBase: string;
  readonly query: string;
  readonly hits: readonly ContentSearchHit[];
  readonly canvases: ReadonlyMap<string, Pick<ManifestImage, "width" | "height">>;
}): Record<string, unknown> {
  const items: unknown[] = [];
  for (const hit of input.hits) {
    const canvas = input.canvases.get(hit.fileId);
    if (canvas === undefined || items.length >= MAX_CONTENT_SEARCH_HITS) continue;
    const sx = canvas.width / hit.width;
    const sy = canvas.height / hit.height;
    const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(hit.x * sx)));
    const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(hit.y * sy)));
    const w = Math.max(1, Math.min(canvas.width - x, Math.ceil(hit.w * sx)));
    const h = Math.max(1, Math.min(canvas.height - y, Math.ceil(hit.h * sy)));
    const target = `${input.canvasBase}${hit.fileId}`;
    items.push({
      id: `${input.searchUrl}/hit/${String(items.length + 1)}`,
      type: "Annotation",
      motivation: "supplementing",
      body: { type: "TextualBody", value: hit.word, format: "text/plain" },
      target: `${target}#xywh=${String(x)},${String(y)},${String(w)},${String(h)}`,
    });
  }
  return {
    "@context": SEARCH_CONTEXT,
    id: `${input.searchUrl}?q=${encodeURIComponent(input.query)}`,
    type: "AnnotationPage",
    items,
  };
}
