/**
 * The pages, header and footer the editor works on (T-199c): read from the
 * server, and saved into the site's design draft one at a time, with the
 * rest of the document as it is. What the draft was when it was read goes
 * with each save; when someone else has changed it since, their change to
 * anything else is kept and only a change to this same page is asked about.
 */
import { convertLayout, type BlueprintPage } from "@oculus/core/blueprint";
import { layoutFromBlocks, type PageLayout } from "@oculus/core/builder";
import { ApiError, api } from "../../../api";
import type {
  HeaderFooterDraftView,
  PagesDraftView,
  SiteDesignDraft,
  SiteHeaderFooter,
  SiteHeaderFooterView,
  SitePage,
  SitePages,
  SitePagesView,
} from "../../../sitedesign/types";
import { freshId } from "../../model";

/** A page by its ID, or the site's header or footer. */
export type Target = string;
export const isPart = (id: Target): id is "header" | "footer" => id === "header" || id === "footer";

/** What the editor holds of a page: its title and its elements. */
export interface Copy {
  readonly title: string;
  readonly page: BlueprintPage;
}

interface Stored {
  readonly blueprint?: BlueprintPage;
  readonly layout?: PageLayout;
  readonly blocks: readonly unknown[];
}

/** A page as the new editor shows it; one it hasn't saved yet is turned from the old format, unsaved. */
export function asBlueprint(stored: Stored, id: Target = ""): BlueprintPage {
  if (stored.blueprint !== undefined) return stored.blueprint;
  const layout =
    stored.layout ??
    layoutFromBlocks(stored.blocks as Parameters<typeof layoutFromBlocks>[0], freshId);
  return convertLayout(layout, PLAIN_LOOK, isPart(id) ? id : "page");
}

/** The spacing, corners and lines an old page is turned with here; the switch-over uses the theme's. */
export const PLAIN_LOOK = { spacing: 1, corner: 4, borderWidth: 1 };

interface Doc<T> {
  readonly value: T;
  /** The draft's version, or null when there is none. */
  readonly version: number | null;
  readonly changedAt?: string;
}

/** The page changed since it was read. */
export class ChangedElsewhere extends Error {
  readonly changedAt: string | undefined;
  constructor(changedAt: string | undefined) {
    super("version_conflict");
    this.changedAt = changedAt;
  }
}

/** A short name for what a page holds, to tell whether it changed. */
function tagOf(value: unknown): string {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return `${text.length.toString(36)}-${hash.toString(36)}`;
}

export class EditedSite {
  readonly siteId: string;
  private livePages: SitePagesView;
  private liveParts: SiteHeaderFooterView;
  private pagesDoc: Doc<SitePages>;
  private partsDoc: Doc<SiteHeaderFooter>;

  private constructor(siteId: string, read: Read) {
    this.siteId = siteId;
    this.livePages = read.livePages;
    this.liveParts = read.liveParts;
    this.pagesDoc = pagesDoc(read);
    this.partsDoc = partsDoc(read);
  }

  static async open(siteId: string): Promise<EditedSite> {
    return new EditedSite(siteId, await readSite(siteId));
  }

  get pages(): readonly SitePage[] {
    return this.pagesDoc.value.pages;
  }

  get globals(): readonly unknown[] {
    return this.pagesDoc.value.globals ?? [];
  }

  has(id: Target): boolean {
    return isPart(id) || this.pages.some((p) => p.id === id);
  }

  private stored(id: Target, live = false): Stored | undefined {
    if (isPart(id)) return live ? this.liveParts.headerFooter[id] : this.partsDoc.value[id];
    return (live ? this.livePages.pages : this.pagesDoc.value).pages.find((p) => p.id === id);
  }

  private tag(id: Target, live = false): string {
    const s = this.stored(id, live);
    const title = s !== undefined && "title" in s ? s.title : "";
    return s === undefined ? "" : tagOf([title, s.blueprint ?? s.layout ?? s.blocks]);
  }

  /** What the editor opens: the draft's page, else the live one. */
  copy(id: Target, live = false): Copy | undefined {
    const stored = this.stored(id, live);
    if (stored === undefined) return undefined;
    return { title: titleOf(stored, id), page: asBlueprint(stored, id) };
  }

  isLive(id: Target): boolean {
    return this.stored(id, true) !== undefined;
  }

  /** Whether the draft holds changes to it that visitors don't see yet. */
  hasDraft(id: Target): boolean {
    return this.tag(id) !== this.tag(id, true);
  }

  versions(id: Target): { live: string; draft: string } {
    return { live: this.tag(id, true), draft: this.hasDraft(id) ? this.tag(id) : "" };
  }

  changedAt(id: Target): string | undefined {
    return (isPart(id) ? this.partsDoc : this.pagesDoc).changedAt;
  }

  /** The other pages (or the header or footer) whose saved changes publishing this one would also publish. */
  alsoPublished(id: Target): readonly string[] {
    if (isPart(id)) {
      const other = id === "header" ? "footer" : "header";
      return this.hasDraft(other) ? [other] : [];
    }
    const now = this.pages.filter((p) => p.id !== id && this.hasDraft(p.id)).map((p) => p.title);
    const gone = this.livePages.pages.pages
      .filter((p) => !this.pages.some((n) => n.id === p.id))
      .map((p) => p.title);
    return [...now, ...gone];
  }

  private async reload(): Promise<void> {
    const read = await readSite(this.siteId);
    this.livePages = read.livePages;
    this.liveParts = read.liveParts;
    this.pagesDoc = pagesDoc(read);
    this.partsDoc = partsDoc(read);
  }

  /** Reads again and says whether this page is as it was. */
  private async sameAfterReload(id: Target): Promise<boolean> {
    const before = this.tag(id);
    await this.reload();
    return this.tag(id) === before;
  }

  /** Saves a page into the design draft. With `force`, over someone else's newer copy. */
  async save(id: Target, next: Copy, force = false): Promise<void> {
    const doc = isPart(id) ? this.partsDoc : this.pagesDoc;
    // A first draft is made from the live site: make sure that is still what was read.
    if (doc.version === null || force) {
      if (!(await this.sameAfterReload(id)) && !force) throw this.changed(id);
    }
    try {
      await this.put(id, next);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 412) throw error;
      if (!(await this.sameAfterReload(id)) && !force) throw this.changed(id);
      await this.put(id, next);
    }
  }

  private changed(id: Target): ChangedElsewhere {
    return new ChangedElsewhere(this.changedAt(id));
  }

  private async put(id: Target, next: Copy): Promise<void> {
    const site = `/api/sites/${encodeURIComponent(this.siteId)}/design`;
    if (isPart(id)) {
      const { value, version } = this.partsDoc;
      const reply = await api<{ headerFooter: HeaderFooterDraftView }>(`${site}/header-footer`, {
        method: "PUT",
        body: { ...value, [id]: { blocks: [], blueprint: next.page } },
        ...(version === null ? { ifNoneMatch: true } : { ifMatch: version }),
      });
      const saved = reply.headerFooter;
      this.partsDoc = {
        value: saved.headerFooter,
        version: saved.version,
        changedAt: saved.changedAt,
      };
      return;
    }
    const { value, version } = this.pagesDoc;
    if (!value.pages.some((p) => p.id === id)) throw new ApiError(404, "unknown_page", {});
    const reply = await api<{ pages: PagesDraftView }>(`${site}/pages`, {
      method: "PUT",
      body: { ...value, pages: value.pages.map((p) => (p.id === id ? edited(p, next) : p)) },
      ...(version === null ? { ifNoneMatch: true } : { ifMatch: version }),
    });
    const saved = reply.pages;
    this.pagesDoc = { value: saved.pages, version: saved.version, changedAt: saved.changedAt };
  }

  /** Puts the live page back in the draft; nothing else in the draft changes. */
  async discard(id: Target): Promise<void> {
    await this.reload();
    const live = this.copy(id, true);
    if (live !== undefined && this.hasDraft(id)) await this.put(id, live);
  }

  /** Publishes the pages, or the header and footer, as they are in the draft. */
  async publish(
    id: Target,
    confirm: readonly { readonly code: string; readonly key: string }[],
  ): Promise<void> {
    await this.reload();
    const { version } = isPart(id) ? this.partsDoc : this.pagesDoc;
    const part = isPart(id) ? "header_footer" : "pages";
    if (version !== null && this.hasDraft(id)) {
      await api(`/api/sites/${encodeURIComponent(this.siteId)}/design/publish`, {
        body: {
          only: [part],
          ...(confirm.length === 0 ? {} : { confirm }),
        },
        // Exactly the draft just read: if it changes in between, nothing is published.
        ifMatchDraft: `d-${part}.${String(version)}`,
      });
    }
    await this.reload();
  }
}

const titleOf = (stored: Stored, id: Target): string =>
  "title" in stored && typeof stored.title === "string" ? stored.title : id;

function edited(page: SitePage, next: Copy): SitePage {
  const out: { -readonly [K in keyof SitePage]: SitePage[K] } = {
    ...page,
    title: next.title.trim() === "" ? page.title : next.title.trim(),
    blocks: [],
    blueprint: next.page,
  };
  delete out.layout;
  return out;
}

interface Read {
  readonly draft: SiteDesignDraft;
  readonly livePages: SitePagesView;
  readonly liveParts: SiteHeaderFooterView;
}

async function readSite(siteId: string): Promise<Read> {
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const [design, livePages, liveParts] = await Promise.all([
    api<{ draft: SiteDesignDraft }>(`${site}/design`),
    api<SitePagesView>(`${site}/pages`),
    api<SiteHeaderFooterView>(`${site}/header-footer`),
  ]);
  return { draft: design.draft, livePages, liveParts };
}

function pagesDoc({ draft, livePages }: Read): Doc<SitePages> {
  const d = draft.pages ?? null;
  return d === null
    ? { value: livePages.pages, version: null }
    : { value: d.pages, version: d.version, changedAt: d.changedAt };
}

function partsDoc({ draft, liveParts }: Read): Doc<SiteHeaderFooter> {
  const d = draft.headerFooter ?? null;
  return d === null
    ? { value: liveParts.headerFooter, version: null }
    : { value: d.headerFooter, version: d.version, changedAt: d.changedAt };
}
