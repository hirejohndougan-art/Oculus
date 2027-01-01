/**
 * "Hide from the public" under a record's photo (S-3530; John, 2026-12-30:
 * "i need an easier way to hide media from the public"), on the item's page
 * and the photo's own: one press hides the photo that is open, or shows it
 * again, and for an item with several, all of them. The same rule and the
 * same request as the panel on the photo's Access tab (T-132b, D-403): the
 * server says who may, and a person who may do neither sees no button.
 */
import { useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { sendInCalls } from "../sets/batch-calls";
import { assetHiddenKey, type AssetHidden } from "./assetHidden";

interface Result {
  readonly id: string;
  readonly outcome: string;
  readonly media?: number;
  readonly issues?: readonly { readonly message: string }[];
}

/** Everything that says whether a photo is hidden, read again. */
async function readAgain(queries: QueryClient): Promise<void> {
  await queries.invalidateQueries({
    predicate: ({ queryKey }) =>
      queryKey[0] === "record" && (queryKey[2] === "scans" || queryKey[2] === "hidden"),
  });
}

export function HidePhoto(props: {
  readonly siteId: string;
  /** The open photo's own record. */
  readonly recordId: string;
  /** The item they are photos of, and how many of them are hidden. */
  readonly all?: { readonly itemId: string; readonly count: number; readonly hidden: number };
}) {
  const { siteId, recordId, all } = props;
  const queries = useQueryClient();
  const now = useQuery({
    queryKey: assetHiddenKey(recordId),
    queryFn: () =>
      api<AssetHidden>(`/api/records/${encodeURIComponent(recordId)}/hidden`, { site: siteId }),
    retry: false,
  });
  const [said, setSaid] = useState<{
    readonly of: string;
    readonly tone: "green" | "amber";
    readonly text: string;
  }>();
  const [busy, setBusy] = useState(false);
  // A ref, not only state: a second press before the re-render must not send twice.
  const sending = useRef(false);

  const attempt = async (work: () => Promise<string>) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      setSaid({ of: recordId, tone: "green", text: await work() });
    } catch (error) {
      setSaid({ of: recordId, tone: "amber", text: problemText(error) });
    }
    await readAgain(queries);
    setBusy(false);
    sending.current = false;
  };
  const one = (hidden: boolean) =>
    attempt(async () => {
      await api(`/api/records/${encodeURIComponent(recordId)}/hidden`, {
        method: "PUT",
        body: { hidden },
        site: siteId,
      });
      return t(hidden ? "records.photos.now_hidden" : "records.photos.now_shown");
    });
  const every = (hidden: boolean) =>
    attempt(async () => {
      // An item with very many takes more than one call (S-3610).
      const results = await sendInCalls(
        [{ id: all?.itemId ?? "" }],
        1,
        async ([item]) =>
          (
            await api<{ results: readonly Result[] }>("/api/picked-records", {
              method: "POST",
              site: siteId,
              body: { action: hidden ? "hide" : "show", recordIds: [item?.id], confirm: true },
            })
          ).results,
      );
      const left = results.find((r) => r.outcome === "refused" || r.outcome === "not_reached");
      if (left !== undefined) {
        throw new Error(
          left.outcome === "not_reached"
            ? t("batch.not_reached")
            : (left.issues ?? []).map((i) => i.message).join(" "),
        );
      }
      return t(hidden ? "records.photos.all_hidden" : "records.photos.all_shown");
    });

  if (now.data === undefined || (!now.data.canHide && !now.data.canShow)) return null;
  const { hidden, canHide, canShow } = now.data;
  const several = all !== undefined && all.count > 1 ? all : undefined;
  return (
    <>
      <Button
        variant="secondary"
        isDisabled={busy || (hidden ? !canShow : !canHide)}
        onPress={() => void one(!hidden)}
      >
        {t(hidden ? "records.photos.show_public" : "records.photos.hide")}
      </Button>
      {several !== undefined && several.hidden < several.count && canHide ? (
        <Button variant="link" isDisabled={busy} onPress={() => void every(true)}>
          {t("records.photos.hide_all", { count: several.count })}
        </Button>
      ) : null}
      {several !== undefined && several.hidden > 0 && canShow ? (
        <Button variant="link" isDisabled={busy} onPress={() => void every(false)}>
          {t("records.photos.show_all", { count: several.count })}
        </Button>
      ) : null}
      <div aria-live="polite">
        {said?.of !== recordId ? null : <Note tone={said.tone}>{said.text}</Note>}
      </div>
    </>
  );
}
