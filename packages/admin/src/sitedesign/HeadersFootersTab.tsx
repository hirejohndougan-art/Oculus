/**
 * Design › Headers and Footers (T-084f1, D-161): the site's one header and
 * one footer, each up to 10 blocks of headings, text and links, shown on
 * every public page (the header under the site's name and logo, the footer
 * with its menu). Saved together as a draft
 * (`PUT /api/sites/:id/design/header-footer`, D-149) over the live ones
 * (`GET /api/sites/:id/header-footer`) and published with the rest of the
 * design. The server checks them whole; its reasons are shown by the block
 * they are about. Every value is plain text.
 *
 * The notice (T-088b, D-168): one dated notice shown above the header on
 * every public page from its start up to its end. The times are entered in
 * this computer's time zone and sent as UTC instants; all three fields
 * empty means no notice.
 */
import { Suspense, useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BlueprintPage } from "@oculus/core/blueprint";
import { useSaved } from "./saved";
import { saveDraftPart, useDraftStart } from "./draftStart";
import { api, problemText } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import results from "./Results.module.css";
import { reasonsAt } from "./links";
import { FooterSeen, HeaderSeen, type SeenWith } from "./HeaderSeen";
import { siteMenusKey } from "./MenusTab";
import {
  BLOCK_CHOICES,
  BLOCK_NAMES,
  BlockFields,
  blockOf,
  blockRowOf,
  emptyBlock,
  swap,
  type BlockRow,
  type BlockType,
  siteHeaderFooterKey,
} from "./PagesTab";
import {
  MAX_HEADER_FOOTER_BLOCKS,
  MAX_NOTICE_TEXT,
  headerSettingsOf,
  type BuiltPart,
  type SiteNotice,
  type HeaderFooterDraftView,
  type SiteDesignDraft,
  type SiteHeaderFooter,
  type SiteHeaderFooterView,
  type SiteMenus,
  type SiteMenusView,
  type SiteThemeView,
} from "./types";
import { lazyPart } from "../lazyScreen";

/** Its own chunk: the page builder's shapes are needed only once a header is built. */
const HeaderElements = lazyPart(() => import("./HeaderElements"));
const HeaderSettings = lazyPart(() => import("./HeaderSettings"));

/** Whether a header or footer is built in the page builder, today's or Blueprint's. */
function isBuilt(part: BuiltPart): boolean {
  return part.layout !== undefined || part.blueprint !== undefined;
}

const PARTS = ["header", "footer"] as const;
type Part = (typeof PARTS)[number];

const PART_TITLES: Readonly<Record<Part, string>> = {
  get header() {
    return t("admin.sitedesign.headers_footers_tab.header");
  },
  get footer() {
    return t("admin.sitedesign.headers_footers_tab.footer");
  },
};
const PART_HELP: Readonly<Record<Part, string>> = {
  get header() {
    return t("admin.sitedesign.headers_footers_tab.shown_on_every_public_page_under");
  },
  get footer() {
    return t("admin.sitedesign.headers_footers_tab.shown_at_the_foot_of_every");
  },
};

/** Headers and footers hold no images (a record's or the site's): the logo is the header's picture. */
/** No forms either: a form belongs on a page of its own (T-088h1). */
const CHOICES = BLOCK_CHOICES.filter(
  (c) => c.id !== "image" && c.id !== "media" && c.id !== "form",
);

const pad = (n: number) => String(n).padStart(2, "0");

/** A UTC instant as a `datetime-local` value in this computer's time zone ("" when unreadable). */
export function localInputOf(instant: string): string {
  const date = new Date(instant);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * A `datetime-local` value (this computer's time zone) as a UTC instant;
 * anything else is sent as it is, for the server to refuse with its reason.
 */
export function instantOf(local: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return local;
  const date = new Date(local);
  return Number.isNaN(date.getTime()) ? local : date.toISOString();
}

/** The longest tab label (core's MAX_ITEM_TAB_LABEL, S-213). */
export const MAX_ITEM_TAB_LABEL = 60;

/** The tab labels to send (S-213): only the boxes filled in; none when both are empty. */
export function itemTabsOf(
  about: string,
  details: string,
): { about?: string; details?: string } | undefined {
  const a = about.trim();
  const d = details.trim();
  if (a === "" && d === "") return undefined;
  return { ...(a === "" ? {} : { about: a }), ...(d === "" ? {} : { details: d }) };
}

/** The notice to send: none when all three fields are empty. */
export function noticeOf(text: string, start: string, end: string): SiteNotice | undefined {
  if (text.trim() === "" && start === "" && end === "") return undefined;
  return { text, startsAt: instantOf(start), endsAt: instantOf(end) };
}

function timeZoneName(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return t("admin.sitedesign.headers_footers_tab.this_computer_s_time_zone");
  }
}

export { siteHeaderFooterKey };

/** A built header's elements alone: its picture and the like are held apart here. */
function builtHeaderOf({ layout, blueprint }: BuiltPart): Pick<BuiltPart, "layout" | "blueprint"> {
  return {
    ...(layout === undefined ? {} : { layout }),
    ...(blueprint === undefined ? {} : { blueprint }),
  };
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

export function HeadersFootersTab(props: {
  readonly siteId: string;
  readonly draft: HeaderFooterDraftView | null;
  readonly siteName: string;
  /** The look as it would be, for what visitors see. */
  readonly look: SiteThemeView | null;
  /** The menus being drafted; else those live are read. */
  readonly menus: SiteMenus | undefined;
}) {
  const liveMenus = useQuery({
    queryKey: siteMenusKey(props.siteId),
    queryFn: () => api<SiteMenusView>(`/api/sites/${encodeURIComponent(props.siteId)}/menus`),
    enabled: props.menus === undefined,
  });
  const live = useQuery({
    queryKey: siteHeaderFooterKey(props.siteId),
    queryFn: () =>
      api<SiteHeaderFooterView>(`/api/sites/${encodeURIComponent(props.siteId)}/header-footer`),
  });
  if (props.draft === null && live.data === undefined) {
    return live.error === null ? (
      <p role="status">{t("admin.sitedesign.headers_footers_tab.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(live.error)}
      </Note>
    );
  }
  const start = props.draft?.headerFooter ??
    live.data?.headerFooter ?? { header: { blocks: [] }, footer: { blocks: [] } };
  return (
    <Form
      siteId={props.siteId}
      draft={props.draft}
      live={live.data?.version}
      start={start}
      seen={{
        siteName: props.siteName,
        look: props.look,
        menus: props.menus ?? liveMenus.data?.menus,
      }}
    />
  );
}

function Form(props: {
  readonly siteId: string;
  readonly draft: HeaderFooterDraftView | null;
  readonly live: number | undefined;
  readonly start: SiteHeaderFooter;
  readonly seen: SeenWith;
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  const from = useDraftStart(draft, props.live);
  const [rows, setRows] = useState<Record<Part, readonly BlockRow[]>>(() => ({
    header: props.start.header.blocks.map(blockRowOf),
    footer: props.start.footer.blocks.map(blockRowOf),
  }));
  const [adding, setAdding] = useState<Record<Part, BlockType>>({
    header: "text",
    footer: "text",
  });
  const [notice, setNotice] = useState(() => ({
    text: props.start.notice?.text ?? "",
    start: props.start.notice == null ? "" : localInputOf(props.start.notice.startsAt),
    end: props.start.notice == null ? "" : localInputOf(props.start.notice.endsAt),
  }));
  const [tabs, setTabs] = useState(() => ({
    about: props.start.itemTabs?.about ?? "",
    details: props.start.itemTabs?.details ?? "",
  }));
  // The header's elements (T-206a): as built, or being arranged here for the first time.
  const [arranging, setArranging] = useState(isBuilt(props.start.header));
  const [header, setHeader] = useState<BlueprintPage>();
  const [look, setLook] = useState(() => headerSettingsOf(props.start.header));
  const { saved, changed, sent, done } = useSaved();
  const save = useMutation({
    mutationFn: async (body: SiteHeaderFooter) => {
      const reply = await saveDraftPart<{ headerFooter: HeaderFooterDraftView }>(
        siteId,
        "header-footer",
        body,
        from.start,
      );
      from.saved(reply.headerFooter);
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { theme: null, ...old?.draft, headerFooter: reply.headerFooter },
      }));
      return reply.headerFooter;
    },
  });

  function change(part: Part, update: (list: readonly BlockRow[]) => readonly BlockRow[]) {
    changed();
    setRows((old) => ({ ...old, [part]: update(old[part]) }));
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    sent();
    const dated = noticeOf(notice.text, notice.start, notice.end);
    const itemTabs = itemTabsOf(tabs.about, tabs.details);
    save.mutate(
      {
        // A part built in the page builder goes back as it was read (T-131p).
        header: {
          ...(header !== undefined
            ? { blocks: [], blueprint: header }
            : isBuilt(props.start.header)
              ? { ...builtHeaderOf(props.start.header), blocks: [] }
              : { blocks: rows.header.map(blockOf) }),
          ...look,
        },
        footer: isBuilt(props.start.footer)
          ? { ...props.start.footer, blocks: [] }
          : { blocks: rows.footer.map(blockOf) },
        ...(dated === undefined ? {} : { notice: dated }),
        ...(itemTabs === undefined ? {} : { itemTabs }),
      },
      {
        onSuccess: () => {
          done();
        },
      },
    );
  }

  return (
    <form className={records.panel} aria-labelledby="hf-title" onSubmit={submit}>
      <h2 id="hf-title" className={records.sectionTitle}>
        {t("admin.sitedesign.headers_footers_tab.headers_and_footers")}
      </h2>
      <p className={records.meta}>
        {t("admin.sitedesign.headers_footers_tab.this_site_has_one_header")}
      </p>
      <fieldset className={`${styles.menu} ${results.set}`}>
        <legend className={records.sectionTitle}>
          {t("admin.sitedesign.headers_footers_tab.notice")}
        </legend>
        {notice.text + notice.start + notice.end === "" ? null : (
          <Button
            variant="secondary"
            onPress={() => {
              changed();
              setNotice({ text: "", start: "", end: "" });
            }}
          >
            {t("look.notice_off")}
          </Button>
        )}
        <p className={records.meta}>
          {t("admin.sitedesign.headers_footers_tab.a_short_notice_shown_above_the", {
            timeZoneName: timeZoneName(),
          })}
        </p>
        <Field
          label={t("admin.sitedesign.headers_footers_tab.notice_text")}
          name="notice-text"
          value={notice.text}
          maxLength={MAX_NOTICE_TEXT}
          onChange={(text) => {
            changed();
            setNotice((old) => ({ ...old, text }));
          }}
        />
        <div className={settings.row}>
          <Field
            label={t("admin.sitedesign.headers_footers_tab.starts")}
            name="notice-starts"
            type="datetime-local"
            value={notice.start}
            onChange={(start) => {
              changed();
              setNotice((old) => ({ ...old, start }));
            }}
          />
          <Field
            label={t("admin.sitedesign.headers_footers_tab.ends")}
            name="notice-ends"
            type="datetime-local"
            value={notice.end}
            onChange={(end) => {
              changed();
              setNotice((old) => ({ ...old, end }));
            }}
          />
        </div>
        {reasonsAt(save.error, ["headerFooter", "notice"]).length === 0 ? null : (
          <Note tone="amber">{reasonsAt(save.error, ["headerFooter", "notice"]).join(" ")}</Note>
        )}
      </fieldset>
      {PARTS.map((part) => (
        <fieldset key={part} className={`${styles.menu} ${results.set}`}>
          <legend className={records.sectionTitle}>{PART_TITLES[part]}</legend>
          <p className={records.meta}>{PART_HELP[part]}</p>
          {part === "header" ? (
            <HeaderSeen
              siteId={siteId}
              picture={look.homePicture ?? look.picture}
              notice={notice.text}
              with={props.seen}
            />
          ) : (
            <FooterSeen
              siteId={siteId}
              part={props.start.footer}
              blocks={rows.footer.map(blockOf)}
              with={props.seen}
            />
          )}
          {isBuilt(props.start[part]) ? (
            // Built in the page builder (T-131p): edited there, kept here as read.
            <Note tone="blue">
              {t("builder.hf.built")}{" "}
              <TextLink href={`/sites/${siteId}/design/headers-footers/${part}/builder`}>
                {part === "header"
                  ? t("builder.hf.open_built_header")
                  : t("builder.hf.open_built_footer")}
              </TextLink>
            </Note>
          ) : part === "header" && arranging ? null : (
            <>
              <p>
                <TextLink href={`/sites/${siteId}/design/headers-footers/${part}/builder`}>
                  {part === "header" ? t("builder.hf.open_header") : t("builder.hf.open_footer")}
                </TextLink>
              </p>
              {part === "header" ? (
                <div className={settings.row}>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      setArranging(true);
                    }}
                  >
                    {t("admin.sitedesign.header.arrange")}
                  </Button>
                </div>
              ) : null}
              {rows[part].length === 0 ? (
                <p className={records.meta}>
                  {t("admin.sitedesign.headers_footers_tab.no_blocks_yet")}
                </p>
              ) : null}
              {rows[part].length === 0 ? null : (
                <div className={styles.menuList}>
                  {rows[part].map((block, b) => {
                    const reasons = reasonsAt(save.error, ["headerFooter", part, "blocks", b]);
                    return (
                      <div
                        key={block.key}
                        className={styles.menuRow}
                        role="group"
                        aria-label={t(
                          "admin.sitedesign.headers_footers_tab.part_block_value_type",
                          {
                            part: PART_TITLES[part],
                            value: b + 1,
                            type: BLOCK_NAMES[block.type],
                          },
                        )}
                      >
                        <BlockFields
                          block={block}
                          siteId={siteId}
                          onChange={(changed) => {
                            change(part, (list) =>
                              list.map((x) => (x.key === block.key ? changed : x)),
                            );
                          }}
                        />
                        <div className={settings.row}>
                          <Button
                            variant="secondary"
                            isDisabled={b === 0}
                            onPress={() => {
                              change(part, (list) => swap(list, b, -1));
                            }}
                          >
                            {t("admin.sitedesign.headers_footers_tab.move_up")}
                          </Button>
                          <Button
                            variant="secondary"
                            isDisabled={b === rows[part].length - 1}
                            onPress={() => {
                              change(part, (list) => swap(list, b, 1));
                            }}
                          >
                            {t("admin.sitedesign.headers_footers_tab.move_down")}
                          </Button>
                          <Button
                            variant="secondary"
                            onPress={() => {
                              change(part, (list) => list.filter((x) => x.key !== block.key));
                            }}
                          >
                            {t("admin.sitedesign.headers_footers_tab.remove")}
                          </Button>
                        </div>
                        {reasons.length === 0 ? null : (
                          <Note tone="amber">{reasons.join(" ")}</Note>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className={settings.row}>
                <Choice
                  label={t("admin.sitedesign.headers_footers_tab.a_new_part_block", { part })}
                  value={adding[part]}
                  options={CHOICES}
                  onChange={(value) => {
                    const type = CHOICES.find((c) => c.id === value)?.id ?? "text";
                    setAdding((old) => ({ ...old, [part]: type }));
                  }}
                />
                <Button
                  variant="secondary"
                  isDisabled={rows[part].length >= MAX_HEADER_FOOTER_BLOCKS}
                  onPress={() => {
                    change(part, (list) => [...list, emptyBlock(adding[part])]);
                  }}
                >
                  {part === "header"
                    ? t("admin.sitedesign.headers_footers_tab.add_to_the_header")
                    : t("admin.sitedesign.headers_footers_tab.add_to_the_footer")}
                </Button>
              </div>
            </>
          )}
          {part === "header" && arranging ? (
            <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
              <HeaderElements
                siteId={siteId}
                start={
                  isBuilt(props.start.header)
                    ? props.start.header
                    : { blocks: rows.header.map(blockOf) }
                }
                onChange={(next) => {
                  changed();
                  setHeader(next);
                }}
              />
              {reasonsAt(save.error, ["headerFooter", "header"]).length === 0 ? null : (
                <Note tone="amber">
                  {reasonsAt(save.error, ["headerFooter", "header"]).join(" ")}
                </Note>
              )}
            </Suspense>
          ) : null}
          {part === "footer" ? null : (
            <>
              <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
                <HeaderSettings
                  siteId={siteId}
                  value={look}
                  of="site"
                  onChange={(next) => {
                    changed();
                    setLook(next);
                  }}
                />
              </Suspense>
              {(["picture", "homePicture"] as const).map((key) => {
                const why = reasonsAt(save.error, ["headerFooter", "header", key]);
                return why.length === 0 ? null : (
                  <Note key={key} tone="amber">
                    {why.join(" ")}
                  </Note>
                );
              })}
            </>
          )}
        </fieldset>
      ))}
      <fieldset className={`${styles.menu} ${results.set}`}>
        <legend className={records.sectionTitle}>
          {t("admin.sitedesign.headers_footers_tab.item_page_tabs")}
        </legend>
        <p className={records.meta}>
          {t("admin.sitedesign.headers_footers_tab.the_names_of_the_two_tabs", {
            what: t("admin.sitedesign.headers_footers_tab.type"),
          })}
        </p>
        <div className={settings.row}>
          <Field
            label={t("admin.sitedesign.headers_footers_tab.first_tab")}
            name="tab-about"
            value={tabs.about}
            maxLength={MAX_ITEM_TAB_LABEL}
            help={t("admin.sitedesign.headers_footers_tab.usually_about_this_type")}
            onChange={(about) => {
              changed();
              setTabs((old) => ({ ...old, about }));
            }}
          />
          <Field
            label={t("admin.sitedesign.headers_footers_tab.second_tab")}
            name="tab-details"
            value={tabs.details}
            maxLength={MAX_ITEM_TAB_LABEL}
            help={t("admin.sitedesign.headers_footers_tab.usually_technical_details")}
            onChange={(details) => {
              changed();
              setTabs((old) => ({ ...old, details }));
            }}
          />
        </div>
        {reasonsAt(save.error, ["headerFooter", "itemTabs"]).length === 0 ? null : (
          <Note tone="amber">{reasonsAt(save.error, ["headerFooter", "itemTabs"]).join(" ")}</Note>
        )}
      </fieldset>
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">
            {t("admin.sitedesign.headers_footers_tab.header_and_footer_saved_in")}
          </Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          {t("admin.sitedesign.headers_footers_tab.save_header_and_footer")}
        </Button>
      </div>
    </form>
  );
}
