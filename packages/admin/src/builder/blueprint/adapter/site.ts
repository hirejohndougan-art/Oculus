/**
 * The page, header or footer the editor works on (T-199c): read from the
 * server, and saved into the site's design draft one at a time. Only the
 * page being edited is read whole; of the others, only the names its links,
 * breadcrumbs and site map need (T-208c, D-1032), so a site's pages can be
 * as many as they like. A page's own version goes with each save; when
 * someone else has changed it since, their copy is asked about.
 *
 * With an exhibit named, "the header" is that exhibit's own (T-207d): kept
 * with the exhibit, saved in its draft and published with it.
 */
import type { BlueprintPage } from "@oculus/core/blueprint";
import { ApiError, api } from "../../../api";
import { t } from "../../../i18n";
import {
  namedParts,
  readPart,
  savePages,
  someParts,
  type ListedPart,
  type PartView,
} from "../../../sitedesign/pageLists";
import {
  headerSettingsOf,
  type HeaderFooterDraftView,
  type SiteDesignDraft,
  type SiteHeaderFooter,
  type SiteHeaderFooterView,
  type SitePage,
} from "../../../sitedesign/types";
import type { Exhibit } from "../../../sitedesign/exhibits";
import type { NamedMenu } from "../../../sitedesign/secondaryMenus";
import { sendExhibit } from "../../../sitedesign/reviewCalls";
import { asBuilt, asBuiltExhibit, type StoredPart } from "../../pages";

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

/** What is known of one of the site's pages without reading it. */
export type KnownPage = Pick<SitePage, "id" | "title" | "address">;

const known = (p: ListedPart): KnownPage => ({ id: p.id, title: p.name, address: p.address ?? "" });

/** One page as it was last read or saved. */
interface Opened {
  readonly page: SitePage;
  /** As visitors see it; undefined when they don't. */
  readonly live: SitePage | undefined;
  readonly version: number;
  readonly changedAt: string;
  /** The exhibit it belongs to: published with it, apart from the site (T-207b). */
  readonly exhibitId: string | undefined;
}

const openedOf = (read: PartView<SitePage>): Opened => ({
  page: read.document,
  live: read.liveDocument === undefined ? read.document : (read.liveDocument ?? undefined),
  version: read.version,
  changedAt: read.changedAt,
  exhibitId: read.exhibit?.id,
});

/** How many pages at most a site map on the canvas is drawn from. */
const MAPPED_PAGES = 100;
/** How many other pages a publish names before saying how many more. */
const NAMED_OTHERS = 20;

/** What a page's content names: pages by ID and by address, and whether it maps the site. */
function namesIn(value: unknown): {
  readonly ids: Set<string>;
  readonly addresses: Set<string>;
  readonly maps: boolean;
} {
  const ids = new Set<string>();
  const addresses = new Set<string>();
  let maps = false;
  const words = (text: string) => {
    const typed = text.trim();
    // A home page and an address with words or a query in it is no page's.
    if (/^\/[^\s?#]+$/.test(typed) && typed.length <= 200) addresses.add(typed);
    if (typed.startsWith("page:")) ids.add(typed.slice(5).trim());
    for (const [, to = ""] of text.matchAll(/href="([^"]*)"/g)) {
      if (to !== text) words(to);
    }
  };
  const walk = (v: unknown): void => {
    if (typeof v === "string") words(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null) {
      const { type, pageId, widgetType } = v as Record<string, unknown>;
      if (type === "page" && typeof pageId === "string") ids.add(pageId);
      if (widgetType === "sitemap") maps = true;
      Object.values(v).forEach(walk);
    }
  };
  walk(value);
  return { ids, addresses, maps };
}

/** The addresses above one: /visit for /visit/hours. */
const above = (address: string): string[] =>
  address
    .split("/")
    .slice(1, -1)
    .map((_part, i, parts) => `/${parts.slice(0, i + 1).join("/")}`);

const isId = (id: string): boolean => /^[0-9a-z-]{1,64}$/i.test(id);

/** What a Menu element may show: in an exhibit, whose its main menu is; and the secondary ones. */
export interface Menus {
  readonly exhibit?: "own" | "site";
  readonly more: readonly NamedMenu[];
}

export class EditedSite {
  readonly siteId: string;
  /** The exhibit whose header is edited here, as it was last read or saved; undefined: the site's own. */
  private exhibit: PartView<Exhibit> | undefined;
  private liveParts: SiteHeaderFooterView;
  private partsDoc: Doc<SiteHeaderFooter>;
  /** The pages' draft as a whole: a publish names it. */
  private pagesDraft: number | null;
  private readonly opened = new Map<string, Opened>();
  private readonly names = new Map<string, KnownPage>();
  /** IDs and addresses asked about that no page has. */
  private readonly nobody = new Set<string>();
  private mapped = false;
  /** Marks made here and not saved yet (S-1030): each page's locks as they would be. */
  private readonly marked = new Map<Target, readonly PageLock[]>();

  /**
   * True for someone who may edit an exhibit and not the site (T-207f): the
   * site's own header, footer and drafts are never asked for, and what they
   * finish is sent to a site manager in place of being published.
   */
  readonly exhibitOnly: boolean;

  private constructor(siteId: string, read: Read, exhibitOnly: boolean) {
    this.siteId = siteId;
    this.exhibitOnly = exhibitOnly;
    this.liveParts = read.liveParts;
    this.partsDoc = partsDoc(read);
    this.pagesDraft = read.draft.pages?.version ?? null;
  }

  static async open(
    siteId: string,
    id?: Target,
    exhibitId?: string,
    exhibitOnly = false,
  ): Promise<EditedSite> {
    const site = new EditedSite(siteId, await readSite(siteId, exhibitOnly), exhibitOnly);
    if (exhibitId !== undefined) site.exhibit = await readPart<Exhibit>(siteId, exhibitId);
    if (id !== undefined) await site.load(id);
    return site;
  }

  /** The exhibit whose header is edited here. */
  get exhibitId(): string | undefined {
    return this.exhibit?.id;
  }
  /** Whether this page is one of an exhibit's: it may show items from other sites (T-207j). */
  inExhibit(id: string): boolean {
    return this.opened.get(id)?.exhibitId !== undefined;
  }
  /** The exhibit this page is one of, or whose header this is. */
  exhibitOf(id: Target): string | undefined {
    return this.exhibit?.id ?? this.opened.get(id)?.exhibitId;
  }
  get exhibitName(): string | undefined {
    return this.exhibit?.document.title;
  }
  /** The secondary menus its header may show: the exhibit's own. */
  get exhibitMenus(): readonly { readonly id: string; readonly name: string }[] {
    return (this.exhibit?.document.more ?? []).map(({ id, name }) => ({ id, name }));
  }

  /**
   * The menus a Menu element may show (S-2230). In an exhibit, on its pages
   * and in its header: the exhibit's own and no other, since the site's
   * aren't there for visitors. A page of one that still has the site's header
   * is drawn with the site's main menu, so that is all it offers.
   */
  async menuChoices(id: Target, siteMenus: () => Promise<readonly NamedMenu[]>): Promise<Menus> {
    if (this.exhibit !== undefined) return { exhibit: "own", more: this.exhibitMenus };
    const exhibitId = this.opened.get(id)?.exhibitId;
    if (exhibitId === undefined) return { more: await siteMenus() };
    const { document } = await readPart<Exhibit>(this.siteId, exhibitId);
    if (document.header === undefined) return { exhibit: "site", more: [] };
    return {
      exhibit: "own",
      more: (document.more ?? []).map(({ id: menu, name }) => ({ id: menu, name })),
    };
  }

  /** The pages whose names are known: those read, and those `learn` asked about. */
  get pages(): readonly KnownPage[] {
    return [...this.names.values()];
  }

  /** A page read whole, as the draft has it. */
  page(id: Target): SitePage | undefined {
    return this.opened.get(id)?.page;
  }

  /** Whether it is there: the header and footer always, a page once it is loaded. */
  has(id: Target): boolean {
    return isPart(id) || this.opened.has(id);
  }

  /** Reads a page whole, unless it was; one that is gone is not there. */
  async load(id: Target, again = false): Promise<void> {
    if (isPart(id) || (this.opened.has(id) && !again)) return;
    try {
      const read = await readPart<SitePage>(this.siteId, id);
      if (read.kind === "page") this.keep(id, openedOf(read));
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error;
      this.opened.delete(id);
      this.names.delete(id);
    }
  }

  private keep(id: Target, opened: Opened): void {
    this.opened.set(id, opened);
    const { title, address } = opened.page;
    this.names.set(id, { id, title, address });
  }

  /**
   * Has the names of the pages this content links to, by ID or by the
   * address typed, and of those above page `id`. What is known is not asked
   * for again; with `again`, what wasn't there last time is.
   */
  async learn(content: unknown, id?: Target, again = false): Promise<void> {
    if (again) this.nobody.clear();
    const { ids, addresses, maps } = namesIn(content);
    const here = id === undefined ? undefined : this.page(id)?.address;
    if (here !== undefined) for (const address of above(here)) addresses.add(address);
    const has = new Set(this.pages.map((p) => p.address));
    const unknown = (list: Iterable<string>, isKnown: (v: string) => boolean) =>
      [...list].filter((v) => !isKnown(v) && !this.nobody.has(v));
    const askIds = unknown(ids, (v) => this.names.has(v) || !isId(v));
    const askAddresses = unknown(addresses, (v) => has.has(v) || v.includes(","));
    const asked: Promise<readonly ListedPart[]>[] = [];
    for (let i = 0; i < askIds.length; i += 100) {
      asked.push(namedParts(this.siteId, { ids: askIds.slice(i, i + 100) }));
    }
    for (let i = 0; i < askAddresses.length; i += 50) {
      asked.push(namedParts(this.siteId, { addresses: askAddresses.slice(i, i + 50) }));
    }
    if (maps && !this.mapped) {
      this.mapped = true;
      asked.push(
        someParts(this.siteId, { kind: "page", state: "live", sort: "address" }, MAPPED_PAGES).then(
          (l) => l.parts,
        ),
      );
    }
    for (const p of (await Promise.all(asked)).flat()) {
      if (p.kind === "page") this.names.set(p.id, known(p));
    }
    const found = new Set(this.pages.map((p) => p.address));
    for (const v of askIds) if (!this.names.has(v)) this.nobody.add(v);
    for (const v of askAddresses) if (!found.has(v)) this.nobody.add(v);
  }

  /** The first few pages with these words in their title or address. */
  async find(words: string, limit: number): Promise<readonly KnownPage[]> {
    const { parts } = await someParts(this.siteId, { kind: "page", find: words }, limit);
    for (const p of parts) this.names.set(p.id, known(p));
    return parts.map(known);
  }

  private stored(id: Target, live = false): Stored | undefined {
    if (id === "header" && this.exhibit !== undefined) {
      const { document, liveDocument } = this.exhibit;
      return (live && liveDocument !== undefined ? liveDocument : document)?.header;
    }
    if (isPart(id)) return live ? this.liveParts.headerFooter[id] : this.partsDoc.value[id];
    const opened = this.opened.get(id);
    return live ? opened?.live : opened?.page;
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
    const opened = this.opened.get(id);
    return (live ? opened?.live : opened?.page)?.locks ?? [];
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
    if (id === "header" && this.exhibit !== undefined)
      return { title: id, page: asBuiltExhibit(stored) };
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
    if (this.exhibit !== undefined && id === "header") return this.exhibit.changedAt;
    return isPart(id) ? this.partsDoc.changedAt : this.opened.get(id)?.changedAt;
  }

  /** The other pages (or the header or footer) whose saved changes publishing this one would also publish. */
  async alsoPublished(
    id: Target,
  ): Promise<{ readonly names: readonly string[]; readonly more: number }> {
    if (this.exhibit !== undefined && id === "header") {
      const { parts, total } = await someParts(
        this.siteId,
        { kind: "page", state: "changed", exhibit: this.exhibit.id },
        NAMED_OTHERS,
      );
      const names = parts.filter((p) => !p.waiting).map((p) => p.name);
      return { names, more: total - parts.length };
    }
    if (isPart(id)) {
      const other = id === "header" ? "footer" : "header";
      const name = other === "header" ? "builder.hf.title_header" : "builder.hf.title_footer";
      return { names: this.hasDraft(other) ? [t(name)] : [], more: 0 };
    }
    const { parts, total } = await someParts(
      this.siteId,
      { kind: "page", state: "changed", exhibit: this.opened.get(id)?.exhibitId ?? "none" },
      NAMED_OTHERS + 1,
    );
    // A page still marked as a draft (T-205b) stays behind, so it isn't one of them.
    const others = parts.filter((p) => p.id !== id && !p.waiting);
    return {
      names: others.slice(0, NAMED_OTHERS).map((p) => p.name),
      more: total - parts.length + Math.max(0, others.length - NAMED_OTHERS),
    };
  }

  /** Reads again: the drafts first, so what is published is never newer than what was read. */
  private async reload(id: Target): Promise<void> {
    const read = await readSite(this.siteId, this.exhibitOnly);
    this.liveParts = read.liveParts;
    this.partsDoc = partsDoc(read);
    this.pagesDraft = read.draft.pages?.version ?? null;
    if (this.exhibit !== undefined)
      this.exhibit = await readPart<Exhibit>(this.siteId, this.exhibit.id);
    await this.load(id, true);
  }

  /** Reads again and says whether this page is as it was. */
  private async sameAfterReload(id: Target): Promise<boolean> {
    const before = this.tag(id);
    await this.reload(id);
    return this.tag(id) === before;
  }

  /** Saves a page into the design draft. With `force`, over someone else's newer copy. */
  async save(id: Target, next: Copy, force = false): Promise<void> {
    await this.load(id);
    // A first header or footer draft is made from the live site: make sure that is still what was read.
    const first = isPart(id) && this.exhibit === undefined && this.partsDoc.version === null;
    if (first || force) {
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
    if (this.exhibit !== undefined && id === "header") {
      const { id: exhibitId, document, version } = this.exhibit;
      // Its picture (T-206b) and the like are set in Design, and kept here.
      const header = {
        blocks: [],
        blueprint: next.page,
        ...headerSettingsOf(document.header),
      };
      const changed: Exhibit = { ...document, header };
      await savePages(this.siteId, {
        exhibits: [changed],
        versions: { [exhibitId]: version },
      });
      this.exhibit = await readPart<Exhibit>(this.siteId, exhibitId);
      return;
    }
    if (isPart(id)) {
      const { value, version } = this.partsDoc;
      const reply = await api<{ headerFooter: HeaderFooterDraftView }>(
        `/api/sites/${encodeURIComponent(this.siteId)}/design/header-footer`,
        {
          method: "PUT",
          // The header's picture (T-206b) and the like are set in Design, and kept here.
          body: {
            ...value,
            [id]: {
              blocks: [],
              blueprint: next.page,
              ...headerSettingsOf(value[id]),
            },
          },
          ...(version === null ? { ifNoneMatch: true } : { ifMatch: version }),
        },
      );
      const saved = reply.headerFooter;
      this.partsDoc = {
        value: saved.headerFooter,
        version: saved.version,
        changedAt: saved.changedAt,
      };
      return;
    }
    const now = this.opened.get(id);
    if (now === undefined) throw new ApiError(404, "unknown_page", {});
    const marked = this.marked.get(id);
    const page = edited(now.page, next, back ?? marked);
    const saved = await savePages(this.siteId, { pages: [page], versions: { [id]: now.version } });
    if (this.marked.get(id) === marked) this.marked.delete(id);
    const version = saved.versions[id] ?? now.version;
    if (saved.draft !== undefined) this.pagesDraft = saved.draft.version;
    const changedAt = saved.draft?.changedAt ?? now.changedAt;
    this.keep(id, { ...now, page, version, changedAt });
    // As the server keeps it, unless someone changed it in between: then the next save asks.
    const read = await readPart<SitePage>(this.siteId, id);
    if (read.version === version) this.keep(id, openedOf(read));
  }

  /** Says the exhibit of this page, or whose header this is, is ready for a site manager (T-207f). */
  async sendForReview(id: Target): Promise<void> {
    const exhibitId = this.exhibit?.id ?? this.opened.get(id)?.exhibitId;
    if (exhibitId === undefined) throw new ApiError(404, "unknown_page", {});
    await sendExhibit(this.siteId, exhibitId, {});
  }

  /** Puts the live page back in the draft; nothing else in the draft changes. */
  async discard(id: Target): Promise<void> {
    await this.reload(id);
    const live = this.copy(id, true);
    this.marked.delete(id);
    if (live !== undefined && this.hasDraft(id)) {
      await this.put(id, live, this.storedLocks(id, true));
    }
  }

  /** Publishes the site's own pages, the page's exhibit, or the header and footer, as they are in the draft. */
  async publish(
    id: Target,
    confirm: readonly { readonly code: string; readonly key: string }[],
  ): Promise<void> {
    await this.reload(id);
    const exhibitId =
      id === "header" && this.exhibit !== undefined
        ? this.exhibit.id
        : this.opened.get(id)?.exhibitId;
    if (exhibitId !== undefined) {
      if (this.hasDraft(id)) {
        const at = `/api/sites/${encodeURIComponent(this.siteId)}/exhibits/${encodeURIComponent(exhibitId)}`;
        const { exhibit } = await api<{ exhibit: { readonly tag: string } }>(at);
        await api(`${at}/publish`, {
          body: confirm.length === 0 ? {} : { confirm },
          ifMatchDraft: exhibit.tag,
        });
      }
      await this.reload(id);
      return;
    }
    const version = isPart(id) ? this.partsDoc.version : this.pagesDraft;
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
    await this.reload(id);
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
  readonly liveParts: SiteHeaderFooterView;
}

const NOT_THEIRS: Read = {
  draft: {},
  liveParts: { headerFooter: { header: { blocks: [] }, footer: { blocks: [] } }, version: 0 },
} as unknown as Read;

async function readSite(siteId: string, exhibitOnly: boolean): Promise<Read> {
  if (exhibitOnly) return NOT_THEIRS;
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const [design, liveParts] = await Promise.all([
    api<{ draft: SiteDesignDraft }>(`${site}/design`),
    api<SiteHeaderFooterView>(`${site}/header-footer`),
  ]);
  return { draft: design.draft, liveParts };
}

function partsDoc({ draft, liveParts }: Read): Doc<SiteHeaderFooter> {
  const d = draft.headerFooter ?? null;
  return d === null
    ? { value: liveParts.headerFooter, version: null }
    : { value: d.headerFooter, version: d.version, changedAt: d.changedAt };
}
