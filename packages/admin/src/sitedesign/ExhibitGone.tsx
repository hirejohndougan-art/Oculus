/**
 * Items of a published exhibit that visitors no longer see (T-207i): which,
 * since when, and the page each is on, so it can be taken out or replaced.
 * The bell's notice leads here.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Note } from "../components/ui";
import { adminLanguage, t } from "../i18n";
import { PlaceLink } from "../records/PageUses";
import { sitePagesKey } from "./pageLists";

interface GoneItem {
  readonly recordId: string;
  readonly title: string | null;
  readonly deleted: boolean;
  readonly at: string;
  readonly place: { readonly kind: "page" | "exhibit"; readonly id: string; readonly name: string };
}

export function ExhibitGone(props: { readonly siteId: string; readonly exhibitId: string }) {
  const { siteId, exhibitId } = props;
  const gone = useQuery({
    queryKey: [...sitePagesKey(siteId), "exhibit-gone", exhibitId],
    queryFn: async () =>
      (
        await api<{ items: readonly GoneItem[] }>(
          `/api/sites/${encodeURIComponent(siteId)}/exhibits/${encodeURIComponent(exhibitId)}/gone-items`,
        )
      ).items,
  });
  const items = gone.data ?? [];
  if (items.length === 0) return null;
  return (
    <Note tone="amber">
      <p>{t("exhibit.gone.lead", { count: new Set(items.map((i) => i.recordId)).size })}</p>
      <ul>
        {items.map((item) => (
          <li key={`${item.place.id} ${item.recordId}`}>
            {t(item.deleted ? "exhibit.gone.deleted" : "exhibit.gone.item", {
              title: item.title ?? t("exhibit.gone.unnamed"),
              day: new Date(item.at).toLocaleDateString(adminLanguage(), { dateStyle: "medium" }),
            })}{" "}
            <PlaceLink siteId={siteId} exhibitId={exhibitId} place={item.place} />
          </li>
        ))}
      </ul>
      <p>{t("exhibit.gone.help")}</p>
    </Note>
  );
}
