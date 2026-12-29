/**
 * The editor's calls, answered by Oculus (T-199c): each of Blueprint's own
 * addresses it uses, over the staff API or worked out here. Drawing happens
 * in the browser with the engine the public pages use, so the canvas is what
 * visitors get and typing doesn't wait for the server. A call nobody answers
 * is refused by name, never guessed.
 */
import {
  blueprintCssParts,
  drawBlueprint,
  presetElements,
  type CssSite,
  type DrawSite,
  type PageElement,
  type PictureValue,
  type PresetNode,
} from "@oculus/core/blueprint";
import type { PageLayout } from "@oculus/core/builder";
import { ApiError, api, problemText } from "../../../api";
import { t } from "../../../i18n";
import { recordWords } from "../../../pictures/sources";
import { confirmationOf, issuesOf, type Issue } from "../../../settings/templateForm";
import { asBuilt } from "../../pages";
import { writeTarget } from "../../richtext";
import type { BlueprintHost, BlueprintRequest } from "../wp";
import { assetUrl, postOf, savingOf, stackOf, titleOf } from "./config";
import type { OwnWidgets } from "./own";
import type { Pictures } from "./pictures";
import { ChangedElsewhere, type EditedSite, type Target } from "./site";
import { LinkProblem, editorElements, pageElementsOf, richHtml, type Values } from "./values";

/** A refusal in the shape the editor reads. */
export class EditorProblem extends Error {
  readonly code: string;
  readonly data: Readonly<Record<string, unknown>>;
  constructor(code: string, message: string, data: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

/** One finding in the editor's "Before publishing" box; `id` is the element it's about. */
interface Finding {
  readonly id: string | null;
  readonly code: string;
  readonly msg: string;
  readonly text: string;
}

export interface HostOptions {
  readonly site: EditedSite;
  /** The site's name, for a copyright line. */
  readonly siteName?: string;
  readonly pictures: Pictures;
  readonly media: BlueprintHost["media"];
  /** Oculus's own widgets as the server draws them, once known. */
  readonly own?: OwnWidgets;
}

type Body = Readonly<Record<string, unknown>>;
const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function blueprintHost(options: HostOptions): BlueprintHost {
  const { site, pictures } = options;
  const base = `/api/sites/${encodeURIComponent(site.siteId)}`;
  const values: Values = {
    get pages() {
      return site.pages;
    },
    pictureUrl: (p) => pictures.url(p),
    pictureNote: (p) => pictures.note(p),
  };
  const shown = async (page: { readonly elements: readonly PageElement[] }) => {
    await Promise.all([pictures.know(page.elements), site.learn(page.elements)]);
    return editorElements(page.elements, values);
  };

  /* ---------------- drawing ---------------- */

  const pictureUrl = (p: PictureValue) => pictures.url(p) || undefined;
  const cssSite: CssSite = { fontStack: stackOf, pictureUrl, asset: assetUrl };
  /** The pages whose names are known, and which of them is open. */
  const hereOf = (id: Target): Pick<DrawSite, "here" | "pages"> => {
    const here = site.page(id);
    return { pages: site.pages, ...(here === undefined ? {} : { here }) };
  };
  const drawSite = (id: Target): DrawSite => ({
    editor: true,
    link: (link) => writeTarget(link, site.pages),
    picture: (p) => {
      const src = pictureUrl(p);
      if (src === undefined) return undefined;
      const { cited, href } = pictures.note(p) ?? {};
      return {
        src,
        ...(cited === undefined
          ? {}
          : { source: { ...cited, ...(href === undefined ? {} : { href }) } }),
      };
    },
    richText: (content) => richHtml(content, site.pages),
    name: options.siteName ?? "",
    ...hereOf(id),
    year: new Date().getFullYear(),
    search: { action: "#", name: "q", value: "" },
    own: (element) =>
      options.own?.html(element, id) ??
      `<div class="bpb-editor-placeholder">${t("builder.bp.own_placeholder")}</div>`,
    words: {
      newTab: t("builder.bp.new_tab"),
      search: t("builder.bp.search"),
      link: t("builder.bp.link"),
      addButtons: t("builder.bp.add_buttons"),
      finished: t("builder.bp.finished"),
      currentStep: t("builder.bp.current_step"),
      rated: (rating, most) => t("builder.bp.rated", { rating, most }),
      onNetwork: (name, network) => t("builder.bp.on_network", { name, network }),
      email: t("builder.bp.email"),
      phone: t("builder.bp.phone"),
      website: t("builder.bp.website"),
      originalPrice: t("builder.bp.original_price"),
      salePrice: t("builder.bp.sale_price"),
      notIncluded: t("builder.bp.not_included"),
      included: t("builder.bp.included"),
      leftOut: t("builder.bp.left_out"),
      comparison: t("builder.bp.comparison"),
      outOf: (score, most) => t("builder.bp.out_of", { score, most }),
      time: t("builder.bp.time"),
      cost: t("builder.bp.cost"),
      hours: (count) => t("builder.bp.hours", { count }),
      minutes: (count) => t("builder.bp.minutes", { count }),
      progress: t("builder.bp.progress"),
      ofMost: (most) => t("builder.bp.of_most", { most }),
      valueOf: (value, most, percent) => t("builder.bp.value_of", { value, most, percent }),
      item: (number) => t("builder.bp.item", { number }),
      tabs: t("builder.bp.tabs"),
      table: t("builder.bp.table"),
      announcement: t("builder.bp.announcement"),
      moreInformation: t("builder.bp.more_information"),
      timeline: t("builder.bp.timeline"),
      choose: t("builder.bp.choose"),
      readMore: t("builder.bp.read_more"),
      readLess: t("builder.bp.read_less"),
      compare: t("builder.bp.compare"),
      beforeShown: (percent) => t("builder.bp.before_shown", { percent }),
      previous: t("builder.bp.previous"),
      pause: t("builder.bp.pause"),
      play: t("builder.bp.play"),
      next: t("builder.bp.next"),
      slides: t("builder.bp.slides"),
      contents: t("builder.bp.contents"),
      slideOf: (number, total) => t("builder.bp.slide_of", { number, total }),
      shareOn: (network) => t("builder.bp.share_on", { network }),
      picture: t("builder.bp.picture"),
      home: t("builder.bp.home"),
      breadcrumbs: t("builder.bp.breadcrumbs"),
      siteName: t("builder.bp.site_name"),
      thisPage: t("builder.bp.this_page"),
      noPages: t("builder.bp.no_pages"),
      noContents: t("builder.bp.no_contents"),
      noFigures: t("builder.bp.no_figures"),
      noSources: t("builder.bp.no_sources"),
      chart: (what) => t("builder.bp.chart", { what }),
      figures: t("builder.bp.figures"),
      other: t("builder.bp.other"),
      backToTop: t("builder.bp.back_to_top"),
      widget: (name) => name,
    },
  });
  /**
   * The editor's elements as they can be drawn now: a link still being typed
   * draws as no link, so the canvas never goes blank over it.
   */
  const drawable = (elements: readonly unknown[]): readonly PageElement[] =>
    pageElementsOf(elements, { ...values, pages: site.pages, lenient: true });

  async function ready(elements: readonly PageElement[], id: Target): Promise<void> {
    await Promise.all([pictures.know(elements), options.own?.know(elements, id)]);
  }

  async function render(body: Body): Promise<unknown> {
    const id = str(body.post_id);
    await site.learn(body.elements, id);
    const elements = drawable(list(body.elements));
    await ready(elements, id);
    const parts = blueprintCssParts(elements, cssSite);
    return {
      html: drawBlueprint(elements, drawSite(id)),
      fonts: "",
      ...(body.parts === 1 ? { css: "", css_parts: parts } : { css: wholeCss(parts) }),
    };
  }

  async function renderElements(body: Body): Promise<unknown> {
    const items = list(body.items) as readonly {
      readonly element: unknown;
      readonly previous?: unknown;
    }[];
    const id = str(body.post_id);
    await site.learn(items, id);
    const out = [];
    const drawn = items.map((item) => ({ item, element: drawable([item.element])[0] }));
    // Asked for together: several changed at once are one request.
    await ready(
      drawn.flatMap(({ element }) => (element === undefined ? [] : [element])),
      id,
    );
    for (const { item, element } of drawn) {
      if (element === undefined) continue;
      const html = drawBlueprint([element], drawSite(id));
      const before = item.previous === undefined ? undefined : drawable([item.previous]);
      const { order, els } = blueprintCssParts([element], cssSite);
      out.push({
        id: element.id,
        // The same markup: only its styles change, and the canvas keeps its place.
        html: before !== undefined && drawBlueprint(before, drawSite(id)) === html ? null : html,
        css: { order, els },
      });
    }
    return { items: out };
  }

  /* ---------------- saving ---------------- */

  /** What was shown before publishing, and the page it was about: pressing Publish anyway answers it. */
  let asked:
    { readonly page: string; readonly others: boolean; readonly confirm: Confirm } | undefined;

  async function copyFor(id: Target): Promise<object> {
    const copy = site.copy(id);
    if (copy === undefined) throw new EditorProblem("gone", t("builder.page_gone"));
    const { kept, toKeep } = postOf(site, id, copy.page.elements) as Body;
    return {
      elements: await shown(copy.page),
      pageSettings: {},
      title: titleOf(site, id),
      // What the page keeps, as this copy has it: a mark goes with the draft it was made in.
      post: { kept, toKeep },
      ...savingOf(site, id),
    };
  }

  function savedReply(id: Target, target: "draft" | "") {
    return { status: site.isLive(id) ? "publish" : "draft", target, ...savingOf(site, id) };
  }

  async function save(body: Body): Promise<unknown> {
    const id = str(body.post_id);
    // A page made since the link was typed is there now.
    await site.learn(body.elements, id, true);
    const next = {
      title: str(body.title),
      page: {
        v: 1 as const,
        elements: pageElementsOf(list(body.elements), values) as never,
      },
      ...(body.status === "publish" ? { ready: true as const } : {}),
    };
    try {
      await site.save(id, next, body.force === 1);
    } catch (error) {
      if (error instanceof ChangedElsewhere) {
        throw new EditorProblem("bpb_conflict", t("builder.bp.changed_elsewhere"), {
          time: error.changedAt,
          current: await copyFor(id),
        });
      }
      throw refused(error);
    }
    if (body.status !== "publish") {
      asked = undefined;
      return savedReply(id, "draft");
    }
    if (site.exhibitOnly) {
      // They can't publish: it goes to a site manager (T-207f).
      try {
        await site.sendForReview(id);
      } catch (error) {
        throw refused(error);
      }
      return savedReply(id, "draft");
    }
    return publish(id, JSON.stringify(next));
  }

  async function publish(id: Target, page: string): Promise<unknown> {
    const answered = asked?.page === page ? asked : undefined;
    asked = undefined;
    const others = await site.alsoPublished(id);
    if (others.names.length > 0 && answered?.others !== true) {
      asked = { page, others: true, confirm: [] };
      throw blocked(false, [
        {
          id: null,
          code: "other-pages",
          msg: t("builder.bp.also_published"),
          text:
            others.more > 0
              ? t("builder.bp.more_problems", {
                  message: others.names.join(", "),
                  count: others.more,
                })
              : others.names.join(", "),
        },
      ]);
    }
    try {
      await site.publish(id, answered?.confirm ?? []);
    } catch (error) {
      if (error instanceof ApiError && error.status !== 412) {
        const issues = issuesOf(error.body);
        const ask = confirmationOf(issues);
        if (error.code === "confirmation_required" && ask.confirm.length > 0) {
          asked = { page, others: true, confirm: ask.confirm };
          throw blocked(
            false,
            ask.messages.map((msg, i) => finding(ask.confirm[i]?.code ?? "check", msg)),
          );
        }
        if (issues.length > 0) {
          throw blocked(
            true,
            issues.map((i) => ({ ...finding(i.code, i.message), id: elementAt(site, id, i) })),
          );
        }
      }
      throw refused(error);
    }
    return savedReply(id, "");
  }

  /* ---------------- everything else ---------------- */

  async function templates(): Promise<readonly SavedTemplate[]> {
    // The site's own, like its packs and its pages' history (T-207f).
    if (site.exhibitOnly) return [];
    return (await api<{ templates: readonly SavedTemplate[] }>(`${base}/builder-templates`))
      .templates;
  }

  /** The presets of the packs this site offers (S-520), each ready to insert, under its pack's name. */
  async function presets(): Promise<readonly object[]> {
    if (site.exhibitOnly) return [];
    const { packs } = await api<{ packs: readonly OfferedPack[] }>(`${base}/packs`);
    const offered: object[] = [];
    for (const pack of packs) {
      for (const preset of pack.presets) {
        const made = presetElements(preset);
        // One that needs a widget this builder doesn't have isn't offered.
        if (made === undefined) continue;
        const note = [
          ...(preset.description === undefined ? [] : [preset.description]),
          ...(made.pictures > 0 ? [t("builder.bp.preset_pictures", { count: made.pictures })] : []),
          ...(made.records > 0 ? [t("builder.bp.preset_records", { count: made.records })] : []),
          ...(made.videos > 0 ? [t("builder.bp.preset_videos", { count: made.videos })] : []),
          ...(made.links > 0 ? [t("builder.bp.preset_links", { count: made.links })] : []),
        ];
        offered.push({
          id: `${pack.key}/${preset.key}`,
          title: preset.name,
          category: pack.name,
          keywords: preset.description ?? "",
          note: note.join(" "),
          elements: await shown(made),
        });
      }
    }
    return offered;
  }

  async function answer({ path, method = "GET", data }: BlueprintRequest): Promise<unknown> {
    const url = new URL(path, "https://editor.invalid");
    const route = `${method} ${url.pathname}`;
    const body = (data ?? {}) as Body;
    const last = decodeURIComponent(url.pathname.split("/").at(-1) ?? "");
    switch (route) {
      case "POST /bpb/v1/render":
        return render(body);
      case "POST /bpb/v1/render-elements":
        return renderElements(body);
      case "POST /bpb/v1/save":
        return save(body);
      // The browser keeps its own copy of unsaved work: Oculus has no server autosave.
      case "POST /bpb/v1/autosave":
      case "DELETE /bpb/v1/autosave":
        return {};
      case "DELETE /bpb/v1/draft": {
        const id = url.searchParams.get("post_id") ?? "";
        await site.discard(id);
        return copyFor(id);
      }
      case "POST /bpb/v1/publish-check":
        // The canvas checks as it goes, and the server checks again when it publishes.
        return { issues: [] };
      case "GET /bpb/v1/revisions":
        return revisions(url.searchParams.get("post_id") ?? "");
      case "GET /bpb/v1/library/templates":
        return (await templates()).map((one) => ({
          id: one.id,
          title: one.name,
          type: one.kind,
          modified: one.savedAt,
        }));
      case "POST /bpb/v1/library/templates":
        await site.learn(body.elements, undefined, true);
        return api(`${base}/builder-templates`, {
          body: {
            name: str(body.title).trim(),
            kind: body.type === "page" ? "page" : "section",
            blueprint: { v: 1, elements: pageElementsOf(list(body.elements), values) },
          },
        });
      case "GET /bpb/v1/library/blocks":
        return presets();
      // Oculus ships no ready-made pages of Blueprint's.
      case "GET /bpb/v1/library/pages":
        return [];
      // What an item says of itself where it is put on the page (S-2750).
      case "GET /oculus/v1/record-words":
        return recordWords(site.siteId, url.searchParams.get("id") ?? "");
      case "GET /wp/v2/search":
        return searchLinks(url.searchParams.get("search") ?? "");
    }
    if (route.startsWith("GET /bpb/v1/revisions/")) return revision(last);
    if (route.startsWith("GET /bpb/v1/library/templates/")) {
      const found = (await templates()).find((one) => one.id === last);
      if (found === undefined) throw new EditorProblem("gone", t("builder.bp.template_gone"));
      return { elements: await shown(asBuilt({ ...found, blocks: [] })) };
    }
    if (route.startsWith("DELETE /bpb/v1/library/templates/")) {
      return api(`${base}/builder-templates/${encodeURIComponent(last)}`, { method: "DELETE" });
    }
    if (route.startsWith("GET /bpb/v1/document/")) {
      await site.load(last);
      if (!site.has(last)) throw new EditorProblem("gone", t("builder.page_gone"));
      const post = postOf(site, last) as Body;
      const {
        elements,
        pageSettings,
        title,
        post: keeps,
        ...saving
      } = (await copyFor(last)) as Body;
      return {
        id: last,
        title,
        status: post.status,
        postType: "page",
        templateType: post.templateType,
        elements,
        pageSettings,
        // What it always keeps: a header its main menu (T-206a), wherever it was opened from.
        kept: (keeps as Body).kept,
        saving,
      };
    }
    throw new EditorProblem("not_here", t("builder.bp.not_here"));
  }

  async function revisions(id: Target): Promise<unknown> {
    if (id === "header" || id === "footer" || site.exhibitOnly) return [];
    const reply = await api<{ revisions: readonly RevisionEntry[] }>(
      `${base}/pages/${encodeURIComponent(id)}/revisions`,
    );
    return reply.revisions.map((r) => ({
      id: `${id}:${String(r.revision)}`,
      date: r.publishedAt,
      author: r.title,
      autosave: false,
    }));
  }

  async function revision(key: string): Promise<unknown> {
    const [id = "", n = ""] = key.split(":");
    const found = await api<RevisionEntry & { layout?: PageLayout; blueprint?: never }>(
      `${base}/pages/${encodeURIComponent(id)}/revisions/${encodeURIComponent(n)}`,
    );
    return {
      elements: await shown(asBuilt({ ...found, blocks: [] })),
      page_settings: {},
      title: found.title,
    };
  }

  /** Where a link can go, for the words typed: the site's pages first, then its records. */
  async function searchLinks(words: string): Promise<unknown> {
    if (words.trim() === "") return [];
    const pages = (await site.find(words.trim(), 5)).map((p) => ({
      id: p.id,
      title: p.title,
      url: p.address,
      type: "post",
      subtype: "page",
    }));
    let records: readonly { readonly recordId: string; readonly title: string }[] = [];
    try {
      const q = encodeURIComponent(words.trim());
      records = (
        await api<{ records: typeof records }>(
          site.exhibitOnly ? `${base}/shown-records?q=${q}` : `/api/records?q=${q}&limit=5`,
          { site: site.siteId },
        )
      ).records.slice(0, 5);
    } catch {
      // The site's pages are still offered.
    }
    if (pictures.fromOtherSites) {
      // Items public on the organization's other sites (T-207j).
      try {
        const { items } = await api<{
          items: readonly {
            readonly recordId: string;
            readonly title: string;
            readonly siteName: string;
          }[];
        }>(
          `/api/sites/${encodeURIComponent(site.siteId)}/other-sites?q=${encodeURIComponent(words.trim())}`,
        );
        const known = new Set(records.map((r) => r.recordId));
        records = [
          ...records,
          ...items
            .filter((i) => !known.has(i.recordId))
            .slice(0, 5)
            .map(({ recordId, title, siteName }) => ({
              recordId,
              title: t("picker.on_site", { title, site: siteName }),
            })),
        ];
      } catch {
        // This site's are still offered.
      }
    }
    return [
      ...pages,
      ...records.map((r) => ({
        id: r.recordId,
        title: r.title,
        url: `record:${r.recordId}`,
        type: "post",
        subtype: "record",
      })),
    ];
  }

  return {
    media: options.media,
    fetch: async (request) => {
      try {
        return await answer(request);
      } catch (error) {
        if (error instanceof EditorProblem) throw error;
        if (error instanceof LinkProblem) {
          throw new EditorProblem("bad_link", t("builder.bp.bad_link", { typed: error.message }), {
            id: error.elementId,
          });
        }
        throw new EditorProblem("refused", problemText(error));
      }
    },
  };
}

type Confirm = readonly { readonly code: string; readonly key: string }[];

interface OfferedPack {
  readonly key: string;
  readonly name: string;
  readonly presets: readonly (PresetNode & {
    readonly key: string;
    readonly name: string;
    readonly description?: string;
  })[];
}

interface SavedTemplate {
  readonly id: string;
  readonly name: string;
  readonly kind: "section" | "page";
  readonly savedAt: string;
  readonly layout?: PageLayout;
}

interface RevisionEntry {
  readonly revision: number;
  readonly title: string;
  readonly publishedAt: string;
}

const finding = (code: string, msg: string): Finding => ({ id: null, code, msg, text: "" });

const blocked = (stop: boolean, issues: readonly Finding[]): EditorProblem =>
  new EditorProblem("bpb_publish_blocked", t("builder.bp.not_published"), {
    issues,
    blocked: stop,
  });

/** The rules of every device as one stylesheet, for a preview. */
function wholeCss(parts: ReturnType<typeof blueprintCssParts>): string {
  return parts.queries
    .map(([device, query]) => {
      const css = parts.order.map((id) => parts.els[id]?.[device] ?? "").join("");
      return css === "" || query === "" ? css : `${query}{${css}}`;
    })
    .join("");
}

/** The element a server's problem is about, from its place in the page. */
function elementAt(site: EditedSite, id: Target, issue: Issue): string | null {
  const at = issue.path.lastIndexOf("blueprint");
  if (at < 0) return null;
  let here: unknown = site.copy(id)?.page;
  let element: string | null = null;
  for (const step of issue.path.slice(at + 1)) {
    if (typeof here !== "object" || here === null) break;
    here = (here as Readonly<Record<string | number, unknown>>)[step];
    const own = (here as { readonly id?: unknown; readonly elType?: unknown } | undefined) ?? {};
    if (typeof own.id === "string" && own.elType !== undefined) element = own.id;
  }
  return element;
}

/** A save the server refused, in words: its first problem, and how many more. */
function refused(error: unknown): Error {
  if (!(error instanceof ApiError))
    return error instanceof Error ? error : new Error(String(error));
  const issues = issuesOf(error.body);
  const [first] = issues;
  if (first === undefined) return error;
  return new EditorProblem(
    "refused",
    issues.length === 1
      ? first.message
      : t("builder.bp.more_problems", { message: first.message, count: issues.length - 1 }),
  );
}
