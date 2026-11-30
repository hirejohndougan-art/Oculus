/**
 * Design › Pages (T-084d2, D-161): the site's own pages, such as "About
 * us" or "Visit", each a title, an address on the site (`/about`) and a
 * list of blocks: headings, text, a record's image with its required text
 * description, and lists of links. All the pages are saved together as a
 * draft (`PUT /api/sites/:id/design/pages`, D-149) over the live ones
 * (`GET /api/sites/:id/pages`) and published with the rest of the design.
 *
 * **Global blocks** (T-088f2, D-172): named lists of blocks kept with the
 * pages, edited once here and placed on any page as a "Global block"; one
 * still placed can't be removed (the pages that place it are named).
 *
 * The server checks the pages whole (core's `validateSitePages`): addresses
 * the public site already uses are refused, and so is any markup; its
 * reasons are shown by the page and block they are about. Every value is
 * plain text, here and on the public pages.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { LinkFields, linkItemOf, linkRowOf, newKey, reasonsAt, type LinkRow } from "./links";
import {
  MAX_MENU_LABEL,
  MAX_PAGE_ADDRESS,
  MAX_PAGE_BLOCKS,
  MAX_PAGE_TITLE,
  MAX_PAGES,
  MAX_POPUP_TITLE,
  MAX_GLOBAL_BLOCK_BLOCKS,
  MAX_GLOBAL_BLOCK_NAME,
  MAX_GLOBAL_BLOCKS,
  type GlobalBlock,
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
  /** A placed global block's ID (T-088f1), kept as it is. */
  readonly globalId: string;
}

interface PageRow {
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly blocks: readonly BlockRow[];
  /** The global block shown as the page's popup, or "" for none (T-088g). */
  readonly popupGlobalId: string;
  readonly popupTitle: string;
}

export const BLOCK_CHOICES: readonly { id: BlockType; label: string }[] = [
  { id: "heading", label: "Heading" },
  { id: "text", label: "Text" },
  { id: "image", label: "A record's image" },
  { id: "links", label: "List of links" },
];

export const BLOCK_NAMES: Readonly<Record<BlockType, string>> = {
  heading: "Heading",
  text: "Text",
  image: "Image",
  links: "Links",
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
    globalId: "",
  };
}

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
    case "links":
      return { ...row, links: block.items.map(linkRowOf) };
    case "global":
      return { ...row, globalId: block.globalId };
  }
}

/** A page's block as sent: a block, or a global block placed (T-088f). */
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
    case "links":
      return { type: "links", items: row.links.map(linkItemOf) };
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
    popupGlobalId: page.popup?.globalId ?? "",
    popupTitle: page.popup?.title ?? "",
  };
}

function pageOf(row: PageRow): SitePage {
  return {
    id: row.id,
    title: row.title,
    address: row.address.trim(),
    blocks: row.blocks.map(pageBlockOf),
    ...(row.popupGlobalId === ""
      ? {}
      : { popup: { globalId: row.popupGlobalId, title: row.popupTitle } }),
  };
}

interface GlobalRow {
  readonly id: string;
  readonly name: string;
  readonly blocks: readonly BlockRow[];
}

/** A global block as a page's Choice offers it. */
export interface GlobalChoice {
  readonly id: string;
  readonly name: string;
}

function globalRowOf(global: GlobalBlock): GlobalRow {
  return { id: global.id, name: global.name, blocks: global.blocks.map(blockRowOf) };
}

function globalOf(row: GlobalRow): GlobalBlock {
  return { id: row.id, name: row.name, blocks: row.blocks.map(blockOf) };
}

/** What a page's "A new block" offers: the blocks, and a global block when the site has one. */
const PAGE_CHOICES: readonly { id: BlockType; label: string }[] = [
  ...BLOCK_CHOICES,
  { id: "global", label: "A global block" },
];

/**
 * A list of blocks being edited (a page's or a global block's): each with
 * its fields, moved, removed, and new ones added from `choices`.
 */
function BlockList(props: {
  readonly blocks: readonly BlockRow[];
  readonly choices: readonly { id: BlockType; label: string }[];
  readonly max: number;
  readonly pages: readonly SitePage[];
  readonly globals: readonly GlobalChoice[];
  /** The server's reasons for block `b`. */
  readonly reasons: (b: number) => readonly string[];
  readonly onChange: (blocks: readonly BlockRow[]) => void;
  readonly empty: string;
}) {
  const { blocks, onChange } = props;
  const [adding, setAdding] = useState<BlockType>("text");
  return (
    <>
      {blocks.length === 0 ? <p className={records.meta}>{props.empty}</p> : null}
      <ol className={styles.menuList}>
        {blocks.map((block, b) => {
          const reasons = props.reasons(b);
          return (
            <li
              key={block.key}
              className={styles.menuRow}
              role="group"
              aria-label={`Block ${String(b + 1)}: ${BLOCK_NAMES[block.type]}`}
            >
              <BlockFields
                block={block}
                pages={props.pages}
                globals={props.globals}
                onChange={(changed) => {
                  onChange(blocks.map((x) => (x.key === block.key ? changed : x)));
                }}
              />
              <div className={settings.row}>
                <Button
                  variant="secondary"
                  isDisabled={b === 0}
                  onPress={() => {
                    onChange(swap(blocks, b, -1));
                  }}
                >
                  Move up
                </Button>
                <Button
                  variant="secondary"
                  isDisabled={b === blocks.length - 1}
                  onPress={() => {
                    onChange(swap(blocks, b, 1));
                  }}
                >
                  Move down
                </Button>
                <Button
                  variant="secondary"
                  onPress={() => {
                    onChange(blocks.filter((x) => x.key !== block.key));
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
          options={props.choices}
          onChange={(value) => {
            setAdding(props.choices.find((c) => c.id === value)?.id ?? "text");
          }}
        />
        <Button
          variant="secondary"
          isDisabled={blocks.length >= props.max}
          onPress={() => {
            const block = emptyBlock(adding);
            onChange([
              ...blocks,
              adding === "global" ? { ...block, globalId: props.globals[0]?.id ?? "" } : block,
            ]);
          }}
        >
          Add the block
        </Button>
      </div>
    </>
  );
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
  const [globals, setGlobals] = useState<readonly GlobalRow[]>(() =>
    (props.start.globals ?? []).map(globalRowOf),
  );
  /** The page or global block being edited (their IDs never collide). */
  const [editing, setEditing] = useState<string>();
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

  function changeGlobal(id: string, update: (global: GlobalRow) => GlobalRow) {
    setSaved(false);
    setGlobals((old) => old.map((g) => (g.id === id ? update(g) : g)));
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate(
      {
        pages: pages.map(pageOf),
        ...(globals.length === 0 ? {} : { globals: globals.map(globalOf) }),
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
  const g = globals.findIndex((x) => x.id === editing);
  const global = globals[g];
  // What a link may point at: the pages as they are being edited.
  const choices: SitePage[] = pages.map((p) => ({
    id: p.id,
    title: p.title.trim() === "" ? "A new page" : p.title,
    address: p.address,
    blocks: [],
  }));
  const globalChoices: GlobalChoice[] = globals.map((x) => ({
    id: x.id,
    name: x.name.trim() === "" ? "A new global block" : x.name,
  }));
  /** The pages (by title) that place global block `id`, or show it as their popup. */
  const placedOn = (id: string): string[] =>
    pages
      .filter(
        (p) =>
          p.popupGlobalId === id || p.blocks.some((b) => b.type === "global" && b.globalId === id),
      )
      .map((p) => (p.title.trim() === "" ? "A new page" : p.title));
  const at = (...rest: (string | number)[]) => reasonsAt(save.error, ["pages", "pages", ...rest]);
  const atGlobal = (...rest: (string | number)[]) =>
    reasonsAt(save.error, ["pages", "globals", ...rest]);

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
          setPages((old) => [
            ...old,
            { id, title: "", address: "/", blocks: [], popupGlobalId: "", popupTitle: "" },
          ]);
          setEditing(id);
        }}
      >
        Add a page
      </Button>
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
          <BlockList
            key={page.id}
            blocks={page.blocks}
            choices={globals.length === 0 ? BLOCK_CHOICES : PAGE_CHOICES}
            max={MAX_PAGE_BLOCKS}
            pages={choices}
            globals={globalChoices}
            reasons={(b) => at(index, "blocks", b)}
            empty="This page has no blocks yet."
            onChange={(blocks) => {
              changePage(page.id, (p) => ({ ...p, blocks }));
            }}
          />
          {globals.length === 0 && page.popupGlobalId === "" ? null : (
            <PopupFields
              row={page}
              globals={globalChoices}
              errors={(key) => at(index, "popup", key)}
              onChange={(change) => {
                changePage(page.id, (p) => ({ ...p, ...change }));
              }}
            />
          )}
        </fieldset>
      )}

      <h3 id="globals-title" className={records.sectionTitle}>
        Global blocks
      </h3>
      <p className={records.meta}>
        A global block is edited once and shown on every page you place it on, such as your opening
        hours. Change it here and every page that shows it changes too.
      </p>
      {globals.length === 0 ? (
        <p className={records.meta}>This site has no global blocks yet.</p>
      ) : null}
      <ul className={styles.menuList} aria-labelledby="globals-title">
        {globals.map((x, i) => {
          const name = x.name.trim() === "" ? "A new global block" : x.name;
          const where = placedOn(x.id);
          const problems = reasonsAt(save.error, ["pages", "globals", i]);
          return (
            <li
              key={x.id}
              className={styles.pageRow}
              role="group"
              aria-label={`Global block: ${name}`}
            >
              <span>
                <strong>{name}</strong>{" "}
                <span className={records.meta}>
                  {where.length === 0 ? "Not on any page" : `On ${where.join(", ")}`}
                </span>
              </span>
              <div className={settings.row}>
                <Button
                  variant="secondary"
                  isDisabled={editing === x.id}
                  onPress={() => {
                    setEditing(x.id);
                  }}
                >
                  {`Edit ${name}`}
                </Button>
                <Button
                  variant="secondary"
                  isDisabled={where.length > 0}
                  onPress={() => {
                    setSaved(false);
                    setGlobals((old) => old.filter((y) => y.id !== x.id));
                    if (editing === x.id) setEditing(undefined);
                  }}
                >
                  {`Remove ${name}`}
                </Button>
              </div>
              {where.length > 0 ? (
                <p className={records.meta}>
                  To remove it, take it off {where.length === 1 ? "that page" : "those pages"}{" "}
                  first.
                </p>
              ) : null}
              {problems.length > 0 && editing !== x.id ? (
                <Note tone="amber">This global block needs fixing: choose Edit.</Note>
              ) : null}
            </li>
          );
        })}
      </ul>
      <Button
        variant="secondary"
        isDisabled={globals.length >= MAX_GLOBAL_BLOCKS}
        onPress={() => {
          const id = crypto.randomUUID();
          setSaved(false);
          setGlobals((old) => [...old, { id, name: "", blocks: [emptyBlock("text")] }]);
          setEditing(id);
        }}
      >
        Add a global block
      </Button>
      {global === undefined ? null : (
        <fieldset className={styles.menu}>
          <legend className={records.sectionTitle}>
            {global.name.trim() === "" ? "A new global block" : global.name}
          </legend>
          <TextInput
            label="Name"
            help="For you and other staff: it isn't shown on the public site."
            value={global.name}
            maxLength={MAX_GLOBAL_BLOCK_NAME}
            isRequired
            errors={atGlobal(g, "name")}
            onChange={(name) => {
              changeGlobal(global.id, (x) => ({ ...x, name }));
            }}
          />
          <BlockList
            key={global.id}
            blocks={global.blocks}
            choices={BLOCK_CHOICES}
            max={MAX_GLOBAL_BLOCK_BLOCKS}
            pages={choices}
            globals={globalChoices}
            reasons={(b) => atGlobal(g, "blocks", b)}
            empty="A global block holds at least one block."
            onChange={(blocks) => {
              changeGlobal(global.id, (x) => ({ ...x, blocks }));
            }}
          />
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
 * A page's popup (T-088g, D-177): one of the site's global blocks shown
 * over the page in a box visitors close, with its title.
 */
function PopupFields(props: {
  readonly row: PageRow;
  readonly globals: readonly GlobalChoice[];
  readonly errors: (key: string) => readonly string[];
  readonly onChange: (change: Pick<PageRow, "popupGlobalId" | "popupTitle">) => void;
}) {
  const { row } = props;
  const known = row.popupGlobalId === "" || props.globals.some((x) => x.id === row.popupGlobalId);
  const options = [
    { id: "", label: "No popup" },
    ...props.globals.map((x) => ({ id: x.id, label: x.name })),
    ...(known ? [] : [{ id: row.popupGlobalId, label: "A global block that is gone" }]),
  ];
  return (
    <fieldset className={styles.menu}>
      <legend className={records.sectionTitle}>Popup</legend>
      <p className={records.meta}>
        Show one of your global blocks in a box at the foot of this page, which visitors can close.
        Keep it short: it appears every time the page is opened.
      </p>
      <Choice
        label="Popup"
        value={row.popupGlobalId}
        options={options}
        onChange={(popupGlobalId) => {
          props.onChange({ popupGlobalId, popupTitle: row.popupTitle });
        }}
      />
      {props.errors("globalId").length === 0 ? null : (
        <Note tone="amber">{props.errors("globalId").join(" ")}</Note>
      )}
      {row.popupGlobalId === "" ? null : (
        <TextInput
          label="Popup title"
          help="Shown at the top of the box, such as Closed for the holidays."
          value={row.popupTitle}
          maxLength={MAX_POPUP_TITLE}
          isRequired
          errors={props.errors("title")}
          onChange={(popupTitle) => {
            props.onChange({ popupGlobalId: row.popupGlobalId, popupTitle });
          }}
        />
      )}
    </fieldset>
  );
}

export function BlockFields(props: {
  readonly block: BlockRow;
  readonly pages: readonly SitePage[];
  /** The site's global blocks, for a page's "Global block" (T-088f2). */
  readonly globals?: readonly GlobalChoice[];
  readonly onChange: (block: BlockRow) => void;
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
      return (
        <>
          <TextInput
            label="The digital asset's record ID"
            help="Its first image shows while the asset is public on this site."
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
    case "global": {
      const globals = props.globals ?? [];
      // One the list doesn't have (removed meanwhile) is still offered, by
      // its ID, so the server's reason can be seen and the choice changed.
      const options = globals.some((x) => x.id === block.globalId)
        ? globals
        : [...globals, { id: block.globalId, name: "A global block that is gone" }];
      return (
        <>
          <Choice
            label="Global block"
            value={block.globalId}
            options={options.map((x) => ({ id: x.id, label: x.name }))}
            onChange={(globalId) => {
              onChange({ ...block, globalId });
            }}
          />
          <p className={records.meta}>Shared with other pages: edit it under Global blocks.</p>
        </>
      );
    }
  }
}
