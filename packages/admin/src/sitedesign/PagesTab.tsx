/**
 * Design › Pages (T-084d2, D-161): the site's own pages, such as "About
 * us" or "Visit", each a title, an address on the site (`/about`) and a
 * list of blocks: headings, text, a record's image with its required text
 * description, and lists of links. All the pages are saved together as a
 * draft (`PUT /api/sites/:id/design/pages`, D-149) over the live ones
 * (`GET /api/sites/:id/pages`) and published with the rest of the design.
 *
 * `?page=<id>` opens that page for editing (the public site's edit bar,
 * T-087a).
 *
 * The collection blocks (T-085c): a search box, browse facets, an item
 * grid, a finding-aid tree, a featured item and recent additions, each with
 * its settings; a record is chosen by its ID or found by words
 * (`GET /api/records?q=`, the staff list, so only records the person may
 * see). What visitors see of them is decided by the public pages (D-080).
 *
 * The server checks the pages whole (core's `validateSitePages`): addresses
 * the public site already uses are refused, and so is any markup; its
 * reasons are shown by the page and block they are about. Every value is
 * plain text, here and on the public pages.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import type { ListedRecord } from "../records/model";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { LinkFields, linkItemOf, linkRowOf, newKey, reasonsAt, type LinkRow } from "./links";
import {
  LEGAL_PAGES,
  MAX_FILMSTRIP_ITEMS,
  MAX_MAP_PLACES,
  MAX_GRID_ITEMS,
  MAX_POSTCARD_MESSAGE,
  MAX_MENU_LABEL,
  MAX_RECENT_ITEMS,
  MAX_SEARCH_LABEL,
  MAX_PAGE_ADDRESS,
  MAX_PAGE_BLOCKS,
  MAX_PAGE_TITLE,
  MAX_PAGES,
  type PageBlock,
  type PagesDraftView,
  type SiteDesignDraft,
  type SitePage,
  type SitePageBlock,
  type SitePages,
  type SitePagesView,
} from "./types";

export type BlockType = SitePageBlock["type"];

/** One block as edited; only the fields of its type are sent. */
export interface BlockRow {
  readonly key: number;
  readonly type: BlockType;
  readonly level: "2" | "3";
  /** A heading's words, or a text block's paragraphs separated by blank lines. */
  readonly text: string;
  readonly recordId: string;
  readonly description: string;
  readonly caption: string;
  readonly links: readonly LinkRow[];
  /** An item grid's or recent additions' number of records, as typed. */
  readonly count: string;
  /** A film strip's record IDs, as typed (T-086c). */
  readonly frames: readonly string[];
  /** A placed global block's ID (T-088f1), kept as it is. */
  readonly globalId: string;
}

interface PageRow {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly blocks: readonly BlockRow[];
}

export const BLOCK_CHOICES: readonly { id: BlockType; label: string }[] = [
  { id: "heading", label: "Heading" },
  { id: "text", label: "Text" },
  { id: "image", label: "A record's image" },
  { id: "media", label: "An image from the site's media" },
  { id: "links", label: "List of links" },
];

/** The collection blocks (T-085): pages only, never headers and footers. */
export const COLLECTION_CHOICES: readonly { id: BlockType; label: string }[] = [
  { id: "search", label: "Search box" },
  { id: "facets", label: "Browse facets" },
  { id: "items", label: "Item grid" },
  { id: "tree", label: "Finding-aid tree" },
  { id: "featured", label: "Featured item" },
  { id: "recent", label: "Recent additions" },
];

/** The theme blocks (T-086): pages only, never headers and footers. */
export const THEME_CHOICES: readonly { id: BlockType; label: string }[] = [
  { id: "decades", label: "Decade bar" },
  { id: "filmstrip", label: "Film strip" },
  { id: "departures", label: "Departure board" },
  { id: "postcard", label: "Postcard" },
  { id: "map", label: "Map" },
];

const PAGE_CHOICES = [...BLOCK_CHOICES, ...COLLECTION_CHOICES, ...THEME_CHOICES];

export const BLOCK_NAMES: Readonly<Record<BlockType, string>> = {
  heading: "Heading",
  text: "Text",
  image: "Image",
  media: "Site image",
  links: "Links",
  search: "Search box",
  facets: "Browse facets",
  items: "Item grid",
  tree: "Finding-aid tree",
  featured: "Featured item",
  recent: "Recent additions",
  decades: "Decade bar",
  filmstrip: "Film strip",
  departures: "Departure board",
  postcard: "Postcard",
  map: "Map",
  global: "Global block",
};

export function sitePagesKey(siteId: string) {
  return ["site", siteId, "pages"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

/** The site's live pages (`enabled` false: not asked for yet). */
export function useSitePages(siteId: string, enabled = true) {
  return useQuery({
    queryKey: sitePagesKey(siteId),
    queryFn: () => api<SitePagesView>(`/api/sites/${encodeURIComponent(siteId)}/pages`),
    enabled,
  });
}

export function emptyBlock(type: BlockType): BlockRow {
  return {
    key: newKey(),
    type,
    level: "2",
    text: "",
    recordId: "",
    description: "",
    caption: "",
    links: type === "links" ? [linkRowOf({ label: "", link: { type: "home" } })] : [],
    count: type === "items" ? "12" : type === "recent" || type === "departures" ? "6" : "",
    frames: type === "filmstrip" || type === "map" ? [""] : [],
    globalId: "",
  };
}

/** A typed number as a number when it is a whole one; otherwise NaN (sent as null), for the server to refuse. */
function countOf(text: string): number {
  const n = Number(text.trim());
  return text.trim() !== "" && Number.isInteger(n) ? n : Number.NaN;
}

const optional = (key: string, text: string) => (text.trim() === "" ? {} : { [key]: text });

export function blockRowOf(block: SitePageBlock): BlockRow {
  const row = emptyBlock(block.type);
  switch (block.type) {
    case "heading":
      return { ...row, level: block.level === 3 ? "3" : "2", text: block.text };
    case "text":
      return { ...row, text: block.paragraphs.join("\n\n") };
    case "image":
      return {
        ...row,
        recordId: block.recordId,
        description: block.description,
        caption: block.caption ?? "",
      };
    case "media":
      return {
        ...row,
        recordId: block.mediaId,
        description: block.description,
        caption: block.caption ?? "",
      };
    case "links":
      return { ...row, links: block.items.map(linkRowOf) };
    case "search":
      return { ...row, text: textOf(block.label) };
    case "facets":
      return { ...row, text: textOf(block.heading) };
    case "recent":
      return { ...row, text: textOf(block.heading), count: String(block.count) };
    case "items":
      return { ...row, recordId: block.recordId, count: String(block.count) };
    case "tree":
      return { ...row, recordId: block.recordId };
    case "featured":
      return {
        ...row,
        recordId: block.recordId,
        description: block.description,
        caption: textOf(block.caption),
      };
    case "decades":
      return { ...row, text: textOf(block.heading) };
    case "departures":
      return { ...row, text: textOf(block.heading), count: String(block.count) };
    case "filmstrip":
      return { ...row, text: textOf(block.heading), frames: block.frames.map((f) => f.recordId) };
    case "map":
      // A map's places are edited in the frames' list.
      return { ...row, text: textOf(block.heading), frames: block.places.map((p) => p.recordId) };
    case "postcard":
      // The message is edited in the caption's place.
      return {
        ...row,
        recordId: block.recordId,
        description: block.description,
        caption: textOf(block.message),
      };
    case "global":
      return { ...row, globalId: block.globalId };
  }
}

const textOf = (value: string | undefined): string => value ?? "";

/** A page's block as sent: a global block placed stays as it was (T-088f1). */
function pageBlockOf(row: BlockRow): SitePageBlock {
  return row.type === "global" ? { type: "global", globalId: row.globalId } : blockOf(row);
}

/** A block as sent (a header's, footer's or page's; never a global block placed). */
export function blockOf(row: BlockRow): PageBlock {
  switch (row.type) {
    case "heading":
      return { type: "heading", level: row.level === "3" ? 3 : 2, text: row.text };
    case "text":
      // Paragraphs are separated by blank lines; a single line break joins.
      return {
        type: "text",
        paragraphs: row.text
          .split(/\n\s*\n/)
          .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
          .filter((p) => p !== ""),
      };
    case "image":
      return {
        type: "image",
        recordId: row.recordId.trim(),
        description: row.description,
        ...(row.caption.trim() === "" ? {} : { caption: row.caption }),
      };
    case "media":
      return {
        type: "media",
        mediaId: row.recordId.trim(),
        description: row.description,
        ...(row.caption.trim() === "" ? {} : { caption: row.caption }),
      };
    case "links":
      return { type: "links", items: row.links.map(linkItemOf) };
    case "search":
      return { type: "search", ...optional("label", row.text) };
    case "facets":
      return { type: "facets", ...optional("heading", row.text) };
    case "recent":
      return { type: "recent", ...optional("heading", row.text), count: countOf(row.count) };
    case "items":
      return { type: "items", recordId: row.recordId.trim(), count: countOf(row.count) };
    case "tree":
      return { type: "tree", recordId: row.recordId.trim() };
    case "featured":
      return {
        type: "featured",
        recordId: row.recordId.trim(),
        description: row.description,
        ...optional("caption", row.caption),
      };
    case "decades":
      return { type: "decades", ...optional("heading", row.text) };
    case "departures":
      return { type: "departures", ...optional("heading", row.text), count: countOf(row.count) };
    case "filmstrip":
      return {
        type: "filmstrip",
        ...optional("heading", row.text),
        frames: row.frames.map((id) => ({ recordId: id.trim() })),
      };
    case "map":
      return {
        type: "map",
        ...optional("heading", row.text),
        places: row.frames.map((id) => ({ recordId: id.trim() })),
      };
    case "postcard":
      return {
        type: "postcard",
        recordId: row.recordId.trim(),
        description: row.description,
        ...optional("message", row.caption),
      };
    case "global":
      throw new TypeError("A global block placed is sent by pageBlockOf.");
  }
}

function pageRowOf(page: SitePage): PageRow {
  return {
    id: page.id,
    title: page.title,
    address: page.address,
    blocks: page.blocks.map(blockRowOf),
  };
}

function pageOf(row: PageRow): SitePage {
  return {
    id: row.id,
    title: row.title,
    address: row.address.trim(),
    blocks: row.blocks.map(pageBlockOf),
  };
}

export function swap<T>(list: readonly T[], index: number, by: -1 | 1): readonly T[] {
  const a = list[index];
  const b = list[index + by];
  if (a === undefined || b === undefined) return list;
  const copy = [...list];
  copy[index] = b;
  copy[index + by] = a;
  return copy;
}

export function PagesTab(props: {
  readonly siteId: string;
  readonly draft: PagesDraftView | null;
}) {
  const live = useSitePages(props.siteId);
  if (props.draft === null && live.data === undefined) {
    return live.error === null ? (
      <p role="status">Loading…</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(live.error)}
      </Note>
    );
  }
  const start = props.draft?.pages ?? live.data?.pages ?? { pages: [] };
  return <PagesForm siteId={props.siteId} draft={props.draft} start={start} />;
}

function PagesForm(props: {
  readonly siteId: string;
  readonly draft: PagesDraftView | null;
  readonly start: SitePages;
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  const [pages, setPages] = useState<readonly PageRow[]>(() => props.start.pages.map(pageRowOf));
  // The edit bar's Edit page (T-087a) names the page to open: `?page=<id>`.
  const [search] = useSearchParams();
  const [editing, setEditing] = useState<string | undefined>(() => {
    const asked = search.get("page");
    return props.start.pages.some((p) => p.id === asked) ? (asked ?? undefined) : undefined;
  });
  const [adding, setAdding] = useState<BlockType>("text");
  const [saved, setSaved] = useState(false);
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

  function changePage(id: string, update: (page: PageRow) => PageRow) {
    setSaved(false);
    setPages((old) => old.map((p) => (p.id === id ? update(p) : p)));
  }

  function changeBlock(id: string, key: number, update: (block: BlockRow) => BlockRow) {
    changePage(id, (page) => ({
      ...page,
      blocks: page.blocks.map((b) => (b.key === key ? update(b) : b)),
    }));
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate(
      {
        pages: pages.map(pageOf),
        // The global blocks go back as they came (edited in T-088f2).
        ...(props.start.globals === undefined ? {} : { globals: props.start.globals }),
      },
      {
        onSuccess: () => {
          setSaved(true);
        },
      },
    );
  }

  const index = pages.findIndex((p) => p.id === editing);
  const page = pages[index];
  // What a link may point at: the pages as they are being edited.
  const choices: SitePage[] = pages.map((p) => ({
    id: p.id,
    title: p.title.trim() === "" ? "A new page" : p.title,
    address: p.address,
    blocks: [],
  }));
  const at = (...rest: (string | number)[]) => reasonsAt(save.error, ["pages", "pages", ...rest]);

  return (
    <form className={records.panel} aria-labelledby="pages-title" onSubmit={submit}>
      <h2 id="pages-title" className={records.sectionTitle}>
        Pages
      </h2>
      <p className={records.meta}>
        The site&apos;s own pages, such as About us or Visit. Each has an address on the site, such
        as /about. An image shows on the public page only while its record is public on this site.
      </p>
      {pages.length === 0 ? <p className={records.meta}>This site has no pages yet.</p> : null}
      <ul className={styles.menuList}>
        {pages.map((p, i) => {
          const name = p.title.trim() === "" ? "A new page" : p.title;
          const problems = reasonsAt(save.error, ["pages", "pages", i]);
          return (
            <li key={p.id} className={styles.pageRow} role="group" aria-label={`Page: ${name}`}>
              <span>
                <strong>{name}</strong> <span className={records.meta}>{p.address}</span>
                {saved || props.start.pages.some((x) => x.id === p.id) ? (
                  <>
                    {" "}
                    <TextLink href={`/sites/${siteId}/design/pages/${p.id}`}>
                      Edit as on the site
                    </TextLink>
                  </>
                ) : null}
              </span>
              <div className={settings.row}>
                <Button
                  variant="secondary"
                  isDisabled={editing === p.id}
                  onPress={() => {
                    setEditing(p.id);
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    setSaved(false);
                    setPages((old) => old.filter((x) => x.id !== p.id));
                    if (editing === p.id) setEditing(undefined);
                  }}
                >
                  Remove
                </Button>
              </div>
              {problems.length > 0 && editing !== p.id ? (
                <Note tone="amber">This page needs fixing: choose Edit.</Note>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button
        variant="secondary"
        isDisabled={pages.length >= MAX_PAGES}
        onPress={() => {
          const id = crypto.randomUUID();
          setSaved(false);
          setPages((old) => [...old, { id, title: "", address: "/", blocks: [] }]);
          setEditing(id);
        }}
      >
        Add a page
      </Button>
      <section className={styles.legal} aria-labelledby="legal-pages-title">
        <h3 id="legal-pages-title" className={records.sectionTitle}>
          Legal pages
        </h3>
        <p className={records.meta}>
          The privacy notice, terms of use and accessibility statement each have a fixed address.
          While one is published, every public page links to it from the footer. Write their wording
          yourself: Oculus doesn&apos;t supply any.
        </p>
        <ul className={styles.menuList}>
          {LEGAL_PAGES.map((legal) => {
            const there = pages.find((p) => p.address.trim() === legal.address);
            return (
              <li key={legal.kind} className={styles.pageRow}>
                <span>
                  <strong>{legal.title}</strong>{" "}
                  <span className={records.meta}>{legal.address}</span>
                </span>
                {there === undefined ? (
                  <Button
                    variant="secondary"
                    isDisabled={pages.length >= MAX_PAGES}
                    onPress={() => {
                      const id = crypto.randomUUID();
                      setSaved(false);
                      setPages((old) => [
                        ...old,
                        { id, title: legal.title, address: legal.address, blocks: [] },
                      ]);
                      setEditing(id);
                    }}
                  >
                    {`Add the ${legal.title.toLowerCase()}`}
                  </Button>
                ) : (
                  <span className={records.meta}>
                    {`The page "${there.title.trim() === "" ? "A new page" : there.title}"`}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      {page === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>
            {page.title.trim() === "" ? "A new page" : page.title}
          </legend>
          <TextInput
            label="Title"
            value={page.title}
            maxLength={MAX_PAGE_TITLE}
            isRequired
            errors={at(index, "title")}
            onChange={(title) => {
              changePage(page.id, (p) => ({ ...p, title }));
            }}
          />
          <TextInput
            label="Address"
            help="Starts with /, then lower-case letters, digits and hyphens, such as /about or /visit/hours."
            value={page.address}
            maxLength={MAX_PAGE_ADDRESS}
            isRequired
            errors={at(index, "address")}
            onChange={(address) => {
              changePage(page.id, (p) => ({ ...p, address }));
            }}
          />
          {page.blocks.length === 0 ? (
            <p className={records.meta}>This page has no blocks yet.</p>
          ) : null}
          <ol className={styles.menuList}>
            {page.blocks.map((block, b) => {
              const reasons = at(index, "blocks", b);
              return (
                <li
                  key={block.key}
                  className={styles.menuRow}
                  role="group"
                  aria-label={`Block ${String(b + 1)}: ${BLOCK_NAMES[block.type]}`}
                >
                  <BlockFields
                    block={block}
                    siteId={siteId}
                    pages={choices}
                    onChange={(changed) => {
                      changeBlock(page.id, block.key, () => changed);
                    }}
                  />
                  <div className={settings.row}>
                    <Button
                      variant="secondary"
                      isDisabled={b === 0}
                      onPress={() => {
                        changePage(page.id, (p) => ({ ...p, blocks: swap(p.blocks, b, -1) }));
                      }}
                    >
                      Move up
                    </Button>
                    <Button
                      variant="secondary"
                      isDisabled={b === page.blocks.length - 1}
                      onPress={() => {
                        changePage(page.id, (p) => ({ ...p, blocks: swap(p.blocks, b, 1) }));
                      }}
                    >
                      Move down
                    </Button>
                    <Button
                      variant="secondary"
                      onPress={() => {
                        changePage(page.id, (p) => ({
                          ...p,
                          blocks: p.blocks.filter((x) => x.key !== block.key),
                        }));
                      }}
                    >
                      Remove
                    </Button>
                  </div>
                  {reasons.length === 0 ? null : <Note tone="amber">{reasons.join(" ")}</Note>}
                </li>
              );
            })}
          </ol>
          <div className={settings.row}>
            <Choice
              label="A new block"
              value={adding}
              options={PAGE_CHOICES}
              onChange={(value) => {
                setAdding(PAGE_CHOICES.find((c) => c.id === value)?.id ?? "text");
              }}
            />
            <Button
              variant="secondary"
              isDisabled={page.blocks.length >= MAX_PAGE_BLOCKS}
              onPress={() => {
                changePage(page.id, (p) => ({ ...p, blocks: [...p.blocks, emptyBlock(adding)] }));
              }}
            >
              Add the block
            </Button>
          </div>
        </fieldset>
      )}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">Pages saved in the draft. Publish to show them.</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          Save pages
        </Button>
      </div>
    </form>
  );
}

/**
 * A record chosen by its ID, or found by words in the staff list (at most
 * 10 shown) and chosen with Use.
 */
function RecordChoice(props: {
  readonly label: string;
  readonly help: string;
  readonly siteId: string | undefined;
  readonly value: string;
  readonly onChange: (recordId: string) => void;
}) {
  const [words, setWords] = useState("");
  const find = useMutation({
    mutationFn: async (q: string) =>
      (
        await api<{ records: ListedRecord[] }>(
          `/api/records?${new URLSearchParams({ q, limit: "10" }).toString()}`,
          props.siteId === undefined ? {} : { site: props.siteId },
        )
      ).records,
  });
  return (
    <div className={styles.blockLinks}>
      <TextInput
        label={props.label}
        help={props.help}
        value={props.value}
        isRequired
        onChange={props.onChange}
      />
      <div className={settings.row}>
        <TextInput label="Find a record by words" value={words} onChange={setWords} />
        <Button
          variant="secondary"
          isDisabled={words.trim() === "" || find.isPending}
          onPress={() => {
            find.mutate(words.trim());
          }}
        >
          Find
        </Button>
      </div>
      {find.error === null ? null : <Note tone="amber">{problemText(find.error)}</Note>}
      {find.data === undefined ? null : find.data.length === 0 ? (
        <p className={records.meta} role="status">
          No records match.
        </p>
      ) : (
        <ul className={styles.menuList} aria-label="Records found">
          {find.data.map((r) => (
            <li key={r.recordId} className={settings.row}>
              <span>{r.title}</span>
              <Button
                variant="secondary"
                isDisabled={r.recordId === props.value}
                onPress={() => {
                  props.onChange(r.recordId);
                }}
              >
                {r.recordId === props.value ? "Chosen" : `Use ${r.title}`}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function BlockFields(props: {
  readonly block: BlockRow;
  readonly pages: readonly SitePage[];
  readonly onChange: (block: BlockRow) => void;
  /** The site, for finding records (the collection blocks). */
  readonly siteId?: string;
}) {
  const { block, onChange } = props;
  switch (block.type) {
    case "heading":
      return (
        <>
          <Choice
            label="Size"
            value={block.level}
            options={[
              { id: "2", label: "Section heading" },
              { id: "3", label: "Smaller heading" },
            ]}
            onChange={(value) => {
              onChange({ ...block, level: value === "3" ? "3" : "2" });
            }}
          />
          <TextInput
            label="Heading"
            value={block.text}
            maxLength={200}
            isRequired
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
        </>
      );
    case "text":
      return (
        <TextInput
          label="Text"
          help="Plain text. Leave a blank line between paragraphs."
          multiline
          value={block.text}
          isRequired
          onChange={(text) => {
            onChange({ ...block, text });
          }}
        />
      );
    case "image":
    case "media":
      return (
        <>
          <TextInput
            label={block.type === "media" ? "The site image's ID" : "The digital asset's record ID"}
            help={
              block.type === "media"
                ? "One of this site's own images, by its ID."
                : "Its first image shows while the asset is public on this site."
            }
            value={block.recordId}
            isRequired
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          <TextInput
            label="What the image shows, in words"
            value={block.description}
            maxLength={250}
            isRequired
            onChange={(description) => {
              onChange({ ...block, description });
            }}
          />
          <TextInput
            label="Caption (optional)"
            value={block.caption}
            maxLength={500}
            onChange={(caption) => {
              onChange({ ...block, caption });
            }}
          />
        </>
      );
    case "links":
      return (
        <div className={styles.blockLinks}>
          {block.links.map((row, i) => (
            <div
              key={row.key}
              className={settings.row}
              role="group"
              aria-label={`Link ${String(i + 1)}`}
            >
              <LinkFields
                row={row}
                pages={props.pages}
                maxLabel={MAX_MENU_LABEL}
                onChange={(changed) => {
                  onChange({
                    ...block,
                    links: block.links.map((r) => (r.key === row.key ? changed : r)),
                  });
                }}
              />
              <Button
                variant="secondary"
                isDisabled={block.links.length === 1}
                onPress={() => {
                  onChange({ ...block, links: block.links.filter((r) => r.key !== row.key) });
                }}
              >
                Remove link
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            isDisabled={block.links.length >= 20}
            onPress={() => {
              onChange({
                ...block,
                links: [...block.links, linkRowOf({ label: "", link: { type: "home" } })],
              });
            }}
          >
            Add a link
          </Button>
        </div>
      );
    case "search":
      return (
        <TextInput
          label="Search box label (optional)"
          help="Left empty: Search the collection."
          value={block.text}
          maxLength={MAX_SEARCH_LABEL}
          onChange={(text) => {
            onChange({ ...block, text });
          }}
        />
      );
    case "facets":
    case "recent":
      return (
        <>
          <TextInput
            label="Heading (optional)"
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          {block.type === "recent" ? (
            <TextInput
              label="How many records"
              help={`1 to ${String(MAX_RECENT_ITEMS)}: the site's most recently added or changed public records.`}
              value={block.count}
              isRequired
              onChange={(count) => {
                onChange({ ...block, count });
              }}
            />
          ) : (
            <p className={records.meta}>The site&apos;s browse facets, as links to searches.</p>
          )}
        </>
      );
    case "items":
    case "tree":
      return (
        <>
          <RecordChoice
            label={block.type === "items" ? "The collection's record ID" : "The fonds' record ID"}
            help={
              block.type === "items"
                ? "Its published parts show as a grid while it is public on this site."
                : "Its published finding-aid tree shows while it is public on this site."
            }
            siteId={props.siteId}
            value={block.recordId}
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          {block.type === "items" ? (
            <TextInput
              label="How many items"
              help={`1 to ${String(MAX_GRID_ITEMS)}.`}
              value={block.count}
              isRequired
              onChange={(count) => {
                onChange({ ...block, count });
              }}
            />
          ) : null}
        </>
      );
    case "featured":
      return (
        <>
          <RecordChoice
            label="The featured record's ID"
            help="Shown with its image and title while it is public on this site."
            siteId={props.siteId}
            value={block.recordId}
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          <TextInput
            label="What the image shows, in words"
            value={block.description}
            maxLength={250}
            isRequired
            onChange={(description) => {
              onChange({ ...block, description });
            }}
          />
          <TextInput
            label="Caption (optional)"
            value={block.caption}
            maxLength={500}
            onChange={(caption) => {
              onChange({ ...block, caption });
            }}
          />
        </>
      );
    case "decades":
    case "departures":
      return (
        <>
          <TextInput
            label="Heading (optional)"
            help={
              block.type === "decades"
                ? "Left empty: Browse by decade."
                : "Left empty: Latest arrivals."
            }
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          {block.type === "departures" ? (
            <TextInput
              label="How many records"
              help={`1 to ${String(MAX_RECENT_ITEMS)}: the newest public records, as a departure board.`}
              value={block.count}
              isRequired
              onChange={(count) => {
                onChange({ ...block, count });
              }}
            />
          ) : (
            <p className={records.meta}>
              Every decade the site&apos;s public records cover, as links to searches.
            </p>
          )}
        </>
      );
    case "filmstrip":
    case "map": {
      const isMap = block.type === "map";
      const item = isMap ? "Place" : "Frame";
      const max = isMap ? MAX_MAP_PLACES : MAX_FILMSTRIP_ITEMS;
      return (
        <>
          <TextInput
            label="Heading (optional)"
            value={block.text}
            maxLength={200}
            onChange={(text) => {
              onChange({ ...block, text });
            }}
          />
          <p className={records.meta}>
            {isMap
              ? "Each place shows as a pin where it has a position, and in a list, while it is public on this site. Its position becomes public only here. The map's tiles come from the provider in System settings, which sees each visitor's address: say so in the site's privacy notice."
              : "Each record shows by its first image while it is public on this site."}
          </p>
          {block.frames.map((recordId, i) => (
            <div
              key={i}
              className={settings.row}
              role="group"
              aria-label={`${item} ${String(i + 1)}`}
            >
              <RecordChoice
                label={`${item} ${String(i + 1)}: record ID`}
                help={
                  isMap
                    ? "A place record, with its latitude and longitude for a pin."
                    : "A digital asset with an image, or any public record with one."
                }
                siteId={props.siteId}
                value={recordId}
                onChange={(id) => {
                  onChange({ ...block, frames: block.frames.map((x, n) => (n === i ? id : x)) });
                }}
              />
              <Button
                variant="secondary"
                isDisabled={block.frames.length === 1}
                onPress={() => {
                  onChange({ ...block, frames: block.frames.filter((_, n) => n !== i) });
                }}
              >
                {`Remove ${item.toLowerCase()} ${String(i + 1)}`}
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            isDisabled={block.frames.length >= max}
            onPress={() => {
              onChange({ ...block, frames: [...block.frames, ""] });
            }}
          >
            {isMap ? "Add a place" : "Add a frame"}
          </Button>
        </>
      );
    }
    case "postcard":
      return (
        <>
          <RecordChoice
            label="The postcard's record ID"
            help="Shown with its image, its title and your message while it is public on this site."
            siteId={props.siteId}
            value={block.recordId}
            onChange={(recordId) => {
              onChange({ ...block, recordId });
            }}
          />
          <TextInput
            label="What the image shows, in words"
            value={block.description}
            maxLength={250}
            isRequired
            onChange={(description) => {
              onChange({ ...block, description });
            }}
          />
          <TextInput
            label="Message (optional)"
            multiline
            value={block.caption}
            maxLength={MAX_POSTCARD_MESSAGE}
            onChange={(caption) => {
              onChange({ ...block, caption });
            }}
          />
        </>
      );
    case "global":
      // Placed and edited from the Pages tab in T-088f2; kept as it is here.
      return (
        <p className={records.meta}>
          A global block, shared with other pages. It stays here as it is when you save.
        </p>
      );
  }
}
