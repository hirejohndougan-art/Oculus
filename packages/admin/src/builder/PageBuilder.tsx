/**
 * The page builder screen (T-131g, D-247, D-510): one of a site's pages as
 * sections, columns, boxes and widgets, at
 * `/sites/:siteId/design/pages/:pageId/builder`.
 *
 * - **Top bar:** back to Site Design › Pages, the page's title and address,
 *   Save draft (the site's design draft, D-149, with this page's layout
 *   changed and every other page as read) and Publish (the whole design
 *   draft, as Site Design's bar publishes it; the server's accessibility
 *   check, T-131e, refuses serious findings and asks about warnings).
 * - **Left panel:** Add (a section of 1 to 4 columns, a box, and the
 *   widgets) and Structure (the navigator: every element as a button, the
 *   keyboard's way to choose one).
 * - **Canvas:** the page drawn with the site's theme colours and each
 *   element's style; clicking an element chooses it.
 * - **Element panel:** Content, Style and Advanced tabs for the chosen
 *   element, Move up, Move down and Remove, and the server's problems with
 *   it after a save. Style offers only the theme's values (D-247: locked to
 *   the theme unless Advanced design is on; T-131r adds its custom values).
 *
 * A page still on the simple editor is shown with "Switch this page to the
 * builder" (core's `layoutFromBlocks`, which draws the same); nothing is
 * stored until Save draft. Every value is shown as text by React; the
 * server checks the whole pages document on every save.
 */
import "./words";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Autocomplete,
  Button as AriaButton,
  Dialog,
  Input,
  Menu,
  MenuItem,
  MenuTrigger,
  Modal,
  ModalOverlay,
  Popover,
  SearchField,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  CheckboxButton,
  CheckboxField,
  ToggleButton,
  ToggleButtonGroup,
  Tree,
  TreeItem,
  TreeItemContent,
  useDrag,
  useDragAndDrop,
  useDrop,
  type DropItem,
} from "react-aria-components";
import {
  BOX_FLOWS,
  DEVICES,
  MAX_COLUMNS,
  MAX_GRID_COLUMNS,
  SPACE_SCALE,
  SPACE_STEPS,
  SPAN_TOTAL,
  columnSpan,
  deviceOverrides,
  findNode,
  layoutFromBlocks,
  moveBy,
  onDevice,
  layoutIds,
  removeNode,
  resolvedStyle,
  updateNode,
  walkLayout,
  withStyleValue,
  type BoxFlow,
  type BoxNode,
  type ColumnNode,
  type Device,
  type LayoutNode,
  type PageLayout,
  type SectionNode,
  type SpaceStep,
  type StyleKey,
  type TreeEdit,
  type WidgetNode,
  type WidgetType,
} from "@oculus/core/builder";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settingsStyles from "../settings/Settings.module.css";
import { confirmationOf, issuesOf, type Confirmation } from "../settings/templateForm";
import {
  BlockFields,
  blockOf,
  blockRowOf,
  sitePagesKey,
  useSitePages,
  type BlockRow,
  type GlobalChoice,
} from "../sitedesign/PagesTab";
import {
  designDraftKey,
  siteThemeKey,
  useSiteDesignDraft,
  useSiteTheme,
} from "../sitedesign/SiteDesign";
import { reasonsAt } from "../sitedesign/links";
import type {
  PagesDraftView,
  SiteDesignDraft,
  SitePage,
  SitePageBlock,
  SitePages,
} from "../sitedesign/types";
import styles from "./Builder.module.css";
import { Library } from "./Library";
import { checkLayoutAccessibility } from "@oculus/core/builder-accessibility";
import { useAdvancedDesign } from "../sitesettings/AdvancedDesignSection";

/** One of the live accessibility check's findings. */
type AccessibilityNote = ReturnType<typeof checkLayoutAccessibility>[number];
import { OwnWidgetFields } from "./OwnWidgets";
import { ArtifactIcon } from "../icons/ArtifactIcon";
import { isArtifactIconId } from "../icons/artifact-icons";
import { richToText, textToRich, type RichBlock, type RichRun } from "./richtext";
import {
  ADDABLE_WIDGETS,
  DRAG_TYPE,
  customKind,
  readCustomValue,
  partLayoutFrom,
  OWN_WIDGETS,
  styleKeyName,
  buildShorthand,
  looksLikeShorthand,
  matches,
  shorthandNodes,
  PREVIEW_WIDTH,
  resizeColumnOn,
  widerDevice,
  withDeviceValue,
  withHidden,
  EMPTY_HISTORY,
  SHORTCUTS,
  clipboard,
  duplicateNode,
  pasteNode,
  recorded,
  redone,
  shortcutKeys,
  shortcutOf,
  undone,
  withStyle,
  type History,
  applyDrop,
  dragText,
  dropPlace,
  readDrag,
  type Dragged,
  STYLE_GROUPS,
  freshId,
  hiddenOn,
  newBox,
  newWidget,
  nodeCanvasStyle,
  nodeLabel,
  nodePath,
  placeChild,
  placeSection,
  spanTotal,
  tokenChoices,
  tokenLabel,
  widgetName,
  withColumnCount,
  withPageLayout,
  type CanvasTheme,
  type Placed,
} from "./model";

/** Sites › Design › Pages › one page in the builder. */
export function PageBuilder() {
  const { siteId = "", pageId = "" } = useParams();
  const theme = useSiteTheme(siteId);
  const allowed = theme.data !== undefined;
  const drafts = useSiteDesignDraft(allowed ? siteId : undefined);
  const pagesDraft = drafts.data?.draft.pages ?? null;
  const live = useSitePages(siteId, allowed && drafts.data !== undefined && pagesDraft === null);
  const back = (
    <TextLink href={`/sites/${siteId}/design/pages`}>{t("builder.back_to_pages")}</TextLink>
  );

  if (theme.error instanceof ApiError && theme.error.status === 404) {
    return (
      <>
        <h1 className={records.pageTitle}>{t("builder.title")}</h1>
        <Note tone="blue">{t("builder.not_allowed")}</Note>
      </>
    );
  }
  if (theme.error !== null) {
    return (
      <Note tone="amber" alert>
        {problemText(theme.error)}
      </Note>
    );
  }
  const pages = pagesDraft?.pages ?? live.data?.pages;
  const failed = drafts.error ?? live.error;
  if (pages === undefined || theme.data === undefined) {
    return failed === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(failed)}
      </Note>
    );
  }
  const page = pages.pages.find((p) => p.id === pageId);
  if (page === undefined) {
    return (
      <>
        <h1 className={records.pageTitle}>{t("builder.title")}</h1>
        <Note tone="amber">{t("builder.page_gone")}</Note>
        <p>{back}</p>
      </>
    );
  }
  // The theme being drafted, else the live one: the canvas shows what publishing would.
  const stored = theme.data.settings;
  const themeDraft = drafts.data?.draft.theme ?? null;
  const effective =
    themeDraft?.settings.effective ??
    (stored !== null && !("unreadableTheme" in stored) ? stored.effective : undefined);
  return (
    <PageTarget
      key={page.id}
      siteId={siteId}
      draft={pagesDraft}
      start={pages}
      page={page}
      theme={{ colors: effective?.colors ?? {} }}
      back={back}
    />
  );
}

/** What the builder screen builds: one of the site's pages, or its header or footer (T-131p). */
export interface BuilderTarget {
  readonly kind: "page" | "header" | "footer";
  readonly id: string;
  readonly title: string;
  readonly address: string;
  readonly layout: PageLayout | undefined;
  /** The simple editor's blocks, for "Switch to the builder". */
  readonly blocks: readonly unknown[];
}

/** A page in the builder: saved in the pages' draft with only its layout changed. */
function PageTarget(props: {
  readonly siteId: string;
  readonly draft: PagesDraftView | null;
  readonly start: SitePages;
  readonly page: SitePage;
  readonly theme: CanvasTheme;
  readonly back: ReactNode;
}) {
  const { siteId, page } = props;
  const queries = useQueryClient();
  /** The pages document and draft version the next save is based on. */
  const base = useRef<{ doc: SitePages; version: number | null }>({
    doc: props.start,
    version: props.draft?.version ?? null,
  });
  const [doc, setDoc] = useState(props.start);
  const pageIndex = doc.pages.findIndex((p) => p.id === page.id);
  return (
    <BuilderScreen
      siteId={siteId}
      theme={props.theme}
      back={props.back}
      target={{
        kind: "page",
        id: page.id,
        title: page.title,
        address: page.address,
        layout: page.layout,
        blocks: page.blocks,
      }}
      pages={doc.pages}
      globals={(doc.globals ?? []).map((g) => ({ id: g.id, name: g.name }))}
      errorPrefix={["pages", "pages", pageIndex, "layout"]}
      addable={ADDABLE_WIDGETS}
      saveLayout={async (next) => {
        const now = base.current;
        const reply = await api<{ pages: PagesDraftView }>(
          `/api/sites/${encodeURIComponent(siteId)}/design/pages`,
          {
            method: "PUT",
            body: withPageLayout(now.doc, page.id, next),
            ...(now.version === null ? { ifNoneMatch: true } : { ifMatch: now.version }),
          },
        );
        queries.setQueryData<{ draft: SiteDesignDraft }>(designDraftKey(siteId), (old) => ({
          draft: { theme: null, ...old?.draft, pages: reply.pages },
        }));
        base.current = { doc: reply.pages.pages, version: reply.pages.version };
        setDoc(reply.pages.pages);
      }}
      onPublished={() => {
        // The draft is now live: the next save starts a new draft from it.
        base.current = { doc: base.current.doc, version: null };
      }}
    />
  );
}

export function BuilderScreen(props: {
  readonly siteId: string;
  readonly theme: CanvasTheme;
  readonly back: ReactNode;
  readonly target: BuilderTarget;
  /** The site's pages (what links may go to) and global blocks. */
  readonly pages: readonly SitePage[];
  readonly globals: readonly GlobalChoice[];
  /** Where the layout is in the server's problems. */
  readonly errorPrefix: readonly (string | number)[];
  /** The widgets the Add panel offers here. */
  readonly addable: readonly WidgetType[];
  readonly saveLayout: (layout: PageLayout) => Promise<void>;
  readonly onPublished: () => void;
}) {
  const { siteId, target: page } = props;
  const queries = useQueryClient();
  const [layout, setLayout] = useState<PageLayout | undefined>(page.layout);
  const [selected, setSelected] = useState<string>();
  const [changed, setChanged] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [refusal, setRefusal] = useState<string>();
  const [warnings, setWarnings] = useState<Confirmation>();
  const [history, setHistory] = useState<History>(EMPTY_HISTORY);
  /** Bumped by Undo and Redo, so the element panel's fields read the layout again. */
  const [revision, setRevision] = useState(0);
  const [showKeys, setShowKeys] = useState(false);
  const [palette, setPalette] = useState(false);
  const [library, setLibrary] = useState(false);
  /** The device the canvas shows and the element panel's values are for (T-131j). */
  const [device, setDevice] = useState<Device>("desktop");
  /** Whether the site has Advanced design on (T-131f): custom values, as warnings (T-131r). */
  const advanced = useAdvancedDesign(siteId).data?.enabled === true;
  // The builder's accessibility check, live (T-131e, T-131r): the server runs it again at publish.
  const findings = useMemo(
    () =>
      layout === undefined
        ? []
        : checkLayoutAccessibility({
            layout,
            colors: props.theme.colors,
            baseSize: 16,
            advancedDesign: advanced,
            path: [],
            key: "",
            where: page.title,
          }),
    [layout, props.theme.colors, advanced, page.title],
  );
  const [menuFor, setMenuFor] = useState<string>();
  const menuAnchor = useRef<HTMLElement | null>(null);

  const save = useMutation({
    mutationFn: async (next: PageLayout) => {
      await props.saveLayout(next);
      setChanged(false);
    },
  });
  const publish = useMutation({
    mutationFn: async (confirm?: Confirmation["confirm"]) => {
      if (changed && layout !== undefined) await save.mutateAsync(layout);
      return api<{ published: string[] }>(
        `/api/sites/${encodeURIComponent(siteId)}/design/publish`,
        { body: confirm === undefined ? {} : { confirm } },
      );
    },
    onSuccess: async () => {
      setWarnings(undefined);
      setNotice(t("builder.published"));
      props.onPublished();
      await queries.invalidateQueries({ queryKey: designDraftKey(siteId) });
      await queries.invalidateQueries({ queryKey: sitePagesKey(siteId) });
      await queries.invalidateQueries({ queryKey: siteThemeKey(siteId) });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "confirmation_required") {
        const asked = confirmationOf(issuesOf(error.body));
        setWarnings(asked.confirm.length > 0 ? asked : undefined);
      } else {
        setWarnings(undefined);
      }
    },
  });
  const publishError =
    publish.error instanceof ApiError && publish.error.code === "confirmation_required"
      ? null
      : publish.error;
  const error = save.error ?? publishError;

  /**
   * Applies an edit, or says why it was refused. `key` names a step that
   * goes on (typing into one field), so Undo takes it back whole.
   */
  function apply(edit: TreeEdit | Placed, select?: string, key?: string) {
    if (!edit.ok) {
      setRefusal(edit.message === "" ? t("builder.problem.no_room") : edit.message);
      return;
    }
    setRefusal(undefined);
    setNotice(undefined);
    // The last save's problems name places on the page as it was: they go with any change.
    save.reset();
    if (layout !== undefined) setHistory((old) => recorded(old, layout, key));
    setLayout(edit.layout);
    setChanged(true);
    if ("selected" in edit) setSelected(edit.selected);
    else if (select !== undefined) setSelected(select);
  }

  /** Undo or Redo: the layout before or after, the choice kept when that element is there. */
  function travel(step: { history: History; layout: PageLayout } | undefined) {
    if (step === undefined) return;
    setHistory(step.history);
    setLayout(step.layout);
    setChanged(true);
    setRevision((n) => n + 1);
    save.reset();
    if (selected !== undefined && findNode(step.layout, selected) === undefined) {
      setSelected(undefined);
    }
  }

  /** The builder's actions, from the shortcuts, the right-click menu and the element panel's menu. */
  function act(action: string) {
    if (layout === undefined) return;
    const say = (words: string) => {
      setRefusal(undefined);
      setNotice(words);
    };
    const refuse = (words: string) => {
      setRefusal(words);
    };
    const node = selected === undefined ? undefined : findNode(layout, selected)?.node;
    switch (action) {
      case "undo":
        travel(undone(history, layout));
        return;
      case "redo":
        travel(redone(history, layout));
        return;
      case "save":
        save.mutate(layout, {
          onSuccess: () => {
            setNotice(t("builder.saved"));
          },
        });
        return;
      case "help":
        setShowKeys((old) => !old);
        return;
      case "palette":
        setPalette(true);
        return;
      case "library":
        if (page.kind === "page") setLibrary(true);
        return;
      case "paste":
        if (clipboard.node === undefined) refuse(t("builder.problem.nothing_copied"));
        else apply(pasteNode(layout, clipboard.node, selected));
        return;
    }
    if (node === undefined) {
      refuse(t("builder.problem.choose_first"));
      return;
    }
    switch (action) {
      case "copy":
        clipboard.node = node;
        say(t("builder.copied", { name: nodeLabel(node) }));
        return;
      case "duplicate":
        apply(duplicateNode(layout, node.id));
        return;
      case "copy_style":
        clipboard.style = node.style ?? null;
        say(t("builder.style_copied", { name: nodeLabel(node) }));
        return;
      case "paste_style":
        if (clipboard.style === undefined) refuse(t("builder.problem.no_style_copied"));
        else apply(withStyle(layout, node.id, clipboard.style ?? undefined));
        return;
      case "remove": {
        const parent = findNode(layout, node.id)?.parent?.id;
        const removed = removeNode(layout, node.id);
        apply(removed);
        if (removed.ok) setSelected(parent);
        return;
      }
      case "move_up":
        apply(moveBy(layout, node.id, -1));
        return;
      case "move_down":
        apply(moveBy(layout, node.id, 1));
        return;
    }
  }

  /** The shortcuts, wherever the focus is in the builder, except while typing in a field. */
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const action = shortcutOf(event);
    if (action === undefined) return;
    const target = event.target as HTMLElement;
    const typing = target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
    if (typing && action !== "save" && action !== "palette") return;
    event.preventDefault();
    act(action);
  }

  const title = page.title.trim() === "" ? t("builder.untitled") : page.title;

  if (layout === undefined) {
    return (
      <>
        <h1 className={records.pageTitle}>{t("builder.title_page", { title })}</h1>
        <section className={records.panel} aria-labelledby="builder-switch">
          <h2 id="builder-switch" className={records.sectionTitle}>
            {page.kind === "page" ? t("builder.switch.title") : t("builder.hf.switch_title")}
          </h2>
          <p>{page.kind === "page" ? t("builder.switch.lead") : t("builder.hf.switch_lead")}</p>
          <div className={records.actions}>
            <Button
              variant="primary"
              onPress={() => {
                setLayout(
                  page.kind === "page"
                    ? layoutFromBlocks(
                        page.blocks as Parameters<typeof layoutFromBlocks>[0],
                        (taken) => freshId(taken),
                      )
                    : partLayoutFrom(
                        page.kind,
                        page.blocks as readonly Readonly<Record<string, unknown>>[],
                      ),
                );
                setHistory(EMPTY_HISTORY);
                setChanged(true);
              }}
            >
              {page.kind === "page" ? t("builder.switch.do") : t("builder.hf.switch_do")}
            </Button>
          </div>
          <p>{props.back}</p>
        </section>
      </>
    );
  }

  const found = selected === undefined ? undefined : findNode(layout, selected);
  const chosen = found?.node;
  const at = (path: readonly (string | number)[]) =>
    reasonsAt(save.error, [...props.errorPrefix, ...path]);

  return (
    // The shortcuts listen here; every one is also a button or a menu item.
    <div className={styles.builder} onKeyDown={onKeyDown}>
      <header className={styles.topBar}>
        <div className={styles.topTitle}>
          {props.back}
          <h1 className={styles.pageName}>{title}</h1>
          <span className={styles.address}>{page.address}</span>
        </div>
        <div className={styles.topActions}>
          <ToggleButtonGroup
            aria-label={t("builder.device.label")}
            className={styles.devices}
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={[device]}
            onSelectionChange={(keys) => {
              const [next] = [...keys].map(String);
              if (next === "desktop" || next === "tablet" || next === "phone") setDevice(next);
            }}
          >
            {DEVICES.map((d) => (
              <ToggleButton key={d} id={d} className={styles.deviceButton}>
                {t(`builder.device.${d}`)}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <span className={styles.status} aria-live="polite">
            {changed ? t("builder.unsaved") : ""}
          </span>
          <Button
            variant="secondary"
            isDisabled={history.past.length === 0}
            onPress={() => {
              act("undo");
            }}
          >
            {t("builder.action.undo")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={history.future.length === 0}
            onPress={() => {
              act("redo");
            }}
          >
            {t("builder.action.redo")}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              setPalette(true);
            }}
          >
            {t("builder.palette.button")}
          </Button>
          <Button
            variant="secondary"
            expanded={showKeys}
            onPress={() => {
              setShowKeys((old) => !old);
            }}
          >
            {t("builder.shortcuts.button")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={save.isPending || publish.isPending}
            onPress={() => {
              setNotice(undefined);
              save.mutate(layout, {
                onSuccess: () => {
                  setNotice(t("builder.saved"));
                },
              });
            }}
          >
            {t("builder.save_draft")}
          </Button>
          <Button
            variant="primary"
            isDisabled={save.isPending || publish.isPending}
            onPress={() => {
              setNotice(undefined);
              publish.mutate(undefined);
            }}
          >
            {t("builder.publish")}
          </Button>
        </div>
      </header>
      <div aria-live="polite">
        {notice === undefined ? null : <Note tone="green">{notice}</Note>}
        {refusal === undefined ? null : <Note tone="amber">{refusal}</Note>}
      </div>
      {warnings === undefined ? null : (
        <div role="alert" className={styles.warnings}>
          <Note tone="amber">
            {t("builder.publish_warnings")}
            <ul className={records.issues}>
              {warnings.messages.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </Note>
          <div className={records.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                setWarnings(undefined);
                publish.reset();
              }}
            >
              {t("builder.fix_first")}
            </Button>
            <Button
              variant="primary"
              isDisabled={publish.isPending}
              onPress={() => {
                publish.mutate(warnings.confirm);
              }}
            >
              {t("builder.publish_anyway")}
            </Button>
          </div>
        </div>
      )}
      <Problems error={error} />
      {showKeys ? <ShortcutHelp /> : null}
      {library ? (
        <Library
          siteId={siteId}
          layout={layout}
          pageTitle={title}
          selected={selected}
          onInsert={apply}
          onClose={() => {
            setLibrary(false);
          }}
        />
      ) : null}
      {palette ? (
        <CommandPalette
          layout={layout}
          siteId={siteId}
          pageId={page.kind === "page" ? page.id : ""}
          pages={page.kind === "page" ? props.pages : []}
          addable={props.addable}
          changed={changed}
          selected={selected}
          onClose={() => {
            setPalette(false);
          }}
          onAct={act}
          onEdit={apply}
          onSelect={setSelected}
          onDevice={setDevice}
        />
      ) : null}
      <p className={records.meta}>{t("builder.publish_help")}</p>
      <div className={styles.panes}>
        <LeftPanel
          onLibrary={
            page.kind === "page"
              ? () => {
                  setLibrary(true);
                }
              : undefined
          }
          addable={props.addable}
          layout={layout}
          selected={selected}
          problemsAt={at}
          onSelect={setSelected}
          onAdd={apply}
        />
        <Canvas
          layout={layout}
          device={device}
          theme={props.theme}
          selected={selected}
          onSelect={setSelected}
          onEdit={apply}
          onMenu={(id, element) => {
            setSelected(id);
            menuAnchor.current = element;
            setMenuFor(id);
          }}
        />
        {menuFor === undefined ? null : (
          <Popover
            triggerRef={menuAnchor}
            isOpen
            placement="bottom start"
            onOpenChange={(open) => {
              if (!open) setMenuFor(undefined);
            }}
            className={styles.menuPopover}
          >
            <ActionMenu
              onAction={(action) => {
                setMenuFor(undefined);
                act(action);
              }}
            />
          </Popover>
        )}
        <aside className={styles.elementPanel} aria-labelledby="builder-element">
          {chosen === undefined ? (
            <>
              <h2 id="builder-element" className={styles.panelTitle}>
                {t("builder.element.none_title")}
              </h2>
              <p className={records.meta}>{t("builder.element.none")}</p>
            </>
          ) : (
            <ElementPanel
              key={`${chosen.id}-${String(revision)}`}
              onAction={act}
              device={device}
              advanced={advanced}
              findings={findings}
              siteId={siteId}
              layout={layout}
              node={chosen}
              pages={props.pages}
              globals={props.globals}
              problems={at(nodePath(layout, chosen.id) ?? [])}
              onEdit={apply}
              onRemoved={() => {
                setSelected(found?.parent?.id);
              }}
            />
          )}
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- left panel

function LeftPanel(props: {
  /** Opens the library; left out where it isn't offered (a header or footer). */
  readonly onLibrary: (() => void) | undefined;
  readonly addable: readonly WidgetType[];
  readonly layout: PageLayout;
  readonly selected: string | undefined;
  readonly problemsAt: (path: readonly (string | number)[]) => string[];
  readonly onSelect: (id: string) => void;
  readonly onAdd: (edit: Placed) => void;
}) {
  const { layout, selected } = props;
  return (
    <nav className={styles.leftPanel} aria-label={t("builder.left.label")}>
      <h2 className={styles.panelTitle}>{t("builder.add.title")}</h2>
      <p className={records.meta}>{t("builder.add.help")}</p>
      {props.onLibrary === undefined ? null : (
        <Button variant="secondary" onPress={props.onLibrary}>
          {t("builder.library.button")}
        </Button>
      )}
      <ul className={styles.addGroup} aria-label={t("builder.add.sections")}>
        {Array.from({ length: MAX_COLUMNS }, (_, i) => i + 1).map((n) => (
          <AddItem
            key={n}
            dragged={{ kind: "section", columns: n }}
            name={t("builder.add.section", { count: n })}
            label={t("builder.add.section", { count: n })}
            onPress={() => {
              props.onAdd(placeSection(layout, selected, n));
            }}
          />
        ))}
        <AddItem
          dragged={{ kind: "box" }}
          name={t("builder.add.box")}
          label={t("builder.add.box_label")}
          onPress={() => {
            props.onAdd(placeChild(layout, selected, (taken) => newBox(taken)));
          }}
        />
      </ul>
      <ul className={styles.widgetList} aria-label={t("builder.add.widgets")}>
        {props.addable.map((widget) => (
          <AddItem
            key={widget}
            dragged={{ kind: "widget", widget }}
            name={widgetName(widget)}
            label={t("builder.add.widget_label", { name: widgetName(widget) })}
            onPress={() => {
              props.onAdd(placeChild(layout, selected, (taken) => newWidget(widget, taken)));
            }}
          />
        ))}
      </ul>
      <h2 className={styles.panelTitle} id="builder-structure">
        {t("builder.structure.title")}
      </h2>
      <p className={records.meta}>{t("builder.structure.help")}</p>
      {layout.sections.length === 0 ? (
        <p className={records.meta}>{t("builder.structure.empty")}</p>
      ) : (
        <Structure {...props} />
      )}
    </nav>
  );
}

/**
 * One thing the Add panel offers: pressed (or Enter), it is added after the
 * chosen element; dragged with the pointer, it goes where it is dropped.
 * The keyboard's way to put it elsewhere is to add it, then move it.
 */
function AddItem(props: {
  readonly dragged: Dragged;
  readonly name: string;
  readonly label: string;
  readonly onPress: () => void;
}) {
  const { dragProps } = useDrag({
    getItems: () => [{ [DRAG_TYPE]: dragText(props.dragged), "text/plain": props.name }],
    getAllowedDropOperations: () => ["copy"],
    hasDragButton: true,
  });
  return (
    <li {...dragProps}>
      <AriaButton className={styles.widgetButton} aria-label={props.label} onPress={props.onPress}>
        {props.name}
      </AriaButton>
    </li>
  );
}

/** Calls `then` with a drop's builder drag once it is read (a drop that carries none is ignored). */
function whenDropped(items: readonly DropItem[], then: (dragged: Dragged) => void): void {
  void droppedDrag(items).then((dragged) => {
    if (dragged !== undefined) then(dragged);
  });
}

/** Reads a drop's builder drag, if it carries one. */
async function droppedDrag(items: readonly DropItem[]): Promise<Dragged | undefined> {
  for (const item of items) {
    if (item.kind === "text" && item.types.has(DRAG_TYPE)) {
      return readDrag(await item.getText(DRAG_TYPE));
    }
  }
  return undefined;
}

/**
 * The structure navigator (T-131h): the page's elements as a tree. Choosing
 * one opens it in the element panel; its drag handle moves it before, after
 * or into another element, by pointer or by keyboard (Enter on the handle,
 * arrow keys to the place, Enter to drop: React Aria's drag and drop), and
 * Add panel items can be dropped onto it.
 */
function Structure(props: {
  readonly layout: PageLayout;
  readonly selected: string | undefined;
  readonly problemsAt: (path: readonly (string | number)[]) => string[];
  readonly onSelect: (id: string) => void;
  readonly onAdd: (edit: Placed) => void;
}) {
  const { layout } = props;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const dragging = useRef<string | undefined>(undefined);
  const containers: string[] = [];
  walkLayout(layout, (node) => {
    if (node.kind !== "widget" && node.children.length > 0 && !collapsed.has(node.id)) {
      containers.push(node.id);
    }
  });
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) =>
      [...keys].map((key) => ({
        [DRAG_TYPE]: dragText({ kind: "node", id: String(key) }),
        "text/plain": labelOf(layout, String(key)),
      })),
    acceptedDragTypes: [DRAG_TYPE],
    onDragStart: (event) => {
      dragging.current = [...event.keys].map(String)[0];
    },
    onDragEnd: () => {
      dragging.current = undefined;
    },
    getDropOperation: (target) => {
      const id = dragging.current;
      if (id === undefined) return "copy";
      const kind = findNode(layout, id)?.node.kind;
      if (kind === undefined || target.type === "root") return "cancel";
      return dropPlace(layout, kind, String(target.key), target.dropPosition) === undefined
        ? "cancel"
        : "move";
    },
    onMove: (event) => {
      const [id] = [...event.keys].map(String);
      if (id === undefined) return;
      props.onAdd(
        applyDrop(
          layout,
          { kind: "node", id },
          String(event.target.key),
          event.target.dropPosition,
        ),
      );
    },
    onInsert: (event) => {
      whenDropped(event.items, (dragged) => {
        props.onAdd(
          applyDrop(layout, dragged, String(event.target.key), event.target.dropPosition),
        );
      });
    },
    onItemDrop: (event) => {
      whenDropped(event.items, (dragged) => {
        props.onAdd(applyDrop(layout, dragged, String(event.target.key), "on"));
      });
    },
    onRootDrop: (event) => {
      whenDropped(event.items, (dragged) => {
        props.onAdd(applyDrop(layout, dragged, null, "on"));
      });
    },
  });
  return (
    <Tree
      aria-labelledby="builder-structure"
      className={styles.tree}
      selectionMode="single"
      disallowEmptySelection={false}
      selectedKeys={props.selected === undefined ? [] : [props.selected]}
      onSelectionChange={(keys) => {
        const [first] = keys === "all" ? [] : [...keys];
        if (first !== undefined) props.onSelect(String(first));
      }}
      expandedKeys={containers}
      onExpandedChange={(keys) => {
        const open = new Set([...keys].map(String));
        const shut = new Set<string>();
        walkLayout(layout, (node) => {
          if (node.kind !== "widget" && !open.has(node.id)) shut.add(node.id);
        });
        setCollapsed(shut);
      }}
      dragAndDropHooks={dragAndDropHooks}
    >
      {layout.sections.map((s, i) => (
        <StructureItem key={s.id} node={s} path={["sections", i]} problemsAt={props.problemsAt} />
      ))}
    </Tree>
  );
}

function labelOf(layout: PageLayout, id: string): string {
  const node = findNode(layout, id)?.node;
  return node === undefined ? id : nodeLabel(node);
}

function StructureItem(props: {
  readonly node: LayoutNode;
  readonly path: readonly (string | number)[];
  readonly problemsAt: (path: readonly (string | number)[]) => string[];
}) {
  const { node } = props;
  const label = nodeLabel(node);
  const problems = props.problemsAt(props.path).length;
  return (
    <TreeItem id={node.id} textValue={label} className={styles.treeItem}>
      <TreeItemContent>
        {({ hasChildItems, isExpanded }) => (
          <div className={styles.treeRow}>
            <AriaButton
              slot="drag"
              className={styles.dragHandle}
              aria-label={t("builder.structure.drag", { name: label })}
            >
              ≡
            </AriaButton>
            {hasChildItems ? (
              <AriaButton slot="chevron" className={styles.chevron}>
                {isExpanded ? "▾" : "▸"}
              </AriaButton>
            ) : (
              <span className={styles.chevron} />
            )}
            <span className={styles.treeLabel}>{label}</span>
            {problems === 0 ? null : (
              <span className={styles.treeProblem}>{t("builder.structure.problems")}</span>
            )}
          </div>
        )}
      </TreeItemContent>
      {node.kind === "widget"
        ? null
        : node.children.map((child, i) => (
            <StructureItem
              key={child.id}
              node={child}
              path={[...props.path, "children", i]}
              problemsAt={props.problemsAt}
            />
          ))}
    </TreeItem>
  );
}

// ---------------------------------------------------------------- canvas

interface CanvasProps {
  readonly layout: PageLayout;
  readonly device: Device;
  readonly theme: CanvasTheme;
  readonly selected: string | undefined;
  readonly onSelect: (id: string) => void;
  readonly onEdit: (edit: TreeEdit | Placed) => void;
  /** The right-click menu for an element, shown by it. */
  readonly onMenu: (id: string, element: HTMLElement) => void;
}

function Canvas(props: CanvasProps) {
  const { theme } = props;
  const page = theme.colors.page;
  const text = theme.colors.text;
  const ref = useRef<HTMLElement>(null);
  // Dropped on the page itself (not on an element): a section at the end, or a widget in the last one.
  const { dropProps, isDropTarget } = useDrop({
    ref,
    getDropOperation: (types) => (types.has(DRAG_TYPE) ? "move" : "cancel"),
    onDrop: (event) => {
      whenDropped(event.items, (dragged) => {
        const last = props.layout.sections.at(-1);
        props.onEdit(
          dragged.kind === "section" || isSection(props.layout, dragged)
            ? applyDrop(props.layout, dragged, null, "on")
            : applyDrop(props.layout, dragged, last?.id ?? null, "on"),
        );
      });
    },
  });
  const width = PREVIEW_WIDTH[props.device];
  return (
    <section
      {...dropProps}
      ref={ref}
      className={`${styles.canvas} ${isDropTarget ? styles.dropping : ""}`}
      aria-label={t("builder.canvas.label_device", { device: t(`builder.device.${props.device}`) })}
      data-device={props.device}
      style={{
        ...(page === undefined ? {} : { backgroundColor: page }),
        ...(text === undefined ? {} : { color: text }),
        ...(width === undefined ? {} : { maxWidth: width, marginInline: "auto", width: "100%" }),
      }}
    >
      {props.layout.sections.length === 0 ? (
        <p className={styles.canvasEmpty}>{t("builder.canvas.empty_page")}</p>
      ) : (
        props.layout.sections.map((s) => <CanvasNode key={s.id} {...props} node={s} />)
      )}
    </section>
  );
}

/** Two sets of element props, handlers of the same name both called (drag and drop on one element). */
function mergeHandlers<A extends object, B extends object>(a: A, b: B): A & B {
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) };
  for (const [key, value] of Object.entries(b)) {
    const before = out[key];
    out[key] =
      typeof before === "function" && typeof value === "function"
        ? (...args: unknown[]) => {
            (before as (...x: unknown[]) => void)(...args);
            (value as (...x: unknown[]) => void)(...args);
          }
        : value;
  }
  return out as A & B;
}

function isSection(layout: PageLayout, dragged: Dragged): boolean {
  return dragged.kind === "node" && layout.sections.some((s) => s.id === dragged.id);
}

function CanvasNode(props: CanvasProps & { readonly node: LayoutNode }) {
  const { node, theme, layout } = props;
  const ref = useRef<HTMLDivElement>(null);
  const current = props.selected === node.id;
  // Pointer drags only on the canvas: the structure's drag handles are the keyboard's way (T-131h).
  const { dragProps, isDragging } = useDrag({
    getItems: () => [
      { [DRAG_TYPE]: dragText({ kind: "node", id: node.id }), "text/plain": nodeLabel(node) },
    ],
    getAllowedDropOperations: () => ["move"],
    hasDragButton: true,
    isDisabled: node.kind === "column",
  });
  const { dropProps, isDropTarget } = useDrop({
    ref,
    getDropOperation: (types) => (types.has(DRAG_TYPE) ? "move" : "cancel"),
    onDrop: (event) => {
      whenDropped(event.items, (dragged) => {
        if (dragged.kind === "node" && dragged.id === node.id) return;
        props.onEdit(applyDrop(layout, dragged, node.id, node.kind === "widget" ? "after" : "on"));
      });
    },
  });
  const className = [
    styles.node,
    styles[node.kind],
    current ? styles.current : "",
    hiddenOn(node, props.device) ? styles.hidden : "",
    isDropTarget ? styles.dropping : "",
    isDragging ? styles.dragging : "",
  ].join(" ");
  const layoutStyle =
    node.kind === "column"
      ? { gridColumn: `span ${String(columnSpan(node, props.device))}` }
      : node.kind === "box"
        ? boxStyle(node, props.device)
        : {};
  const choose = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    props.onSelect(node.id);
  };
  return (
    // The structure navigator is the keyboard's way to choose and move an element; here the pointer's.
    <div
      {...mergeHandlers(dragProps, dropProps)}
      ref={ref}
      className={className}
      data-label={nodeLabel(node)}
      style={{ ...nodeCanvasStyle(node, props.device, theme), ...layoutStyle }}
      onClick={choose}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        props.onMenu(node.id, event.currentTarget);
      }}
    >
      {node.kind === "widget" ? (
        <WidgetPreview node={node} />
      ) : node.children.length === 0 ? (
        <p className={styles.canvasEmpty}>
          {node.kind === "section" ? t("builder.canvas.empty_section") : t("builder.canvas.empty")}
        </p>
      ) : (
        node.children.map((child) => <CanvasNode key={child.id} {...props} node={child} />)
      )}
      {node.kind === "column" ? <ResizeHandle column={node} {...props} /> : null}
    </div>
  );
}

/**
 * The edge a column is made wider or narrower by, a twelfth at a time, with
 * the pointer; the column's Content tab has Wider and Narrower buttons for
 * the keyboard.
 */
function ResizeHandle(props: CanvasProps & { readonly column: ColumnNode }) {
  const start = useRef<{ x: number; twelfth: number; steps: number } | undefined>(undefined);
  const { layout, column } = props;
  return (
    <span
      className={styles.resize}
      aria-hidden="true"
      onMouseDown={(event) => {
        // No text selection and no drag of the section from here.
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const row = event.currentTarget.parentElement?.parentElement;
        const width = row?.getBoundingClientRect().width ?? 0;
        if (width <= 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = { x: event.clientX, twelfth: width / SPAN_TOTAL, steps: 0 };
      }}
      onPointerMove={(event) => {
        const s = start.current;
        if (s === undefined) return;
        const steps = Math.round((event.clientX - s.x) / s.twelfth);
        if (steps === s.steps) return;
        const by = steps > s.steps ? 1 : -1;
        const edit = resizeColumnOn(layout, column.id, by, props.device);
        if (edit.ok) {
          start.current = { ...s, steps: s.steps + by };
          props.onEdit(edit);
        }
      }}
      onPointerUp={() => {
        start.current = undefined;
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
    />
  );
}

function boxStyle(node: BoxNode, device: Device) {
  const flow: BoxFlow = onDevice(node.flow, device);
  const gap = node.gap === undefined ? "0.75rem" : `${String(spaceRem(node.gap))}rem`;
  if (flow === "grid") {
    const columns = node.gridColumns === undefined ? 2 : onDevice(node.gridColumns, device);
    return {
      display: "grid",
      gridTemplateColumns: `repeat(${String(columns)}, minmax(0, 1fr))`,
      gap,
    };
  }
  return {
    display: "flex",
    flexDirection: flow,
    flexWrap: node.wrap === true ? ("wrap" as const) : ("nowrap" as const),
    gap,
  };
}

const spaceRem = (step: SpaceStep) => SPACE_SCALE[step];

/** A widget as text on the canvas (what it shows, never markup). */
function WidgetPreview(props: { readonly node: WidgetNode }) {
  const { node } = props;
  const s = node.settings;
  const textOf = (v: unknown) => (typeof v === "string" ? v : "");
  const countOf = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isInteger(v) ? Math.min(Math.max(v, 1), 12) : fallback;
  const empty = <span className={styles.placeholder}>{t("builder.canvas.no_words")}</span>;
  const heading = textOf(s.heading);
  const titled = (body: ReactNode) => (
    <div className={styles.widgetBox}>
      <span className={styles.widgetKind}>
        {heading === "" ? widgetName(node.widget) : heading}
      </span>
      {body}
    </div>
  );
  const tiles = (n: number) => (
    <div className={styles.tiles} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={styles.tile} />
      ))}
    </div>
  );
  switch (node.widget) {
    case "heading": {
      const words = textOf(s.text);
      return (
        <p className={s.level === 3 ? styles.headingSmall : styles.heading}>
          {words.trim() === "" ? empty : words}
        </p>
      );
    }
    case "text": {
      const paragraphs = Array.isArray(s.paragraphs) ? s.paragraphs.map(textOf) : [];
      if (paragraphs.every((p) => p.trim() === "")) return <p>{empty}</p>;
      return (
        <>
          {paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </>
      );
    }
    case "richtext": {
      const blocks = Array.isArray(s.content) ? (s.content as readonly RichBlock[]) : [];
      return (
        <>
          {blocks.map((block, i) =>
            block.type === "paragraph" ? (
              <p key={i}>
                <Runs runs={block.runs} />
              </p>
            ) : block.ordered ? (
              <ol key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Runs runs={item} />
                  </li>
                ))}
              </ol>
            ) : (
              <ul key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>
                    <Runs runs={item} />
                  </li>
                ))}
              </ul>
            ),
          )}
        </>
      );
    }
    case "links": {
      const items = Array.isArray(s.items) ? s.items : [];
      return (
        <ul className={styles.links}>
          {items.map((item, i) => (
            <li key={i} className={styles.fakeLink}>
              {textOf((item as Record<string, unknown> | null)?.label) ||
                t("builder.canvas.no_words")}
            </li>
          ))}
        </ul>
      );
    }
    case "image":
    case "media":
    case "featured":
    case "postcard": {
      const description = textOf(s.description);
      const caption = textOf(s.caption) || textOf(s.message);
      return (
        <figure className={styles.figure}>
          <span className={styles.picture}>
            {description === "" ? t("builder.canvas.no_picture") : description}
          </span>
          {caption === "" ? null : <figcaption>{caption}</figcaption>}
        </figure>
      );
    }
    case "search":
      return (
        <div className={styles.fakeSearch}>
          <span>{textOf(s.label) || t("builder.canvas.search")}</span>
        </div>
      );
    case "items":
    case "recent":
    case "departures":
    case "random":
      return titled(tiles(countOf(s.count, 6)));
    case "filmstrip":
      return titled(tiles(Array.isArray(s.frames) ? Math.min(s.frames.length, 12) || 1 : 3));
    case "map":
      return titled(
        <span className={styles.picture}>
          {t("builder.canvas.places", { count: Array.isArray(s.places) ? s.places.length : 0 })}
        </span>,
      );
    case "form":
      return titled(
        <>
          {textOf(s.intro) === "" ? null : <span>{textOf(s.intro)}</span>}
          <span className={styles.fakeSearch}>
            {t(`builder.canvas.form_${textOf(s.kind) || "contact"}`)}
          </span>
        </>,
      );
    case "logo":
      return <p className={styles.headingSmall}>{t("builder.widget.logo")}</p>;
    case "menu":
      return (
        <p className={styles.fakeLink}>
          {t("builder.canvas.menu", {
            name: s.menu === "footer" ? t("builder.hf.menu_footer") : t("builder.hf.menu_main"),
          })}
        </p>
      );
    case "sitesearch":
      return (
        <div className={styles.fakeSearch}>
          <span>{textOf(s.label) || t("builder.canvas.site_search")}</span>
        </div>
      );
    case "button":
      return (
        <p>
          <span className={s.look === "secondary" ? styles.fakeButtonSecondary : styles.fakeButton}>
            {textOf(s.label) || t("builder.canvas.no_words")}
          </span>
        </p>
      );
    case "spacer":
      return <div className={styles.spacer} aria-hidden="true" />;
    case "divider":
      return <hr className={styles.divider} />;
    case "gallery": {
      const items = Array.isArray(s.items) ? (s.items as Record<string, unknown>[]) : [];
      return titled(
        <div className={styles.tiles}>
          {items.map((item, i) => (
            <span key={i} className={styles.picture}>
              {textOf(item.description) || t("builder.canvas.no_picture")}
            </span>
          ))}
        </div>,
      );
    }
    case "video":
      return titled(
        <span className={styles.picture}>
          {t("builder.canvas.video", { title: textOf(s.title) || t("builder.canvas.no_words") })}
        </span>,
      );
    case "accordion":
    case "tabs": {
      const items = Array.isArray(s.items) ? (s.items as Record<string, unknown>[]) : [];
      return (
        <div className={node.widget === "tabs" ? styles.fakeTabs : styles.fakeAccordion}>
          {items.map((item, i) => (
            <span key={i} className={styles.fakePanel}>
              {textOf(item.title) || t("builder.canvas.no_words")}
            </span>
          ))}
        </div>
      );
    }
    case "icons": {
      const items = Array.isArray(s.items) ? (s.items as Record<string, unknown>[]) : [];
      return (
        <ul className={styles.iconLines}>
          {items.map((item, i) => (
            <li key={i}>
              {isArtifactIconId(textOf(item.icon)) ? (
                <ArtifactIcon id={textOf(item.icon)} size={32} />
              ) : null}
              <span>{textOf(item.text) || t("builder.canvas.no_words")}</span>
            </li>
          ))}
        </ul>
      );
    }
    case "hero": {
      const picture = (s.picture ?? {}) as Record<string, unknown>;
      return (
        <div className={styles.fakeHero}>
          <span className={styles.picture}>
            {textOf(picture.description) || t("builder.canvas.no_picture")}
          </span>
          <span className={styles.heroWords}>
            <strong>{textOf(s.heading) || t("builder.canvas.no_words")}</strong>
            {textOf(s.text) === "" ? null : <span>{textOf(s.text)}</span>}
          </span>
        </div>
      );
    }
    default:
      return titled(null);
  }
}

/** Formatted text's runs on the canvas: bold, italic and links drawn as such, every word as text. */
function Runs(props: { readonly runs: readonly RichRun[] }) {
  return (
    <>
      {props.runs.map((run, i) => {
        let words: ReactNode = run.text;
        if (run.italic === true) words = <em>{words}</em>;
        if (run.bold === true) words = <strong>{words}</strong>;
        if (run.link !== undefined) words = <span className={styles.fakeLink}>{words}</span>;
        return <span key={i}>{words}</span>;
      })}
    </>
  );
}

// ---------------------------------------------------------------- actions (T-131i)

/** The actions on the chosen element, as the right-click menu and the element panel's menu list them. */
const MENU_ACTIONS = [
  "copy",
  "paste",
  "duplicate",
  "copy_style",
  "paste_style",
  "move_up",
  "move_down",
  "remove",
] as const;

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

function keysFor(action: string): string | undefined {
  const shortcut = SHORTCUTS.find((s) => s.action === action);
  return shortcut === undefined ? undefined : shortcutKeys(shortcut.keys, IS_MAC);
}

function ActionMenu(props: { readonly onAction: (action: string) => void }) {
  return (
    <Menu
      aria-label={t("builder.menu.label")}
      className={styles.menu}
      onAction={(key) => {
        props.onAction(String(key));
      }}
    >
      {MENU_ACTIONS.map((action) => (
        <MenuItem
          key={action}
          id={action}
          textValue={t(`builder.action.${action}`)}
          className={styles.menuItem}
        >
          <span>{t(`builder.action.${action}`)}</span>
          <kbd className={styles.keys}>{keysFor(action)}</kbd>
        </MenuItem>
      ))}
    </Menu>
  );
}

/** The keyboard shortcuts, listed (the shortcut Shift+? shows and hides it). */
function ShortcutHelp() {
  return (
    <section className={styles.shortcuts} aria-labelledby="builder-shortcuts">
      <h2 id="builder-shortcuts" className={styles.panelTitle}>
        {t("builder.shortcuts.title")}
      </h2>
      <p className={records.meta}>{t("builder.shortcuts.help")}</p>
      <dl className={styles.shortcutList}>
        {SHORTCUTS.map((s) => (
          <div key={s.keys}>
            <dt>
              <kbd className={styles.keys}>{shortcutKeys(s.keys, IS_MAC)}</kbd>
            </dt>
            <dd>{t(`builder.action.${s.action}`)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ---------------------------------------------------------------- command palette (T-131k)

interface Command {
  readonly id: string;
  readonly text: string;
  readonly group: string;
  readonly run: () => void;
}

/**
 * Ctrl or ⌘+K: one search box over the builder's commands, the widgets to
 * add, the elements on the page and the site's other pages; typing a
 * structure shorthand (`section > heading + text*2`) offers "Build this".
 */
function CommandPalette(props: {
  readonly layout: PageLayout;
  readonly siteId: string;
  readonly pageId: string;
  readonly pages: readonly SitePage[];
  readonly addable: readonly WidgetType[];
  readonly changed: boolean;
  readonly onClose: () => void;
  readonly onAct: (action: string) => void;
  readonly onEdit: (edit: Placed) => void;
  readonly onSelect: (id: string) => void;
  readonly onDevice: (device: Device) => void;
  readonly selected: string | undefined;
}) {
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const { layout, selected } = props;
  const all: Command[] = [];
  const shorthand = looksLikeShorthand(query)
    ? shorthandNodes(query, layoutIds(layout))
    : undefined;
  for (const action of [...MENU_ACTIONS, "undo", "redo", "save", "help", "library"]) {
    all.push({
      id: `action:${action}`,
      text: t(`builder.action.${action}`),
      group: t("builder.palette.command"),
      run: () => {
        props.onAct(action);
      },
    });
  }
  for (let n = 1; n <= MAX_COLUMNS; n += 1) {
    all.push({
      id: `section:${String(n)}`,
      text: t("builder.palette.add", { name: t("builder.add.section", { count: n }) }),
      group: t("builder.palette.command"),
      run: () => {
        props.onEdit(placeSection(layout, selected, n));
      },
    });
  }
  for (const d of DEVICES) {
    all.push({
      id: `device:${d}`,
      text: t("builder.palette.device", { device: t(`builder.device.${d}`) }),
      group: t("builder.palette.command"),
      run: () => {
        props.onDevice(d);
      },
    });
  }
  for (const widget of props.addable) {
    all.push({
      id: `widget:${widget}`,
      text: t("builder.palette.add", { name: widgetName(widget) }),
      group: t("builder.palette.widget"),
      run: () => {
        props.onEdit(placeChild(layout, selected, (taken) => newWidget(widget, taken)));
      },
    });
  }
  walkLayout(layout, (node) => {
    all.push({
      id: `node:${node.id}`,
      text: nodeLabel(node),
      group: t("builder.palette.element"),
      run: () => {
        props.onSelect(node.id);
      },
    });
  });
  for (const page of props.pages) {
    if (page.id === props.pageId) continue;
    const title = page.title.trim() === "" ? t("builder.untitled") : page.title;
    all.push({
      id: `page:${page.id}`,
      text: t("builder.palette.page", { title, address: page.address }),
      group: props.changed ? t("builder.palette.page_unsaved") : t("builder.palette.other_page"),
      run: () => {
        void navigate(`/sites/${props.siteId}/design/pages/${page.id}/builder`);
      },
    });
  }
  const shown = (shorthand === undefined ? all.filter((c) => matches(c.text, query)) : []).slice(
    0,
    40,
  );
  const items: Command[] =
    shorthand?.ok === true
      ? [
          {
            id: "build",
            text: t("builder.palette.build", { text: query.trim() }),
            group: t("builder.palette.shorthand"),
            run: () => {
              props.onEdit(buildShorthand(layout, query, selected));
            },
          },
        ]
      : shown;
  return (
    <ModalOverlay
      isOpen
      isDismissable
      className={styles.overlay}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <Modal className={styles.palette}>
        <Dialog className={styles.paletteDialog} aria-label={t("builder.palette.title")}>
          <Autocomplete inputValue={query} onInputChange={setQuery}>
            <SearchField
              aria-label={t("builder.palette.search")}
              className={styles.paletteSearch}
              autoFocus
            >
              <Input
                className={styles.paletteInput}
                placeholder={t("builder.palette.placeholder")}
              />
            </SearchField>
            {shorthand?.ok === false ? (
              <p className={styles.paletteProblem} role="status">
                {shorthand.message}
              </p>
            ) : null}
            <Menu
              aria-label={t("builder.palette.results")}
              className={styles.menu}
              items={items}
              renderEmptyState={() => (
                <p className={styles.paletteEmpty}>{t("builder.palette.nothing")}</p>
              )}
              onAction={(key) => {
                const command = items.find((c) => c.id === String(key));
                props.onClose();
                command?.run();
              }}
            >
              {(item) => (
                <MenuItem id={item.id} textValue={item.text} className={styles.menuItem}>
                  <span>{item.text}</span>
                  <span className={styles.keys}>{item.group}</span>
                </MenuItem>
              )}
            </Menu>
          </Autocomplete>
          <p className={records.meta}>{t("builder.palette.help")}</p>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}

// ---------------------------------------------------------------- element panel

function ElementPanel(props: {
  readonly siteId: string;
  readonly layout: PageLayout;
  readonly node: LayoutNode;
  readonly pages: readonly SitePage[];
  readonly globals: readonly GlobalChoice[];
  readonly problems: readonly string[];
  readonly onEdit: (edit: TreeEdit, select?: string, key?: string) => void;
  readonly onRemoved: () => void;
  readonly onAction: (action: string) => void;
  readonly device: Device;
  readonly advanced: boolean;
  readonly findings: readonly AccessibilityNote[];
}) {
  const { node, layout } = props;
  const change = (next: (node: LayoutNode) => LayoutNode, key?: string) => {
    props.onEdit(updateNode(layout, node.id, next), undefined, key);
  };
  return (
    <>
      <h2 id="builder-element" className={styles.panelTitle}>
        {nodeLabel(node)}
      </h2>
      <div className={styles.elementActions}>
        <Button
          variant="secondary"
          onPress={() => {
            props.onEdit(moveBy(layout, node.id, -1));
          }}
        >
          {t("builder.element.move_up")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onEdit(moveBy(layout, node.id, 1));
          }}
        >
          {t("builder.element.move_down")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            const removed = removeNode(layout, node.id);
            props.onEdit(removed);
            if (removed.ok) props.onRemoved();
          }}
        >
          {t("builder.element.remove")}
        </Button>
        <MenuTrigger>
          <Button variant="secondary">{t("builder.element.more")}</Button>
          <Popover placement="bottom end" className={styles.menuPopover}>
            <ActionMenu onAction={props.onAction} />
          </Popover>
        </MenuTrigger>
      </div>
      {props.problems.length === 0 ? null : (
        <div role="alert">
          <Note tone="amber">
            {t("builder.element.problems")}
            <ul className={records.issues}>
              {props.problems.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </Note>
        </div>
      )}
      <Tabs className={styles.tabs}>
        <TabList className={styles.tabList} aria-label={t("builder.element.tabs")}>
          <Tab id="content" className={styles.tab}>
            {t("builder.tab.content")}
          </Tab>
          <Tab id="style" className={styles.tab}>
            {t("builder.tab.style")}
          </Tab>
          <Tab id="advanced" className={styles.tab}>
            {t("builder.tab.advanced")}
          </Tab>
        </TabList>
        <TabPanel id="content" className={styles.tabPanel}>
          <ContentTab {...props} onChange={change} />
        </TabPanel>
        <TabPanel id="style" className={styles.tabPanel}>
          <StyleTab
            node={node}
            device={props.device}
            advanced={props.advanced}
            findings={props.findings.filter((f) =>
              f.key.startsWith(`/${node.id}/${props.device}/`),
            )}
            onChange={change}
          />
        </TabPanel>
        <TabPanel id="advanced" className={styles.tabPanel}>
          <HideFields node={node} onChange={change} />
          <p>{t("builder.advanced.id", { id: node.id })}</p>
          <p className={records.meta}>{t("builder.advanced.help")}</p>
        </TabPanel>
      </Tabs>
    </>
  );
}

/** The widgets whose Content tab is the Pages tab's own block fields. */
const BLOCK_WIDGETS = new Set<string>(
  ADDABLE_WIDGETS.filter((w) => w !== "richtext" && !OWN_WIDGETS.has(w)),
);

function ContentTab(props: {
  readonly siteId: string;
  readonly layout: PageLayout;
  readonly node: LayoutNode;
  readonly pages: readonly SitePage[];
  readonly globals: readonly GlobalChoice[];
  readonly onEdit: (edit: TreeEdit, select?: string) => void;
  readonly onChange: (next: (node: LayoutNode) => LayoutNode, key?: string) => void;
  readonly device: Device;
}) {
  const { node } = props;
  switch (node.kind) {
    case "section":
      return <SectionFields section={node} {...props} />;
    case "column":
      return (
        <ColumnFields
          column={node}
          layout={props.layout}
          device={props.device}
          onEdit={props.onEdit}
        />
      );
    case "box":
      return <BoxFields box={node} device={props.device} onChange={props.onChange} />;
    case "widget":
      if (node.widget === "richtext") {
        return <RichTextFields widget={node} pages={props.pages} onChange={props.onChange} />;
      }
      if (node.widget === "logo")
        return <p className={records.meta}>{t("builder.hf.logo_help")}</p>;
      if (node.widget === "menu") {
        return (
          <>
            <Choice
              label={t("builder.hf.menu")}
              value={node.settings.menu === "footer" ? "footer" : "main"}
              options={[
                { id: "main", label: t("builder.hf.menu_main") },
                { id: "footer", label: t("builder.hf.menu_footer") },
              ]}
              onChange={(menu) => {
                props.onChange((old) => ({
                  ...(old as WidgetNode),
                  settings: { menu: menu === "footer" ? "footer" : "main" },
                }));
              }}
            />
            <p className={records.meta}>{t("builder.hf.menu_help")}</p>
          </>
        );
      }
      if (node.widget === "sitesearch") {
        return (
          <TextInput
            label={t("builder.hf.search_label")}
            value={typeof node.settings.label === "string" ? node.settings.label : ""}
            maxLength={60}
            onChange={(label) => {
              props.onChange(
                (old) => ({
                  ...(old as WidgetNode),
                  settings: label.trim() === "" ? {} : { label },
                }),
                `content:${node.id}`,
              );
            }}
          />
        );
      }
      if (OWN_WIDGETS.has(node.widget)) {
        return (
          <OwnWidgetFields
            widget={node}
            pages={props.pages}
            onChange={(settings) => {
              props.onChange((old) => ({ ...(old as WidgetNode), settings }), `content:${node.id}`);
            }}
          />
        );
      }
      if (!BLOCK_WIDGETS.has(node.widget)) {
        return <p className={records.meta}>{t("builder.content.later")}</p>;
      }
      return <WidgetFields widget={node} {...props} />;
  }
}

function WidgetFields(props: {
  readonly siteId: string;
  readonly widget: WidgetNode;
  readonly pages: readonly SitePage[];
  readonly globals: readonly GlobalChoice[];
  readonly onChange: (next: (node: LayoutNode) => LayoutNode, key?: string) => void;
}) {
  const { widget } = props;
  // The block's fields as the Pages tab edits them; the settings change only when a field does.
  const [row, setRow] = useState<BlockRow>(() =>
    blockRowOf({ ...widget.settings, type: widget.widget } as unknown as SitePageBlock),
  );
  return (
    <div className={styles.fields}>
      <BlockFields
        block={row}
        pages={props.pages}
        globals={props.globals}
        siteId={props.siteId}
        onChange={(next) => {
          setRow(next);
          const block =
            next.type === "global" ? { type: "global", globalId: next.globalId } : blockOf(next);
          const settings = Object.fromEntries(
            Object.entries(block).filter(([key]) => key !== "type"),
          );
          // Typing into the fields is one step for Undo, until something else changes.
          props.onChange((old) => ({ ...(old as WidgetNode), settings }), `content:${widget.id}`);
        }}
      />
    </div>
  );
}

/** The formatted text widget's words, typed with a few marks (builder/richtext.ts). */
function RichTextFields(props: {
  readonly widget: WidgetNode;
  readonly pages: readonly SitePage[];
  readonly onChange: (next: (node: LayoutNode) => LayoutNode, key?: string) => void;
}) {
  const { widget } = props;
  const content = Array.isArray(widget.settings.content)
    ? (widget.settings.content as readonly RichBlock[])
    : [];
  const [text, setText] = useState(() => richToText(content, props.pages));
  const [problem, setProblem] = useState<string>();
  return (
    <div className={styles.fields}>
      <TextInput
        label={t("builder.richtext.label")}
        multiline
        value={text}
        help={t("builder.richtext.help")}
        errors={problem === undefined ? undefined : [problem]}
        onChange={(next) => {
          setText(next);
          const read = textToRich(next, props.pages);
          if (!read.ok) {
            setProblem(read.message);
            return;
          }
          setProblem(undefined);
          props.onChange(
            (old) => ({ ...(old as WidgetNode), settings: { content: read.value } }),
            `content:${widget.id}`,
          );
        }}
      />
    </div>
  );
}

function SectionFields(props: {
  readonly section: SectionNode;
  readonly layout: PageLayout;
  readonly onEdit: (edit: TreeEdit, select?: string) => void;
}) {
  return (
    <Choice
      label={t("builder.section.columns")}
      value={String(props.section.children.length)}
      options={Array.from({ length: MAX_COLUMNS }, (_, i) => ({
        id: String(i + 1),
        label: t("builder.section.columns_n", { count: i + 1 }),
      }))}
      help={t("builder.section.columns_help")}
      onChange={(value) => {
        props.onEdit(withColumnCount(props.layout, props.section.id, Number(value)));
      }}
    />
  );
}

function ColumnFields(props: {
  readonly column: ColumnNode;
  readonly layout: PageLayout;
  readonly device: Device;
  readonly onEdit: (edit: TreeEdit, select?: string) => void;
}) {
  const { device } = props;
  const section = findNode(props.layout, props.column.id)?.parent;
  const total = section?.kind === "section" ? spanTotal(section) : SPAN_TOTAL;
  const alone = section?.kind === "section" && section.children.length === 1;
  const span = columnSpan(props.column, device);
  const own = device !== "desktop" && props.column.span[device] !== undefined;
  return (
    <>
      <p>
        {device === "desktop"
          ? t("builder.column.width", { span })
          : t("builder.column.width_on", { span, device: deviceName(device) })}
      </p>
      {alone && device === "desktop" ? null : (
        <div className={styles.elementActions}>
          <Button
            variant="secondary"
            onPress={() => {
              props.onEdit(resizeColumnOn(props.layout, props.column.id, -1, device));
            }}
          >
            {t("builder.column.narrower")}
          </Button>
          <Button
            variant="secondary"
            onPress={() => {
              props.onEdit(resizeColumnOn(props.layout, props.column.id, 1, device));
            }}
          >
            {t("builder.column.wider")}
          </Button>
          {own ? (
            <Button
              variant="secondary"
              onPress={() => {
                props.onEdit(
                  updateNode(props.layout, props.column.id, (old) => ({
                    ...(old as ColumnNode),
                    span: withDeviceValue((old as ColumnNode).span, device, undefined),
                  })),
                );
              }}
            >
              {t("builder.device.same_as_wider")}
            </Button>
          ) : null}
        </div>
      )}
      <p className={records.meta}>
        {device !== "desktop"
          ? t("builder.column.help_device")
          : total === SPAN_TOTAL
            ? t("builder.column.help")
            : t("builder.column.not_twelve", { total })}
      </p>
    </>
  );
}

function BoxFields(props: {
  readonly box: BoxNode;
  readonly device: Device;
  readonly onChange: (next: (node: LayoutNode) => LayoutNode) => void;
}) {
  const { box, device } = props;
  const flow = onDevice(box.flow, device);
  const set = (next: Partial<BoxNode>) => {
    props.onChange((old) => ({ ...(old as BoxNode), ...next }));
  };
  return (
    <div className={styles.fields}>
      <DeviceNote device={device} />
      <Choice
        label={t("builder.box.flow")}
        value={flow}
        options={BOX_FLOWS.map((f) => ({ id: f, label: t(`builder.box.flow_${f}`) }))}
        onChange={(value) => {
          const next = (BOX_FLOWS as readonly string[]).includes(value)
            ? (value as BoxFlow)
            : "row";
          set({
            flow: withDeviceValue(box.flow, device, next),
            ...(next === "grid" && box.gridColumns === undefined
              ? { gridColumns: { desktop: 2 } }
              : {}),
          });
        }}
      />
      {flow !== "grid" ? null : (
        <Choice
          label={t("builder.box.grid_columns")}
          value={String(box.gridColumns === undefined ? 2 : onDevice(box.gridColumns, device))}
          options={Array.from({ length: MAX_GRID_COLUMNS }, (_, i) => ({
            id: String(i + 1),
            label: String(i + 1),
          }))}
          onChange={(value) => {
            set({
              gridColumns: withDeviceValue(
                box.gridColumns ?? { desktop: 2 },
                device,
                Number(value),
              ),
            });
          }}
        />
      )}
      <Choice
        label={t("builder.box.gap")}
        value={box.gap ?? "3"}
        options={SPACE_STEPS.map((s) => ({ id: s, label: tokenLabel("paddingTop", s) }))}
        onChange={(value) => {
          set({ gap: value as SpaceStep });
        }}
      />
    </div>
  );
}

/** Says which device's values the fields change (only off the desktop). */
function DeviceNote(props: { readonly device: Device }) {
  const wider = widerDevice(props.device);
  return wider === undefined ? null : (
    <p className={styles.deviceNote}>
      {t("builder.device.editing", {
        device: deviceName(props.device),
        wider: deviceName(wider),
      })}
    </p>
  );
}

function deviceName(device: Device): string {
  return t(`builder.device.${device}`);
}

const CUSTOM = "\u0000custom";

function StyleTab(props: {
  readonly node: LayoutNode;
  readonly device: Device;
  /** The site has Advanced design on (T-131f): custom values are offered, with their warnings. */
  readonly advanced: boolean;
  /** The live accessibility check's findings for this element on this device. */
  readonly findings: readonly AccessibilityNote[];
  readonly onChange: (next: (node: LayoutNode) => LayoutNode) => void;
}) {
  const { device } = props;
  const wider = widerDevice(device);
  const shown = resolvedStyle(props.node.style, device);
  const own = props.node.style?.[device] ?? {};
  const differs = new Set(deviceOverrides(props.node.style, device));
  /** The keys whose Custom… field is open. */
  const [customOpen, setCustomOpen] = useState<ReadonlySet<StyleKey>>(new Set());
  const setValue = (key: StyleKey, value: string | undefined) => {
    props.onChange((old) => {
      const style = withStyleValue(old.style, device, key, value);
      const rest = Object.fromEntries(Object.entries(old).filter(([k]) => k !== "style"));
      return (style === undefined ? rest : { ...rest, style }) as unknown as LayoutNode;
    });
  };
  return (
    <div className={styles.fields}>
      <p className={records.meta}>
        {props.advanced ? t("builder.custom.help") : t("builder.style.locked_help")}
      </p>
      <DeviceNote device={device} />
      {props.findings.length === 0 ? null : (
        <div role="status" className={styles.warningBox}>
          <strong>{t("builder.custom.warnings")}</strong>
          <ul>
            {props.findings.map((f) => (
              <li key={f.key}>{f.message}</li>
            ))}
          </ul>
        </div>
      )}
      {STYLE_GROUPS.map((group) => (
        <fieldset key={group.id} className={styles.styleGroup}>
          <legend>{t(`builder.style.group_${group.id}`)}</legend>
          {group.keys.map((key) => {
            const current = shown[key] ?? "";
            const tokens = tokenChoices(key);
            const kind = props.advanced ? customKind(key) : undefined;
            const isCustom = current !== "" && !tokens.includes(current);
            const open = isCustom || customOpen.has(key);
            const options = [
              {
                id: "",
                label:
                  wider === undefined
                    ? t("builder.style.theme_default")
                    : t("builder.device.same_as", { wider: deviceName(wider) }),
              },
              ...tokens.map((v) => ({ id: v, label: tokenLabel(key, v) })),
              // A custom value stays shown even with Advanced design off (it must be replaced to publish).
              ...(isCustom ? [{ id: current, label: tokenLabel(key, current) }] : []),
              ...(kind === undefined || isCustom
                ? []
                : [{ id: CUSTOM, label: t("builder.custom.choose") }]),
            ];
            const ownHere = own[key] !== undefined;
            return (
              <div key={key} className={styles.styleRow}>
                <Choice
                  label={styleKeyName(key)}
                  value={open && !isCustom ? CUSTOM : current}
                  options={options}
                  {...(differs.has(key)
                    ? { help: t("builder.device.differs", { device: deviceName(device) }) }
                    : {})}
                  onChange={(value) => {
                    if (value === CUSTOM) {
                      setCustomOpen((old) => new Set([...old, key]));
                      return;
                    }
                    setCustomOpen((old) => new Set([...old].filter((k) => k !== key)));
                    // "" is the theme's value on the desktop, the wider device's on a smaller one.
                    setValue(key, value === "" ? undefined : value);
                  }}
                />
                {kind !== undefined && open ? (
                  <CustomValueField
                    key={key}
                    kind={kind}
                    label={t(`builder.custom.label_${kind}`, { key: styleKeyName(key) })}
                    value={isCustom ? current : ""}
                    onChange={(value) => {
                      setValue(key, value);
                    }}
                  />
                ) : null}
                {isCustom && !props.advanced ? (
                  <p className={styles.warningText}>{t("builder.custom.replace")}</p>
                ) : null}
                {ownHere && wider !== undefined ? (
                  <Button
                    variant="link"
                    aria-label={t("builder.device.same_as_label", {
                      key: styleKeyName(key),
                      wider: deviceName(wider),
                    })}
                    onPress={() => {
                      setValue(key, undefined);
                    }}
                  >
                    {t("builder.device.same_as", { wider: deviceName(wider) })}
                  </Button>
                ) : null}
              </div>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}

/** A custom colour or length, typed; set once it reads as one core accepts. */
function CustomValueField(props: {
  readonly kind: "color" | "size" | "space" | "width";
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const [typed, setTyped] = useState(props.value);
  const [problem, setProblem] = useState<string>();
  const swatch =
    props.kind === "color" && /^#[0-9a-f]{6}$/.test(props.value) ? props.value : undefined;
  return (
    <div className={styles.customRow}>
      {swatch === undefined ? null : (
        <span className={styles.swatch} style={{ backgroundColor: swatch }} aria-hidden="true" />
      )}
      <TextInput
        label={props.label}
        value={typed}
        help={
          props.kind === "color" ? t("builder.custom.colour_help") : t("builder.custom.length_help")
        }
        errors={problem === undefined ? undefined : [problem]}
        onChange={(next) => {
          setTyped(next);
          const read = readCustomValue(props.kind, next);
          if (read.ok) {
            setProblem(undefined);
            props.onChange(read.value);
          } else {
            setProblem(read.message);
          }
        }}
      />
    </div>
  );
}

/** Hide the element on a device (never on all three). */
function HideFields(props: {
  readonly node: LayoutNode;
  readonly onChange: (next: (node: LayoutNode) => LayoutNode) => void;
}) {
  const hidden = new Set(props.node.style?.hide ?? []);
  return (
    <fieldset className={styles.styleGroup}>
      <legend>{t("builder.hide.title")}</legend>
      {DEVICES.map((d) => (
        <CheckboxField
          key={d}
          isSelected={hidden.has(d)}
          isDisabled={!hidden.has(d) && hidden.size === DEVICES.length - 1}
          onChange={(hide) => {
            props.onChange((old) => {
              const style = withHidden(old.style, d, hide);
              const rest = Object.fromEntries(Object.entries(old).filter(([k]) => k !== "style"));
              return (style === undefined ? rest : { ...rest, style }) as unknown as LayoutNode;
            });
          }}
        >
          <CheckboxButton className={settingsStyles.check}>
            <span className={settingsStyles.box} aria-hidden="true" />
            {t("builder.hide.on", { device: deviceName(d) })}
          </CheckboxButton>
        </CheckboxField>
      ))}
      <p className={records.meta}>{t("builder.hide.help")}</p>
    </fieldset>
  );
}
