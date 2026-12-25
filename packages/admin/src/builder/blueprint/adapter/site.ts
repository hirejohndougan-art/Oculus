/**
 * The pages, header and footer the editor works on (T-199c): read from the
 * server, and saved into the site's design draft one at a time, with the
 * rest of the document as it is. What the draft was when it was read goes
 * with each save; when someone else has changed it since, their change to
 * anything else is kept and only a change to this same page is asked about.
 */
import type { BlueprintPage } from "@oculus/core/blueprint";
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
import { asBuilt, type StoredPart } from "../../pages";

/** A page by its ID, or the site's header or footer. */
export type Target = string;
export const isPart = (id: Target): id is "header" | "footer" => id === "header" || id === "footer";

/** What the editor holds of a page: its title and its elements. */
export interface Copy {
  readonly title: string;
  readonly page: BlueprintPage;
  /** Saved to be published: a page marked as a draft (T-205b) is ready now. */
  readonly ready?: true;
}

type Stored = StoredPart;
type PageLock = NonNullable<SitePage["locks"]>[number];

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
  /** Marks made here and not saved yet (S-1030): each page's locks as they would be. */
  private readonly marked = new Map<Target, readonly PageLock[]>();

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
    if (s === undefined) return "";
    const title = "title" in s ? s.title : "";
    const locks = this.storedLocks(id, live);
    return tagOf([
      title,
      s.blueprint ?? s.layout ?? s.blocks,
      ...(locks.length > 0 ? [locks] : []),
    ]);
  }

  private storedLocks(id: Target, live = false): readonly PageLock[] {
    const { pages } = live ? this.livePages.pages : this.pagesDoc.value;
    return pages.find((p) => p.id === id)?.locks ?? [];
  }

  /** The elements the page always keeps (T-205a), with the marks made here (S-1030). */
  locks(id: Target): readonly PageLock[] {
    return this.marked.get(id) ?? this.storedLocks(id);
  }

  /** Whether a mark can still be taken back: until visitors see the page with it. */
  mayUnmark(id: Target, elementId: string): boolean {
    const here = (locks: readonly PageLock[]) => locks.some((l) => l.id === elementId);
    return !here(this.storedLocks(id)) || (this.isLive(id) && !here(this.storedLocks(id, true)));
  }

  /** Marks an element as one of the parts the page keeps, or (no name) takes its mark back. Saved with the page. */
  mark(id: Target, elementId: string, name?: string): void {
    const others = this.locks(id).filter((l) => l.id !== elementId);
    if (name !== undefined) this.marked.set(id, [...others, { id: elementId, name }]);
    else if (this.mayUnmark(id, elementId)) this.marked.set(id, others);
  }

  /** What the editor opens: the draft's page, else the live one. */
  copy(id: Target, live = false): Copy | undefined {
    const stored = this.stored(id, live);
    if (stored === undefined) return undefined;
    return { title: titleOf(stored, id), page: asBuilt(stored, isPart(id) ? id : undefined) };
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
    // A page still marked as a draft (T-205b) stays behind, so it isn't one of them.
    const now = this.pages
      .filter((p) => p.id !== id && p.draft !== true && this.hasDraft(p.id))
      .map((p) => p.title);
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

  /** `back`: the locks to put in place of the page's own and the marks made here. */
  private async put(id: Target, next: Copy, back?: readonly PageLock[]): Promise<void> {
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
    const marked = this.marked.get(id);
    const locks = back ?? marked;
    if (!value.pages.some((p) => p.id === id)) throw new ApiError(404, "unknown_page", {});
    const reply = await api<{ pages: PagesDraftView }>(`${site}/pages`, {
      method: "PUT",
      body: { ...value, pages: value.pages.map((p) => (p.id === id ? edited(p, next, locks) : p)) },
      ...(version === null ? { ifNoneMatch: true } : { ifMatch: version }),
    });
    if (this.marked.get(id) === marked) this.marked.delete(id);
    const saved = reply.pages;
    this.pagesDoc = { value: saved.pages, version: saved.version, changedAt: saved.changedAt };
  }

  /** Puts the live page back in the draft; nothing else in the draft changes. */
  async discard(id: Target): Promise<void> {
    await this.reload();
    const live = this.copy(id, true);
    this.marked.delete(id);
    if (live !== undefined && this.hasDraft(id)) {
      await this.put(id, live, this.storedLocks(id, true));
    }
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

function edited(page: SitePage, next: Copy, locks = page.locks ?? []): SitePage {
  const out: { -readonly [K in keyof SitePage]: SitePage[K] } = {
    ...page,
    title: next.title.trim() === "" ? page.title : next.title.trim(),
    blocks: [],
    blueprint: next.page,
    locks,
  };
  if (locks.length === 0) delete out.locks;
  delete out.layout;
  if (next.ready === true) delete out.draft;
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
