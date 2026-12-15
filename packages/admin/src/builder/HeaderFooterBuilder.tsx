/**
 * The site's header or footer in the page builder (T-131p, D-514), at
 * `/sites/:siteId/design/headers-footers/:part/builder`: the same builder
 * screen as a page's, with the header's own widgets (the logo and site
 * name, a menu, a search box) and the plain ones only, saved in the header
 * and footer's draft (`PUT /api/sites/:id/design/header-footer`, the other
 * part, the notice and the tab labels as read) and published with the rest
 * of the design. The server checks it whole (core's site-header-footer.ts).
 */
import "./words";
import { useRef, type ReactNode } from "react";
import { useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PageLayout } from "@oculus/core/builder";
import { ApiError, api, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { siteHeaderFooterKey } from "../sitedesign/HeadersFootersTab";
import { useSitePages } from "../sitedesign/PagesTab";
import { designDraftKey, useSiteDesignDraft, useSiteTheme } from "../sitedesign/SiteDesign";
import type {
  HeaderFooterDraftView,
  SiteDesignDraft,
  SiteHeaderFooter,
  SiteHeaderFooterView,
} from "../sitedesign/types";
import { BuilderScreen } from "./PageBuilder";
import { HEADER_FOOTER_WIDGETS } from "./model";

export function HeaderFooterBuilder() {
  const { siteId = "", part: asked = "" } = useParams();
  const part = asked === "footer" ? "footer" : asked === "header" ? "header" : undefined;
  const theme = useSiteTheme(siteId);
  const allowed = theme.data !== undefined;
  const drafts = useSiteDesignDraft(allowed ? siteId : undefined);
  const hfDraft = drafts.data?.draft.headerFooter ?? null;
  const pagesDraft = drafts.data?.draft.pages ?? null;
  const liveHf = useQuery({
    queryKey: siteHeaderFooterKey(siteId),
    queryFn: () =>
      api<SiteHeaderFooterView>(`/api/sites/${encodeURIComponent(siteId)}/header-footer`),
    enabled: allowed && drafts.data !== undefined && hfDraft === null,
  });
  const livePages = useSitePages(
    siteId,
    allowed && drafts.data !== undefined && pagesDraft === null,
  );
  const back = (
    <TextLink href={`/sites/${siteId}/design/headers-footers`}>{t("builder.hf.back")}</TextLink>
  );
  if (theme.error instanceof ApiError && theme.error.status === 404) {
    return (
      <>
        <h1 className={records.pageTitle}>{t("builder.title")}</h1>
        <Note tone="blue">{t("builder.not_allowed")}</Note>
      </>
    );
  }
  const headerFooter = hfDraft?.headerFooter ?? liveHf.data?.headerFooter;
  const pages = pagesDraft?.pages ?? livePages.data?.pages;
  const failed = theme.error ?? drafts.error ?? liveHf.error ?? livePages.error;
  if (part === undefined) {
    return <Note tone="amber">{t("builder.page_gone")}</Note>;
  }
  if (headerFooter === undefined || pages === undefined || theme.data === undefined) {
    return failed === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(failed)}
      </Note>
    );
  }
  const stored = theme.data.settings;
  const effective =
    drafts.data?.draft.theme?.settings.effective ??
    (stored !== null && !("unreadableTheme" in stored) ? stored.effective : undefined);
  return (
    <PartTarget
      key={part}
      siteId={siteId}
      part={part}
      draft={hfDraft}
      start={headerFooter}
      pages={pages.pages}
      colors={effective?.colors ?? {}}
      back={back}
    />
  );
}

function PartTarget(props: {
  readonly siteId: string;
  readonly part: "header" | "footer";
  readonly draft: HeaderFooterDraftView | null;
  readonly start: SiteHeaderFooter;
  readonly pages: Parameters<typeof BuilderScreen>[0]["pages"];
  readonly colors: Readonly<Record<string, string>>;
  readonly back: ReactNode;
}) {
  const { siteId, part } = props;
  const queries = useQueryClient();
  const base = useRef<{ doc: SiteHeaderFooter; version: number | null }>({
    doc: props.start,
    version: props.draft?.version ?? null,
  });
  const own = props.start[part];
  return (
    <BuilderScreen
      siteId={siteId}
      theme={{ colors: props.colors }}
      back={props.back}
      target={{
        kind: part,
        id: part,
        title: part === "header" ? t("builder.hf.title_header") : t("builder.hf.title_footer"),
        address: t("builder.hf.where"),
        layout: own.layout,
        blocks: own.blocks,
      }}
      pages={props.pages}
      globals={[]}
      errorPrefix={["headerFooter", part, "layout"]}
      addable={HEADER_FOOTER_WIDGETS}
      saveLayout={async (layout: PageLayout) => {
        const now = base.current;
        const body: SiteHeaderFooter = { ...now.doc, [part]: { blocks: [], layout } };
        const reply = await api<{ headerFooter: HeaderFooterDraftView }>(
          `/api/sites/${encodeURIComponent(siteId)}/design/header-footer`,
          {
            method: "PUT",
            body,
            ...(now.version === null ? { ifNoneMatch: true } : { ifMatch: now.version }),
          },
        );
        queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
          draft: { theme: null, ...old?.draft, headerFooter: reply.headerFooter },
        }));
        base.current = {
          doc: reply.headerFooter.headerFooter,
          version: reply.headerFooter.version,
        };
      }}
      onPublished={() => {
        base.current = { doc: base.current.doc, version: null };
      }}
    />
  );
}
