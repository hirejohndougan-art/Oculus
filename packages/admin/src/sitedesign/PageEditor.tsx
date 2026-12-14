/**
 * Edit mode for one of the site's own pages (T-087b, D-166 note): where the
 * public site's edit bar's Edit page leads (`/sites/:siteId/design/pages/:pageId`).
 *
 * The page is shown as visitors see it, between the site's header and
 * footer, which are drawn but locked (they are edited under Headers and
 * Footers). Only the page changes: its title and its blocks, each shown as
 * it reads on the site with Edit, Move up, Move down and Remove. Saving
 * keeps the change in the design draft (`PUT /api/sites/:id/design/pages`,
 * the other pages as they are), published with the rest of the design.
 *
 * Edit mode lives in the admin, not on the public host: the public host
 * has no authority to change anything (D-166) and runs no script (D-147).
 * The server decides who may edit (`GET /api/sites/:id/theme` is 404 to
 * anyone else, and the page says so); every value is shown as text.
 */
import { useState, type ReactNode, type SubmitEvent } from "react";
import { useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { siteHeaderFooterKey } from "./HeadersFootersTab";
import { reasonsAt } from "./links";
import { useFooterCredit } from "../sitesettings/SiteSettings";
import {
  BLOCK_CHOICES,
  BLOCK_NAMES,
  BlockFields,
  blockOf,
  blockRowOf,
  emptyBlock,
  swap,
  useSitePages,
  type BlockRow,
  type BlockType,
} from "./PagesTab";
import { useSiteDesignDraft, useSiteTheme } from "./SiteDesign";
import {
  MAX_PAGE_BLOCKS,
  MAX_PAGE_TITLE,
  type PageBlock,
  type PagesDraftView,
  type SiteDesignDraft,
  type SiteHeaderFooter,
  type SiteHeaderFooterView,
  type SitePage,
  type SitePages,
} from "./types";
import { t } from "../i18n";

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

/** One block as it reads on the public site (text only, never markup). */
export function BlockPreview(props: { readonly block: PageBlock }) {
  const { block } = props;
  switch (block.type) {
    case "heading":
      return (
        <p className={block.level === 3 ? styles.previewSmallHeading : styles.previewHeading}>
          {block.text}
        </p>
      );
    case "text":
      return (
        <>
          {block.paragraphs.map((p, i) => (
            <p key={i} className={styles.previewText}>
              {p}
            </p>
          ))}
        </>
      );
    case "image":
      return (
        <p className={styles.previewText}>
          <span className={records.meta}>Image: </span>
          {block.description}
          {block.caption === undefined ? null : (
            <>
              <br />
              <span className={records.meta}>Caption: </span>
              {block.caption}
            </>
          )}
        </p>
      );
    case "links":
      return (
        <ul className={styles.previewLinks}>
          {block.items.map((item, i) => (
            <li key={i}>{item.label}</li>
          ))}
        </ul>
      );
  }
}

/** The site's header or footer, drawn but locked. */
function LockedPart(props: {
  readonly siteId: string;
  readonly which: "header" | "footer";
  readonly siteName: string;
  readonly blocks: readonly PageBlock[];
}) {
  const name = props.which === "header" ? "The site's header" : "The site's footer";
  // "Powered by Oculus" ends the footer as on the public pages (T-108),
  // unless the site turned it off; while the setting loads it is drawn.
  const credit = useFooterCredit(props.which === "footer" ? props.siteId : undefined);
  return (
    <section className={styles.locked} aria-label={`${name} (locked)`}>
      {props.which === "header" ? <p className={styles.previewHeading}>{props.siteName}</p> : null}
      {props.blocks.map((block, i) => (
        <BlockPreview key={i} block={block} />
      ))}
      {props.which === "footer" && credit.data?.shown !== false ? (
        <p className={records.meta}>{t("admin.sitedesign.page_editor.powered_by_oculus")}</p>
      ) : null}
      <p className={records.meta}>
        {name} is locked here. Change it under{" "}
        <TextLink href={`/sites/${props.siteId}/design/headers-footers`}>
          {t("admin.sitedesign.page_editor.headers_and_footers")}
        </TextLink>
        .
      </p>
    </section>
  );
}

/** Sites › Design › edit mode for one page. */
export function PageEditor() {
  const { me } = useOutletContext<FrameContext>();
  const { siteId = "", pageId = "" } = useParams();
  const site = me.sites.find((s) => s.siteId === siteId);
  const theme = useSiteTheme(siteId);
  const allowed = theme.data !== undefined;
  const drafts = useSiteDesignDraft(allowed ? siteId : undefined);
  const pagesDraft = drafts.data?.draft.pages ?? null;
  const hfDraft = drafts.data?.draft.headerFooter ?? null;
  const live = useSitePages(siteId, allowed && drafts.data !== undefined && pagesDraft === null);
  const liveHf = useQuery({
    queryKey: siteHeaderFooterKey(siteId),
    queryFn: () =>
      api<SiteHeaderFooterView>(`/api/sites/${encodeURIComponent(siteId)}/header-footer`),
    enabled: allowed && drafts.data !== undefined && hfDraft === null,
  });
  const back = (
    <TextLink href={`/sites/${siteId}/design/pages`}>
      {t("admin.sitedesign.page_editor.back_to_pages")}
    </TextLink>
  );

  if (theme.error instanceof ApiError && theme.error.status === 404) {
    return (
      <>
        <h1 className={records.pageTitle}>{t("admin.sitedesign.page_editor.edit_page")}</h1>
        <Note tone="blue">{t("admin.sitedesign.page_editor.only_this_site_s_managers")}</Note>
      </>
    );
  }
  if (theme.error !== null) {
    return (
      <Note tone="amber" alert>
        {problemText(theme.error)}
      </Note>
    );
  }
  const pages = pagesDraft?.pages ?? live.data?.pages;
  const headerFooter = hfDraft?.headerFooter ?? liveHf.data?.headerFooter;
  const failed = drafts.error ?? live.error ?? liveHf.error;
  if (pages === undefined || headerFooter === undefined) {
    return failed === null ? (
      <p role="status">{t("admin.sitedesign.page_editor.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(failed)}
      </Note>
    );
  }
  const page = pages.pages.find((p) => p.id === pageId);
  if (page === undefined) {
    return (
      <>
        <h1 className={records.pageTitle}>{t("admin.sitedesign.page_editor.edit_page")}</h1>
        <Note tone="amber">{t("admin.sitedesign.page_editor.this_page_isn_t_there")}</Note>
        <p>{back}</p>
      </>
    );
  }
  return (
    <PageEditForm
      key={page.id}
      siteId={siteId}
      siteName={site?.siteName ?? "This site"}
      draft={pagesDraft}
      start={pages}
      page={page}
      headerFooter={headerFooter}
      back={back}
    />
  );
}

function PageEditForm(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly draft: PagesDraftView | null;
  readonly start: SitePages;
  readonly page: SitePage;
  readonly headerFooter: SiteHeaderFooter;
  readonly back: ReactNode;
}) {
  const { siteId, draft, start, page } = props;
  const queries = useQueryClient();
  const [title, setTitle] = useState(page.title);
  const [blocks, setBlocks] = useState<readonly BlockRow[]>(() => page.blocks.map(blockRowOf));
  const [editing, setEditing] = useState<number>();
  const [adding, setAdding] = useState<BlockType>("text");
  const [saved, setSaved] = useState(false);
  const index = start.pages.findIndex((p) => p.id === page.id);
  const save = useMutation({
    mutationFn: async (body: SitePages) => {
      const reply = await api<{ pages: PagesDraftView }>(
        `/api/sites/${encodeURIComponent(siteId)}/design/pages`,
        {
          method: "PUT",
          body,
          ...(draft === null ? { ifNoneMatch: true } : { ifMatch: draft.version }),
        },
      );
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { theme: null, ...old?.draft, pages: reply.pages },
      }));
      return reply.pages;
    },
  });

  function change(update: (old: readonly BlockRow[]) => readonly BlockRow[]) {
    setSaved(false);
    setBlocks(update);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    const changed: SitePage = { ...page, title, blocks: blocks.map(blockOf) };
    // Only this page changes; the others are sent as they are.
    save.mutate(
      { pages: start.pages.map((p) => (p.id === page.id ? changed : p)) },
      {
        onSuccess: () => {
          setSaved(true);
          setEditing(undefined);
        },
      },
    );
  }

  const at = (...rest: (string | number)[]) =>
    reasonsAt(save.error, ["pages", "pages", index, ...rest]);
  const shownTitle = title.trim() === "" ? "A page with no title" : title;

  return (
    <>
      <h1 className={records.pageTitle}>Edit page: {shownTitle}</h1>
      <p className={records.lead}>
        The page as visitors see it at {page.address}. Only the page changes here; your changes are
        kept in the design draft until you publish it. {props.back}
      </p>
      <LockedPart
        siteId={siteId}
        which="header"
        siteName={props.siteName}
        blocks={props.headerFooter.header.blocks}
      />
      <form
        className={records.panel}
        aria-label={t("admin.sitedesign.page_editor.the_page")}
        onSubmit={submit}
      >
        <TextInput
          label={t("admin.sitedesign.page_editor.title")}
          value={title}
          maxLength={MAX_PAGE_TITLE}
          isRequired
          errors={at("title")}
          onChange={(value) => {
            setSaved(false);
            setTitle(value);
          }}
        />
        {blocks.length === 0 ? (
          <p className={records.meta}>
            {t("admin.sitedesign.page_editor.this_page_has_no_blocks")}
          </p>
        ) : null}
        <ol className={styles.menuList}>
          {blocks.map((block, b) => {
            const reasons = at("blocks", b);
            const label = `Block ${String(b + 1)}: ${BLOCK_NAMES[block.type]}`;
            return (
              <li key={block.key} className={styles.previewBlock} role="group" aria-label={label}>
                {editing === block.key ? (
                  <div className={styles.menuRow}>
                    <BlockFields
                      block={block}
                      pages={start.pages}
                      onChange={(changed) => {
                        change((old) => old.map((x) => (x.key === block.key ? changed : x)));
                      }}
                    />
                  </div>
                ) : (
                  <BlockPreview block={blockOf(block)} />
                )}
                <div className={settings.row}>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      setEditing(editing === block.key ? undefined : block.key);
                    }}
                  >
                    {editing === block.key
                      ? t("admin.sitedesign.page_editor.done")
                      : t("admin.sitedesign.page_editor.edit")}
                  </Button>
                  <Button
                    variant="secondary"
                    isDisabled={b === 0}
                    onPress={() => {
                      change((old) => swap(old, b, -1));
                    }}
                  >
                    {t("admin.sitedesign.page_editor.move_up")}
                  </Button>
                  <Button
                    variant="secondary"
                    isDisabled={b === blocks.length - 1}
                    onPress={() => {
                      change((old) => swap(old, b, 1));
                    }}
                  >
                    {t("admin.sitedesign.page_editor.move_down")}
                  </Button>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      change((old) => old.filter((x) => x.key !== block.key));
                      if (editing === block.key) setEditing(undefined);
                    }}
                  >
                    {t("admin.sitedesign.page_editor.remove")}
                  </Button>
                </div>
                {reasons.length === 0 ? null : <Note tone="amber">{reasons.join(" ")}</Note>}
              </li>
            );
          })}
        </ol>
        <div className={settings.row}>
          <Choice
            label={t("admin.sitedesign.page_editor.a_new_block")}
            value={adding}
            options={BLOCK_CHOICES}
            onChange={(value) => {
              setAdding(BLOCK_CHOICES.find((c) => c.id === value)?.id ?? "text");
            }}
          />
          <Button
            variant="secondary"
            isDisabled={blocks.length >= MAX_PAGE_BLOCKS}
            onPress={() => {
              const block = emptyBlock(adding);
              change((old) => [...old, block]);
              setEditing(block.key);
            }}
          >
            {t("admin.sitedesign.page_editor.add_the_block")}
          </Button>
        </div>
        <Problems error={save.error} />
        {saved ? (
          <div aria-live="polite">
            <Note tone="green">{t("admin.sitedesign.page_editor.page_saved_in_the_draft")}</Note>
          </div>
        ) : null}
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("admin.sitedesign.page_editor.save_the_page")}
          </Button>
        </div>
      </form>
      <LockedPart
        siteId={siteId}
        which="footer"
        siteName={props.siteName}
        blocks={props.headerFooter.footer.blocks}
      />
    </>
  );
}
