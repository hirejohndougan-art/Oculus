/**
 * Editing one labelled link (T-084c, T-084d2): the menus and the pages'
 * lists of links share it. A link goes to the site's home page, one of its
 * own pages (chosen from them), a record (by its ID), a search or a web
 * address; the server checks it whole (core's site-menus.ts).
 */
import { ApiError } from "../api";
import { Choice, TextInput } from "../records/controls";
import { STANDARD_PAGES } from "@oculus/core/standard-page-list";
import records from "../records/Records.module.css";
import type { PagesSummary } from "./pageLists";
import { PartPicker, type FreshPart } from "./PartPicker";
import type { MenuItem } from "./types";
import { t } from "../i18n";

export type LinkType = MenuItem["link"]["type"];

/** One link as edited: the value is the record ID, the page's ID, the standard page's key, the search or the address. */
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
    id: "standard",
    get label() {
      return t("standard_pages.link");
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
            : link.type === "standard"
              ? link.page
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
            : row.type === "standard"
              ? { type: "standard" as const, page: value }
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

/** A standard page a menu may link to; `away` says why the menu doesn't show it now, if it doesn't. */
export interface StandardChoice {
  readonly id: string;
  readonly label: string;
  readonly away?: string;
}

/** A standard page's name, in the person's language. */
export function standardName(key: string): string {
  return t(`standard_pages.name.${key}`);
}

/** The standard pages a menu may link to, as the site's pages (the draft's, else the live ones) have them. */
export function standardChoices(
  pages: Pick<PagesSummary, "standard" | "hidden">,
): readonly StandardChoice[] {
  return STANDARD_PAGES.filter((p) => p.address !== "" && p.key !== "home").map((p) => {
    const own = pages.standard.find((x) => x.address === p.address);
    const away = pages.hidden.some((h) => h === p.key)
      ? t("standard_pages.away_hidden")
      : p.kind === "own" && (own === undefined || own.waiting)
        ? t("standard_pages.away_draft")
        : undefined;
    return { id: p.key, label: standardName(p.key), ...(away === undefined ? {} : { away }) };
  });
}

/** The label, where the link goes, and what it needs for that. */
export function LinkFields(props: {
  readonly row: LinkRow;
  readonly siteId: string;
  /** Pages made on this screen and not saved yet. */
  readonly fresh?: readonly FreshPart[];
  readonly maxLabel: number;
  /** The standard pages it may go to (T-205c): a menu's links; left out, there is no such choice. */
  readonly standard?: readonly StandardChoice[];
  /** Its words are edited elsewhere: only where it goes. */
  readonly withoutLabel?: boolean;
  readonly onChange: (row: LinkRow) => void;
}) {
  const { row, standard } = props;
  const chosen = row.type === "standard" ? standard?.find((s) => s.id === row.value) : undefined;
  return (
    <>
      {props.withoutLabel === true ? null : (
        <TextInput
          label={t("admin.sitedesign.links.label")}
          value={row.label}
          maxLength={props.maxLabel}
          isRequired
          onChange={(label) => {
            props.onChange({ ...row, label });
          }}
        />
      )}
      <Choice
        label={t("admin.sitedesign.links.goes_to")}
        value={row.type}
        options={LINK_CHOICES.filter((c) => c.id !== "standard" || standard !== undefined)}
        onChange={(value) => {
          const type = LINK_CHOICES.find((c) => c.id === value)?.id ?? "home";
          props.onChange({ ...row, type, value: "" });
        }}
      />
      {row.type === "home" ? null : row.type === "standard" ? (
        <>
          <Choice
            label={t("standard_pages.which")}
            value={row.value}
            placeholder={t("admin.sitedesign.links.choose_a_page")}
            options={(standard ?? []).map(({ id, label }) => ({ id, label }))}
            onChange={(value) => {
              const name = standard?.find((s) => s.id === value)?.label ?? "";
              // A link still without words of its own is named after the page.
              const unnamed = row.label.trim() === "" || row.label === chosen?.label;
              props.onChange({ ...row, value, label: unnamed ? name : row.label });
            }}
          />
          {chosen?.away === undefined ? null : <p className={records.meta}>{chosen.away}</p>}
        </>
      ) : row.type === "page" ? (
        <PartPicker
          siteId={props.siteId}
          kind="page"
          label={t("admin.sitedesign.links.the_page")}
          value={row.value}
          {...(props.fresh === undefined ? {} : { fresh: props.fresh })}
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
