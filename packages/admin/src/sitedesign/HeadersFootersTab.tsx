/**
 * Design › Headers and Footers (T-084f1, D-161): the site's one header and
 * one footer, each up to 10 blocks of headings, text and links, shown on
 * every public page (the header under the site's name and logo, the footer
 * with its menu). Saved together as a draft
 * (`PUT /api/sites/:id/design/header-footer`, D-149) over the live ones
 * (`GET /api/sites/:id/header-footer`) and published with the rest of the
 * design. The server checks them whole; its reasons are shown by the block
 * they are about. Every value is plain text.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import styles from "./SiteDesign.module.css";
import { reasonsAt } from "./links";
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
} from "./PagesTab";
import {
  MAX_HEADER_FOOTER_BLOCKS,
  type HeaderFooterDraftView,
  type SiteDesignDraft,
  type SiteHeaderFooter,
  type SiteHeaderFooterView,
  type SitePage,
} from "./types";

const PARTS = ["header", "footer"] as const;
type Part = (typeof PARTS)[number];

const PART_TITLES: Readonly<Record<Part, string>> = { header: "Header", footer: "Footer" };
const PART_HELP: Readonly<Record<Part, string>> = {
  header: "Shown on every public page, under the site's name and logo.",
  footer: "Shown at the foot of every public page, with the footer menu.",
};

/** Headers and footers hold no images: the logo is the header's picture. */
/** No forms either: a form belongs on a page of its own (T-088h1). */
const CHOICES = BLOCK_CHOICES.filter((c) => c.id !== "image" && c.id !== "form");

export function siteHeaderFooterKey(siteId: string) {
  return ["site", siteId, "header-footer"] as const;
}

function designDraftKey(siteId: string) {
  return ["site", siteId, "design"] as const;
}

export function HeadersFootersTab(props: {
  readonly siteId: string;
  readonly draft: HeaderFooterDraftView | null;
  /** The pages a link may go to: the pages' draft, else the live pages. */
  readonly pages: readonly SitePage[];
}) {
  const live = useQuery({
    queryKey: siteHeaderFooterKey(props.siteId),
    queryFn: () =>
      api<SiteHeaderFooterView>(`/api/sites/${encodeURIComponent(props.siteId)}/header-footer`),
  });
  if (props.draft === null && live.data === undefined) {
    return live.error === null ? (
      <p role="status">Loading…</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(live.error)}
      </Note>
    );
  }
  const start = props.draft?.headerFooter ??
    live.data?.headerFooter ?? { header: { blocks: [] }, footer: { blocks: [] } };
  return <Form siteId={props.siteId} draft={props.draft} start={start} pages={props.pages} />;
}

function Form(props: {
  readonly siteId: string;
  readonly draft: HeaderFooterDraftView | null;
  readonly start: SiteHeaderFooter;
  readonly pages: readonly SitePage[];
}) {
  const { siteId, draft } = props;
  const queries = useQueryClient();
  const [rows, setRows] = useState<Record<Part, readonly BlockRow[]>>(() => ({
    header: props.start.header.blocks.map(blockRowOf),
    footer: props.start.footer.blocks.map(blockRowOf),
  }));
  const [adding, setAdding] = useState<Record<Part, BlockType>>({
    header: "text",
    footer: "text",
  });
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: async (body: SiteHeaderFooter) => {
      const reply = await api<{ headerFooter: HeaderFooterDraftView }>(
        `/api/sites/${encodeURIComponent(siteId)}/design/header-footer`,
        {
          method: "PUT",
          body,
          ...(draft === null ? { ifNoneMatch: true } : { ifMatch: draft.version }),
        },
      );
      queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
        draft: { theme: null, ...old?.draft, headerFooter: reply.headerFooter },
      }));
      return reply.headerFooter;
    },
  });

  function change(part: Part, update: (list: readonly BlockRow[]) => readonly BlockRow[]) {
    setSaved(false);
    setRows((old) => ({ ...old, [part]: update(old[part]) }));
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate(
      {
        header: { blocks: rows.header.map(blockOf) },
        footer: { blocks: rows.footer.map(blockOf) },
      },
      {
        onSuccess: () => {
          setSaved(true);
        },
      },
    );
  }

  return (
    <form className={records.panel} aria-labelledby="hf-title" onSubmit={submit}>
      <h2 id="hf-title" className={records.sectionTitle}>
        Headers and Footers
      </h2>
      <p className={records.meta}>
        This site has one header and one footer, shown on every public page. A record shows in a
        link only while it is public on this site.
      </p>
      {PARTS.map((part) => (
        <fieldset key={part} className={styles.menu}>
          <legend className={records.sectionTitle}>{PART_TITLES[part]}</legend>
          <p className={records.meta}>{PART_HELP[part]}</p>
          {rows[part].length === 0 ? <p className={records.meta}>No blocks yet.</p> : null}
          <ol className={styles.menuList}>
            {rows[part].map((block, b) => {
              const reasons = reasonsAt(save.error, ["headerFooter", part, "blocks", b]);
              return (
                <li
                  key={block.key}
                  className={styles.menuRow}
                  role="group"
                  aria-label={`${PART_TITLES[part]} block ${String(b + 1)}: ${BLOCK_NAMES[block.type]}`}
                >
                  <BlockFields
                    block={block}
                    pages={props.pages}
                    onChange={(changed) => {
                      change(part, (list) => list.map((x) => (x.key === block.key ? changed : x)));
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
                      Move up
                    </Button>
                    <Button
                      variant="secondary"
                      isDisabled={b === rows[part].length - 1}
                      onPress={() => {
                        change(part, (list) => swap(list, b, 1));
                      }}
                    >
                      Move down
                    </Button>
                    <Button
                      variant="secondary"
                      onPress={() => {
                        change(part, (list) => list.filter((x) => x.key !== block.key));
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
              label={`A new ${part} block`}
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
              {part === "header" ? "Add to the header" : "Add to the footer"}
            </Button>
          </div>
        </fieldset>
      ))}
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">Header and footer saved in the draft. Publish to show them.</Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending}>
          Save header and footer
        </Button>
      </div>
    </form>
  );
}
