/**
 * Blueprint's editor on a page, header or footer of a site (T-199c): reads
 * the site, opens the editor over the whole window, and answers its picture
 * picker. The editor lives in its own element beside the admin's, which is
 * set aside (`hidden`) while it is open. Leaving it loads the next screen
 * afresh, since the editor's files keep the page they were opened with.
 */
import "../../words";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useOutletContext, useParams } from "react-router";
import { ApiError, api, problemText } from "../../../api";
import { Note, TextLink } from "../../../components/ui";
import type { FrameContext } from "../../../frame/Frame";
import { adminLanguage, t } from "../../../i18n";
import type { SiteAbilities } from "../../../records/model";
import records from "../../../records/Records.module.css";
import { passLink } from "../../../frame/openPublic";
import type {
  SiteDesignDraft,
  SiteThemeUnreadable,
  SiteThemeView,
} from "../../../sitedesign/types";
import { without } from "../../../sitedesign/exhibits";
import { readSecondaryMenus } from "../../../sitedesign/secondaryMenus";
import { lazyPart } from "../../../lazyScreen";
import { needsReload, openBlueprint } from "../open";
import type { MediaRequest, PickedMedia } from "../wp";
import type { AdvancedDesignState } from "../../../sitesettings/AdvancedDesignSection";
import { panelCheck } from "./check";
import { canvasSiteCss, editorConfig, type ExhibitForms, type ExhibitWindow } from "./config";
import { blueprintHost } from "./host";
import { OwnWidgets } from "./own";
import { PicturePicker } from "./PicturePicker";
import { Pictures } from "./pictures";
import { plainOf } from "./plain";
import { EditedSite, isPart } from "./site";
import { editorElements, type Values } from "./values";

interface Asked {
  readonly request: MediaRequest;
  readonly pictures: Pictures;
  readonly answer: (picked: readonly PickedMedia[]) => void;
}

const Windows = lazyPart(() =>
  import("../../../sitedesign/ExhibitWindows").then((m) => ({ default: m.ExhibitWindows })),
);
/** The exhibit's forms that are shown now (S-3240). */
interface Forms {
  readonly turn: number;
  readonly details?: HTMLElement;
  readonly window?: ExhibitWindow;
}
/** Windows whose changes the builder itself shows, so it is read again after one. */
const SHOWN_HERE: ReadonlySet<ExhibitWindow> = new Set([
  "pages",
  "menus",
  "look",
  "header",
  "publish",
]);

/** A plain look for a site with no theme that can be read: black on white. */
const PLAIN_LOOK: SiteThemeView["effective"] = {
  colors: {
    page: "#ffffff",
    surface: "#f5f5f5",
    text: "#1a1a1a",
    heading: "#1a1a1a",
    muted: "#555555",
    accent: "#1a4f8a",
    onAccent: "#ffffff",
    highlight: "#fff3c4",
    link: "#1a4f8a",
    border: "#cccccc",
    inputBorder: "#767676",
    inputBackground: "#ffffff",
    headerBackground: "#ffffff",
    headerText: "#1a1a1a",
    headerTitle: "#1a1a1a",
    footerBackground: "#f5f5f5",
    footerText: "#1a1a1a",
    placeholderBackground: "#eeeeee",
    placeholderText: "#555555",
  },
  fonts: { heading: "system-sans", body: "system-sans", mono: "system-mono" },
};

/** The look the site would have if its draft were published. */
async function lookOf(siteId: string): Promise<SiteThemeView["effective"]> {
  const site = `/api/sites/${encodeURIComponent(siteId)}`;
  const [live, design] = await Promise.all([
    api<{ settings: SiteThemeView | SiteThemeUnreadable | null }>(`${site}/theme`),
    api<{ draft: SiteDesignDraft }>(`${site}/design`),
  ]);
  const draft = design.draft.theme?.settings.effective;
  if (draft !== undefined) return draft;
  const { settings } = live;
  return settings === null || "unreadableTheme" in settings ? PLAIN_LOOK : settings.effective;
}

/** Opens the live page with the edit bar, as "View the site" does. */
async function viewPage(site: EditedSite, id: string): Promise<void> {
  const tab = window.open("", "_blank");
  if (tab !== null) tab.opener = null;
  const page = isPart(id) ? undefined : site.page(id);
  try {
    const { url } = await api<{ url: string }>(
      `/api/sites/${encodeURIComponent(site.siteId)}/editor-pass`,
      { method: "POST", body: page === undefined ? {} : { path: page.address } },
    );
    const link = passLink(url);
    if (link === undefined || tab === null) throw new Error(t("builder.bp.no_public_address"));
    tab.location.replace(link);
  } catch (error) {
    tab?.close();
    window.alert(problemText(error));
  }
}

export function EditorScreen() {
  const { me } = useOutletContext<FrameContext>();
  const { siteId = "", pageId, part, exhibitId } = useParams();
  // An exhibit's own header (T-207d), at `…/exhibits/:exhibitId/header/builder`.
  const id = pageId ?? part ?? (exhibitId === undefined ? "" : "header");
  const [problem, setProblem] = useState<string>();
  const [asked, setAsked] = useState<Asked>();
  const [forms, setForms] = useState<Forms>({ turn: 0 });
  const [building, setBuilding] = useState<{
    readonly exhibitId: string;
    readonly only: boolean;
  }>();
  /** Tells the builder what the exhibit is called now. */
  const named = useRef<(name: string) => void>(undefined);
  const sayName = useCallback((name: string) => named.current?.(name), []);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (needsReload()) {
      window.location.reload();
      return;
    }
    const open = async () => {
      // Someone who may only edit an exhibit has nothing of the site's own design (T-207f).
      const may = await api<SiteAbilities>("/api/working-site", { site: siteId });
      const only = may.exhibits === true;
      const [site, look, lock] = await Promise.all([
        EditedSite.open(siteId, id, exhibitId, only),
        only ? PLAIN_LOOK : lookOf(siteId),
        only
          ? { enabled: false }
          : api<AdvancedDesignState>(`/api/sites/${encodeURIComponent(siteId)}/advanced-design`),
      ]);
      const copy = site.has(id) ? site.copy(id) : undefined;
      if (copy === undefined) {
        setProblem(t("builder.page_gone"));
        return;
      }
      // Other sites' items are offered on an exhibit's page (T-207j), to its editor too (S-1090).
      const pictures = new Pictures(siteId, site.inExhibit(id), only);
      const own = new OwnWidgets(site);
      const siteName = me.sites.find((one) => one.siteId === siteId)?.siteName ?? "";
      const from = new URLSearchParams(window.location.search).get("exhibit") ?? undefined;
      const query = new URLSearchParams(window.location.search);
      const opened = query.get("page") ?? undefined;
      const plain = await plainOf({
        site,
        id,
        siteName,
        ...(from === undefined ? {} : { from }),
        ...(opened === undefined ? {} : { page: opened }),
      });
      const [start, around, menus] = await Promise.all([
        own.start(id),
        // A page is shown between its header and footer, and those with a page.
        isPart(id) ? own.page(plain.shown) : own.around(id, site.exhibitOf(id)),
        site.menuChoices(id, () => (only ? Promise.resolve([]) : readSecondaryMenus(siteId))),
        pictures.know(copy.page.elements),
        site.learn(copy.page, id),
      ]);
      const values: Values = {
        get pages() {
          return site.pages;
        },
        pictureUrl: (p) => pictures.url(p),
        pictureNote: (p) => pictures.note(p),
      };
      const exhibitOf = site.exhibitOf(id) ?? (id === "footer" ? from : undefined);
      if (exhibitOf !== undefined) setBuilding({ exhibitId: exhibitOf, only });
      // Each time one is opened the exhibit is read again: the builder changes it too.
      const show = (next: Partial<Forms>) => {
        setForms((was) => ({
          ...was,
          ...next,
          turn: was.details === undefined && was.window === undefined ? was.turn + 1 : was.turn,
        }));
      };
      const exhibit: ExhibitForms = {
        exhibitOnly: only,
        details: (into) => {
          show({ details: into });
          return () => {
            setForms((was) => without(was, "details"));
          };
        },
        open: (window) => {
          show({ window });
        },
        named: (say) => {
          named.current = say;
          return () => {
            named.current = undefined;
          };
        },
      };
      const elements = editorElements(copy.page.elements, values);
      const shown = start.look ?? look;
      const root = document.createElement("div");
      document.body.append(root);
      document.getElementById("root")?.setAttribute("hidden", "");
      const config = editorConfig({
        site,
        id,
        look: shown,
        advanced: lock.enabled,
        check: panelCheck(
          { colors: shown.colors, baseSize: start.baseSize ?? 16, advanced: lock.enabled },
          values,
        ),
        user: { id: me.userId, name: me.displayName },
        language: adminLanguage(),
        elements,
        menus,
        siteCss: canvasSiteCss(start.css, start.origin),
        plain,
        ...(exhibitOf === undefined ? {} : { exhibit }),
        around: {
          ...around,
          ...(around.css === undefined ? {} : { css: canvasSiteCss(around.css, start.origin) }),
        },
      });
      const host = blueprintHost({
        site,
        siteName,
        pictures,
        own,
        media: (request) =>
          new Promise((resolve) => {
            setAsked({ request, pictures, answer: resolve });
          }),
      });
      await openBlueprint(
        root,
        { ...config, viewPage: (which: string) => void viewPage(site, which) },
        host,
      );
    };
    open().catch((error: unknown) => {
      document.getElementById("root")?.removeAttribute("hidden");
      // Someone who may not change the site's design is told it isn't there: say who may.
      const notTheirs = error instanceof ApiError && error.status === 404;
      setProblem(notTheirs ? t("builder.not_allowed") : problemText(error));
    });
  }, [siteId, id, exhibitId, me]);

  // Going back in the browser leaves the editor: load that screen afresh.
  useEffect(() => {
    const leave = () => {
      window.location.reload();
    };
    window.addEventListener("popstate", leave);
    return () => {
      window.removeEventListener("popstate", leave);
    };
  }, []);

  if (problem !== undefined) {
    return (
      <>
        <h1 className={records.pageTitle}>{t("builder.title")}</h1>
        <Note tone="amber" alert>
          {problem}
        </Note>
        <p>
          <TextLink
            href={`/sites/${siteId}/design/${exhibitId === undefined ? "pages" : `exhibits/${exhibitId}`}`}
          >
            {t("builder.back_to_pages")}
          </TextLink>
        </p>
      </>
    );
  }
  return (
    <>
      <p role="status">{t("common.loading")}</p>
      {asked !== undefined && (
        <PicturePicker
          siteId={siteId}
          pictures={asked.pictures}
          title={asked.request.title}
          onDone={(picked) => {
            setAsked(undefined);
            asked.answer(picked === undefined ? [] : [picked]);
          }}
        />
      )}
      {building === undefined ||
      (forms.details === undefined && forms.window === undefined) ? null : (
        <Suspense fallback={null}>
          <Windows
            key={forms.turn}
            siteId={siteId}
            exhibitId={building.exhibitId}
            exhibitOnly={building.only}
            details={forms.details}
            window={forms.window}
            onNamed={sayName}
            onGone={() => {
              window.location.href = `/sites/${encodeURIComponent(siteId)}/design/exhibits`;
            }}
            onClose={(changed, exhibit) => {
              const { window: closed } = forms;
              setForms((was) => without(was, "window"));
              if (!changed || closed === undefined || !SHOWN_HERE.has(closed)) return;
              // The page that was open may have been taken out of the exhibit there.
              const still =
                pageId === undefined || [exhibit.coverPageId, ...exhibit.pageIds].includes(pageId);
              if (still) window.location.reload();
              else
                window.location.href = `/sites/${encodeURIComponent(siteId)}/design/pages/${encodeURIComponent(exhibit.coverPageId)}/builder`;
            }}
          />
        </Suspense>
      )}
    </>
  );
}
