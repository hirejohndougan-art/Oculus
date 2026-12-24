/**
 * The item a wizard was started from (S-931c): `?item=<record>` in its
 * address, from the item's own page. Its title is read from the server, so
 * an address can't put words in a wizard, and a record the person can't see
 * simply isn't filled in. An unfinished wizard picked up keeps its own.
 */
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { api } from "../api";
import { isRecordId, type ReadRecordReply } from "../records/model";

export interface StartItem {
  readonly recordId: string;
  readonly title: string;
}

export function useStartItem(
  siteId: string,
  draftId: string | null | undefined,
): { readonly pending: boolean; readonly item: StartItem | undefined } {
  const [search] = useSearchParams();
  const asked = search.get("item");
  const id = draftId == null && isRecordId(asked ?? undefined) ? (asked ?? "") : "";
  const read = useQuery({
    // Read afresh for this visit, then kept: the wizard starts from it once.
    queryKey: ["wizard-start-item", siteId, id],
    queryFn: () => api<ReadRecordReply>(`/api/records/${encodeURIComponent(id)}`, { site: siteId }),
    enabled: id !== "",
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  });
  const record = read.data?.record;
  return {
    pending: id !== "" && read.isPending,
    item: record === undefined ? undefined : { recordId: record.id, title: record.title },
  };
}
