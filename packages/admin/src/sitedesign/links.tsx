/**
 * Editing one labelled link (T-084c, T-084d2): the menus and the pages'
 * lists of links share it. A link goes to the site's home page, one of its
 * own pages (chosen from them), a record (by its ID), a search or a web
 * address; the server checks it whole (core's site-menus.ts).
 */
import { ApiError } from "../api";
import { Choice, TextInput } from "../records/controls";
import type { MenuItem, SitePage } from "./types";
import { t } from "../i18n";

export type LinkType = MenuItem["link"]["type"];

/** One link as edited: the value is the record ID, the page's ID, the search or the address. */
export interface LinkRow {
  readonly key: number;
  readonly label: string;
  readonly type: LinkType;
  readonly value: string;
}

export const LINK_CHOICES: readonly { id: LinkType; label: string }[] = [
  {
    id: "home",
    get label() {
      return t("admin.sitedesign.links.the_site_s_home_page");
    },
  },
  {
    id: "page",
    get label() {
      return t("admin.sitedesign.links.one_of_the_site_s_pages");
    },
  },
  {
    id: "record",
    get label() {
      return t("admin.sitedesign.links.a_record");
    },
  },
  {
    id: "search",
    get label() {
      return t("admin.sitedesign.links.a_search");
    },
  },
  {
    id: "url",
    get label() {
      return t("admin.sitedesign.links.a_web_address");
    },
  },
];

const VALUE_LABELS: Readonly<Record<"record" | "search" | "url", string>> = {
  get record() {
    return t("admin.sitedesign.links.the_record_s_id");
  },
  get search() {
    return t("admin.sitedesign.links.search_for");
  },
  get url() {
    return t("admin.sitedesign.links.web_address_https");
  },
};

let nextKey = 0;
/** A fresh key for a row of a list being edited (React's, never sent). */
export function newKey(): number {
  nextKey += 1;
  return nextKey;
}

export function linkRowOf(item: MenuItem): LinkRow {
  const { link } = item;
  const value =
    link.type === "record"
      ? link.recordId
      : link.type === "page"
        ? link.pageId
        : link.type === "search"
          ? link.query
          : link.type === "url"
            ? link.url
            : "";
  return { key: newKey(), label: item.label, type: link.type, value };
}

export function linkItemOf(row: LinkRow): MenuItem {
  const value = row.value.trim();
  const link =
    row.type === "record"
      ? { type: "record" as const, recordId: value }
      : row.type === "page"
        ? { type: "page" as const, pageId: value }
        : row.type === "search"
          ? { type: "search" as const, query: value }
          : row.type === "url"
            ? { type: "url" as const, url: value }
            : { type: "home" as const };
  return { label: row.label, link };
}

/** The server's reasons whose path starts with `prefix` (after the part's own name). */
export function reasonsAt(error: unknown, prefix: readonly (string | number)[]): string[] {
  if (!(error instanceof ApiError)) return [];
  const issues = error.body.issues;
  if (!Array.isArray(issues)) return [];
  const out: string[] = [];
  for (const raw of issues as unknown[]) {
    if (typeof raw !== "object" || raw === null) continue;
    const { path, message } = raw as { path?: unknown; message?: unknown };
    if (!Array.isArray(path) || typeof message !== "string") continue;
    if (prefix.every((p, i) => path[i] === p)) out.push(message);
  }
  return out;
}

/** The label, where the link goes, and what it needs for that. */
export function LinkFields(props: {
  readonly row: LinkRow;
  readonly pages: readonly SitePage[];
  readonly maxLabel: number;
  readonly onChange: (row: LinkRow) => void;
}) {
  const { row, pages } = props;
  return (
    <>
      <TextInput
        label={t("admin.sitedesign.links.label")}
        value={row.label}
        maxLength={props.maxLabel}
        isRequired
        onChange={(label) => {
          props.onChange({ ...row, label });
        }}
      />
      <Choice
        label={t("admin.sitedesign.links.goes_to")}
        value={row.type}
        options={LINK_CHOICES}
        onChange={(value) => {
          const type = LINK_CHOICES.find((c) => c.id === value)?.id ?? "home";
          props.onChange({ ...row, type, value: "" });
        }}
      />
      {row.type === "home" ? null : row.type === "page" ? (
        <Choice
          label={t("admin.sitedesign.links.the_page")}
          value={row.value}
          placeholder={
            pages.length === 0
              ? t("admin.sitedesign.links.this_site_has_no_pages")
              : t("admin.sitedesign.links.choose_a_page")
          }
          options={pages.map((p) => ({ id: p.id, label: `${p.title} (${p.address})` }))}
          onChange={(value) => {
            props.onChange({ ...row, value });
          }}
        />
      ) : (
        <TextInput
          label={VALUE_LABELS[row.type]}
          value={row.value}
          isRequired
          onChange={(value) => {
            props.onChange({ ...row, value });
          }}
        />
      )}
    </>
  );
}
