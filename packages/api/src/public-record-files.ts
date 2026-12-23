/**
 * A record's files on one of the site's own pages (T-200d3): its recordings,
 * with the browser's own player, captions and transcript, or all its files
 * to download. The files are those its own page would list, found by the
 * same public rules, and each is served by the item page's routes, which
 * check it again. Loaded with `import()` when a page has such a block.
 */
import { html, type SafeHtml } from "./pages.js";
import { kindText, recordingPlayers, sizeText, type PageRecordFiles } from "./public-pages.js";
import { pt } from "./public-words.js";

export function recordFilesHtml(
  block: { readonly show: "play" | "download"; readonly heading?: string },
  record: PageRecordFiles,
  index: number,
  language: string | undefined,
): SafeHtml | "" {
  const id = `page-files-${String(index + 1)}`;
  const words = block.heading ?? record.title;
  const heading = html`<h2 id="${id}"><a href="/records/${record.id}">${words}</a></h2>`;
  if (block.show === "play") {
    if (record.recordings.length === 0) return "";
    const several = record.recordings.length > 1;
    return html`<section class="page-recordings" aria-labelledby="${id}">
      ${heading}
      ${recordingPlayers(language, record.id, record.recordings, (n) =>
        several
          ? `${record.title}: ${pt(language, "public.item.recording_n", { n })}`
          : record.title,
      )}
    </section>`;
  }
  return html`<section class="page-downloads" aria-labelledby="${id}">
    ${heading}
    <ul class="files">
      ${record.files.map(
        (f, n) =>
          html`<li>
            <a href="${f.url}" download aria-describedby="${id}"
              >${pt(language, "public.item.download_file", { n: n + 1 })}</a
            >
            <span class="muted"
              >(${kindText(f.mediaType, language)}, ${sizeText(f.size, language)})</span
            >
          </li>`,
      )}
    </ul>
  </section>`;
}
