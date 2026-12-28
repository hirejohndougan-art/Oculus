/**
 * One exhibit's own draft (T-207b, D-1051): what of it waits to be
 * published, Publish for it alone, throwing its changes away, and taking a
 * published one down. The site's own changes have their own bar.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import type { Exhibit } from "./exhibits";
import type { ExhibitReview } from "./reviewCalls";
import { PublishBar } from "./PublishBar";
import { PublishDate } from "./PublishDate";
import { sitePagesKey } from "./pageLists";
import type { SiteThemeView } from "./types";

/** An exhibit as `GET /api/sites/:id/exhibits/:exhibitId` has it. */
export interface ExhibitView {
  readonly id: string;
  readonly exhibit: Exhibit;
  readonly version: number;
  readonly address: string;
  readonly live: boolean;
  readonly removed: boolean;
  readonly waiting: number;
  readonly changed: number;
  readonly nothing: boolean;
  readonly waits?: string;
  /** It is off the site and kept (S-2940). */
  readonly away?: { readonly place: "past" | "trash" };
  /** Its review, when it waits for a site manager or was sent back (T-207f). */
  readonly review?: ExhibitReview;
  readonly tag: string;
  /** The site's colours and fonts as visitors see them, which its own look changes (T-207h). */
  readonly siteLook?: Pick<SiteThemeView["effective"], "colors" | "fonts"> & {
    /** How the site's theme draws a header (S-2950). */
    readonly headerStyle?: string;
  };
  /** Its colours can't be read over the site's now, so its pages have the site's look. */
  readonly lookUnreadable?: boolean;
}

const at = (siteId: string, exhibitId: string) =>
  `/api/sites/${encodeURIComponent(siteId)}/exhibits/${encodeURIComponent(exhibitId)}`;

export async function readExhibit(siteId: string, exhibitId: string): Promise<ExhibitView> {
  return (await api<{ exhibit: ExhibitView }>(at(siteId, exhibitId))).exhibit;
}

/** Under the site's pages, so whatever changes one of them reads this again. */
export function useExhibit(siteId: string, exhibitId: string) {
  return useQuery({
    queryKey: [...sitePagesKey(siteId), "exhibit", exhibitId],
    queryFn: () => readExhibit(siteId, exhibitId),
  });
}

export function ExhibitBar(props: {
  readonly siteId: string;
  readonly exhibitId: string;
  /** Called once it is gone: thrown away before it was ever published, or taken off. */
  readonly onGone: () => void;
  /** Called once it was published, taken down or put back, with it still there. */
  readonly onChanged?: () => Promise<void>;
}) {
  const { siteId, exhibitId } = props;
  const queries = useQueryClient();
  const read = useExhibit(siteId, exhibitId);
  const [asking, setAsking] = useState(false);
  const now = read.data;
  const refresh = () => queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
  /** Sends a change of this exhibit as it is seen here; what is left of it, or gone. */
  const send = async (path: string, options: { readonly method?: "DELETE"; body?: object }) => {
    const { exhibit } = await api<{ exhibit: ExhibitView | null }>(
      `${at(siteId, exhibitId)}/${path}`,
      { ...options, ifMatchDraft: now?.tag ?? "d" },
    );
    if (exhibit === null) props.onGone();
    else await props.onChanged?.();
  };
  const takeDown = useMutation({
    mutationFn: () => send("unpublish", { body: {} }),
    onSuccess: async () => {
      setAsking(false);
      await refresh();
    },
  });
  if (now === undefined) {
    return read.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(read.error)}
      </Note>
    );
  }
  const { live, waits, changed, waiting } = now;
  const text = waits ?? (changed === 0 && now.nothing ? undefined : sayWaiting(now));
  return (
    <>
      <PublishBar
        text={text}
        note={
          waiting > 0 && waits === undefined && text === undefined
            ? t("page_list.only_drafts", { count: waiting })
            : live && text === undefined
              ? t("exhibit.all_published")
              : undefined
        }
        publish={(confirm) => send("publish", { body: confirm === undefined ? {} : { confirm } })}
        published={t("exhibit.published")}
        discard={() => send("draft", { method: "DELETE" })}
        discarded={t(live ? "exhibit.discarded" : "exhibit.discarded_new")}
        refresh={refresh}
        words={{
          publish: t("exhibit.publish"),
          sure: live ? t("exhibit.discard_sure") : t("exhibit.discard_new_sure"),
          ...(live
            ? {}
            : { discard: t("exhibit.to_trash"), discardYes: t("exhibit.to_trash_yes") }),
        }}
        more={
          live && !asking ? (
            <Button
              variant="secondary"
              onPress={() => {
                setAsking(true);
              }}
            >
              {t("exhibit.take_down")}
            </Button>
          ) : undefined
        }
      />
      <PublishDate
        siteId={siteId}
        exhibitId={exhibitId}
        tag={now.tag}
        waits={text !== undefined && waits === undefined}
      />
      {asking && live ? (
        <div className={settings.row} role="group" aria-label={t("exhibit.take_down")}>
          <span>{t("exhibit.take_down_sure")}</span>
          <Button
            variant="primary"
            isDisabled={takeDown.isPending}
            onPress={() => {
              takeDown.mutate();
            }}
          >
            {t("exhibit.take_down_yes")}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              setAsking(false);
            }}
          >
            {t("exhibit.take_down_no")}
          </Button>
        </div>
      ) : null}
      <Problems error={takeDown.error} />
      {live ? null : (
        <p className={records.meta}>
          {t(now.away?.place === "past" ? "exhibit.unseen_past" : "exhibit.unseen")}
        </p>
      )}
    </>
  );
}

/** What of it visitors don't see yet, in words. */
function sayWaiting(now: ExhibitView): string {
  if (now.removed) return t("exhibit.waits_removed");
  return now.live ? t("exhibit.waits_changes", { count: now.changed }) : t("exhibit.waits_new");
}
