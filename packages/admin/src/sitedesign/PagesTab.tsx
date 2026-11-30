/**
 * Design › Pages (T-084d2, D-161): the site's own pages, such as "About
 * us" or "Visit", each a title, an address on the site (`/about`) and a
 * list of blocks: headings, text, a record's image with its required text
 * description, and lists of links. All the pages are saved together as a
 * draft (`PUT /api/sites/:id/design/pages`, D-149) over the live ones
 * (`GET /api/sites/:id/pages`) and published with the rest of the design.
 *
 * A form block (T-088h3b, D-173) puts one of the three forms on a page (a
 * contact form, a research request or a donation offer, each with its
 * fixed fields), with an optional introduction; a page holds at most one.
 * What visitors send arrives in Public submissions.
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
  FORM_KINDS,
  MAX_FORM_INTRO,
  MAX_MENU_LABEL,
  MAX_PAGE_ADDRESS,
  MAX_PAGE_BLOCKS,
  MAX_PAGE_TITLE,
  MAX_PAGES,
  type FormKind,
  type PageBlock,
  type PagesDraftView,
  type SiteDesignDraft,
  type SitePage,
  type SitePages,
  type SitePagesView,
} from "./types";

export type BlockType = PageBlock["type"];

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
  /** A form block's kind (T-088h3b). */
  readonly kind: FormKind;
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
  { id: "links", label: "List of links" },
  { id: "form", label: "A form" },
];

/** The forms, as the Pages tab names them. */
export const FORM_NAMES: Readonly<Record<FormKind, string>> = {
  contact: "Contact form",
  research_request: "Research request",
  donation_offer: "Donation offer",
};

const FORM_HELP: Readonly<Record<FormKind, string>> = {
  contact: "Asks for a name, an email address, an optional phone number and a message.",
  research_request:
    "Asks for a name, an email address, what they are researching, what they would like to see, and records they already know of.",
  donation_offer:
    "Asks for a name, an email address, what they would like to offer, and how they came to have it.",
};

export const BLOCK_NAMES: Readonly<Record<BlockType, string>> = {
  heading: "Heading",
  text: "Text",
  image: "Image",
  links: "Links",
  form: "Form",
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
    kind: "contact",
  };
}

export function blockRowOf(block: PageBlock): BlockRow {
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
    case "form":
      return { ...row, kind: block.kind, text: block.intro ?? "" };
  }
}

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
    case "form":
      return {
        type: "form",
        kind: row.kind,
        ...(row.text.trim() === "" ? {} : { intro: row.text }),
      };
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
    blocks: row.blocks.map(blockOf),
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
  const [editing, setEditing] = useState<string>();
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
      { pages: pages.map(pageOf) },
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
              options={BLOCK_CHOICES}
              onChange={(value) => {
                setAdding(BLOCK_CHOICES.find((c) => c.id === value)?.id ?? "text");
              }}
            />
            <Button
              variant="secondary"
              isDisabled={
                page.blocks.length >= MAX_PAGE_BLOCKS ||
                // One form a page.
                (adding === "form" && page.blocks.some((b) => b.type === "form"))
              }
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

export function BlockFields(props: {
  readonly block: BlockRow;
  readonly pages: readonly SitePage[];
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
    case "form":
      return (
        <>
          <Choice
            label="Which form"
            value={block.kind}
            options={FORM_KINDS.map((id) => ({ id, label: FORM_NAMES[id] }))}
            onChange={(value) => {
              const kind = FORM_KINDS.find((k) => k === value) ?? "contact";
              onChange({ ...block, kind });
            }}
          />
          <p className={records.meta}>
            {FORM_HELP[block.kind]} What visitors send arrives in Public submissions.
          </p>
          <TextInput
            label="Introduction (optional)"
            help="Plain text shown above the form."
            multiline
            value={block.text}
            maxLength={MAX_FORM_INTRO}
            onChange={(text) => {
              onChange({ ...block, text });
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
  }
}
