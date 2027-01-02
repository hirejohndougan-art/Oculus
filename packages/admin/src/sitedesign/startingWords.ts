/** What a new exhibit says until someone writes it, in the person's language (T-207p). */
import type { StartingWords } from "@oculus/core/blueprint";
import { t } from "../i18n";
import { namedParts } from "./pageLists";

/** This address, or with the first number after it that no page has. */
export async function freeAddress(siteId: string, wanted: string): Promise<string> {
  const tries = Array.from({ length: 50 }, (_, n) =>
    n === 0 ? wanted : `${wanted}-${String(n + 1)}`,
  );
  const taken = new Set((await namedParts(siteId, { addresses: tries })).map((p) => p.address));
  // With all of them taken the server says so.
  return tries.find((address) => !taken.has(address)) ?? wanted;
}

export const startingWords = (): StartingWords => ({
  firstPage: t("exhibits.first_page"),
  start: t("exhibits.menu_start"),
  introduction: t("exhibits.start.introduction"),
  firstText: t("exhibits.start.first_text"),
  introductionName: t("exhibits.start.introduction_name"),
  listName: t("exhibits.start.list_name"),
  layouts: {
    photo_essay: {
      title: t("exhibits.layout.photo_essay"),
      lead: t("exhibits.start.photo_lead"),
      picture: t("exhibits.start.photo_picture"),
    },
    timeline: {
      title: t("exhibits.layout.timeline"),
      lead: t("exhibits.start.time_lead"),
      date: t("exhibits.start.time_date"),
      event: t("exhibits.start.time_event"),
      text: t("exhibits.start.time_text"),
    },
    map_tour: {
      title: t("exhibits.layout.map_tour"),
      lead: t("exhibits.start.map_lead"),
      map: t("exhibits.start.map_title"),
      stop: t("exhibits.start.map_stop"),
      text: t("exhibits.start.map_text"),
    },
    one_object: {
      title: t("exhibits.start.object_title"),
      lead: t("exhibits.start.object_lead"),
      facts: t("exhibits.start.object_facts"),
      columns: [t("exhibits.start.object_what"), t("exhibits.start.object_this")],
      rows: [
        [t("exhibits.start.object_made_in"), t("exhibits.start.object_years")],
        [t("exhibits.start.object_made_by"), t("exhibits.start.object_maker")],
        [t("exhibits.start.object_made_of"), t("exhibits.start.object_materials")],
        [t("exhibits.start.object_size"), t("exhibits.start.object_sizes")],
      ],
      closer: t("exhibits.start.object_closer"),
      detail: t("exhibits.start.object_detail"),
      meaning: t("exhibits.start.object_meaning"),
      story: t("exhibits.start.object_story"),
    },
    cards: {
      title: t("exhibits.start.cards_title"),
      date: t("exhibits.start.time_date"),
      name: t("exhibits.start.cards_name"),
      text: t("exhibits.start.cards_text"),
    },
  },
});
