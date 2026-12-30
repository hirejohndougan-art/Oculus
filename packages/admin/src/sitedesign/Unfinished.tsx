/**
 * What an exhibit still has to have written, said where it is published: in
 * the builder's window (S-3240) and in the Exhibits list (S-3390).
 */
import { useQueries } from "@tanstack/react-query";
import { Note } from "../components/ui";
import { t } from "../i18n";
import type { Exhibit } from "./exhibits";
import { readPart } from "./pageLists";
import type { SitePage } from "./types";

/** At most this many pages are looked through for words still to be written. */
const LOOKED_THROUGH = 40;

/** Its pages that still have the words they started with, by name. */
export function Unfinished(props: { readonly siteId: string; readonly exhibit: Exhibit }) {
  const { siteId, exhibit } = props;
  const names = useQueries({
    queries: [exhibit.coverPageId, ...exhibit.pageIds].slice(0, LOOKED_THROUGH).map((id) => ({
      queryKey: ["site", siteId, "still-to-write", id],
      queryFn: async () => {
        // It brings the builder's words with it, which the Exhibits list does without until then.
        const { stillToWrite } = await import("./stillToWrite");
        const { name, document } = await readPart<SitePage>(siteId, id);
        return stillToWrite(document) ? name : "";
      },
      // As they are now, each time publishing is asked about.
      gcTime: 0,
    })),
    combine: (answers) =>
      answers.flatMap((a) => (a.data === undefined || a.data === "" ? [] : [a.data])),
  });
  if (names.length === 0) return null;
  return (
    <Note tone="amber">
      {t("exhibits.unfinished")}
      <ul>
        {names.map((name, i) => (
          <li key={i}>{name}</li>
        ))}
      </ul>
    </Note>
  );
}
