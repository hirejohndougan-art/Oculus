/**
 * "View on public site" (S-907c): at the top of every record, opens the
 * record's public page in a new tab, with the edit bar for those who may
 * have it (openPublic.ts). The server asks the public reader, as a visitor
 * would (`GET /api/records/:id/public-page`): a record no visitor can see
 * says why instead of opening a page that isn't there. Asked again at the
 * press, since it may have changed. Unsaved changes, and a change waiting
 * for approval, aren't on the public page yet: it says so.
 */
import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { newTab, withEditBar } from "../frame/openPublic";
import { t } from "../i18n";
import { recordKey } from "./queries";
import styles from "./Records.module.css";

interface PublicPage {
  readonly url?: string;
  readonly pendingChange?: boolean;
  readonly reason?: string;
}

/** The record's public page, when `url` is one: `/records/<id>` on an http(s) origin. */
export function publicPageAddress(url: unknown, recordId: string): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    const parsed = new URL(url);
    const web = parsed.protocol === "https:" || parsed.protocol === "http:";
    return web &&
      parsed.username === "" &&
      parsed.password === "" &&
      parsed.search === "" &&
      parsed.hash === "" &&
      parsed.pathname.endsWith(`/records/${recordId}`)
      ? parsed.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

/** Why no visitor sees the record. */
function whyNot(reason: string | undefined): string {
  switch (reason) {
    case "draft":
      return t("records.view_public.draft");
    case "ready_for_review":
      return t("records.view_public.ready_for_review");
    case "withdrawn":
      return t("records.view_public.withdrawn");
    case "no_site":
      return t("records.view_public.no_site");
    case "no_public_address":
      return t("records.view_public.no_public_address");
    case "no_mapping":
      return t("records.view_public.no_mapping");
    default:
      return t("records.view_public.not_shown");
  }
}

/** The record's public page as a visitor would find it (asked once for the button and the key facts). */
export function usePublicPage(siteId: string, recordId: string, version: number, state: string) {
  return useQuery({
    queryKey: [...recordKey(recordId), "public-page", version, state],
    queryFn: () =>
      api<PublicPage>(`/api/records/${encodeURIComponent(recordId)}/public-page`, {
        site: siteId,
      }),
    retry: false,
  });
}

export function ViewOnPublicSite(props: {
  readonly siteId: string;
  readonly recordId: string;
  /** The record's home site, whose public pages show it. */
  readonly homeSiteId: string | undefined;
  readonly version: number;
  readonly state: string;
  /** The form holds changes that aren't saved. */
  readonly unsaved: boolean;
}) {
  const { recordId, siteId } = props;
  const noteId = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const page = usePublicPage(siteId, recordId, props.version, props.state);
  const address = publicPageAddress(page.data?.url, recordId);
  const hidden = page.data !== undefined && address === undefined;

  async function view() {
    setProblem(undefined);
    const tab = newTab();
    if (tab === undefined) {
      setProblem(t("records.view_public.blocked"));
      return;
    }
    setBusy(true);
    try {
      const now = await page.refetch({ throwOnError: true });
      const plain = publicPageAddress(now.data?.url, recordId);
      if (plain === undefined) {
        // The reason shows beside the button, from the answer just read.
        tab.close();
        return;
      }
      const home = props.homeSiteId ?? siteId;
      tab.location.replace(await withEditBar(home, plain, `/records/${recordId}`));
    } catch (error) {
      tab.close();
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  const notes = hidden
    ? [whyNot(page.data.reason)]
    : address === undefined
      ? []
      : [
          ...(props.unsaved ? [t("records.view_public.unsaved")] : []),
          ...(page.data?.pendingChange === true ? [t("records.view_public.pending")] : []),
        ];
  return (
    <div className={styles.viewPublic}>
      <Button
        variant="secondary"
        isDisabled={busy || page.isPending || hidden}
        onPress={() => void view()}
        {...(notes.length === 0 ? {} : { "aria-describedby": noteId })}
      >
        {t("records.view_public.view")}
        <span className="visually-hidden">
          {" "}
          {t("admin.frame.view_public_site.opens_in_a_new_tab")}
        </span>
      </Button>
      <div aria-live="polite">
        {notes.length === 0 ? null : (
          <p id={noteId} className={styles.meta}>
            {notes.join(" ")}
          </p>
        )}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </div>
    </div>
  );
}
