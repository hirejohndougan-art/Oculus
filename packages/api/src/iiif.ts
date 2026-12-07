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

/** An image of the record, as it goes on a canvas. */
export interface ManifestImage {
  /** Where the image is sent (T-058a's file URL). */
  readonly url: string;
  /** The file's ID, which names its canvas. */
  readonly id: string;
  readonly mediaType: string;
  readonly width: number;
  readonly height: number;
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
              },
              target: canvas,
            },
          ],
        },
      ],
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
    // The record's public reply is data, not a page for people: `seeAlso`.
    // (`homepage` waits for the item page, T-080b.)
    seeAlso: [{ id: recordUrl, type: "Dataset", label, format: "application/json" }],
    items,
  };
}
