/**
 * An exhibit's own forms in the builder (S-3240; John, 2026-12-29: one
 * screen, with "Pages, look, details"): its name, description and days in
 * the panel on the left, and everything else of it in a window over the
 * page. They are its workspace's own forms (ExhibitEditor.tsx), so what each
 * may do, and to whom it is offered, is the same.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import "../builder/words";
import { problemText } from "../api";
import { Note } from "../components/ui";
import type { ExhibitWindow } from "../builder/blueprint/adapter/config";
import { t } from "../i18n";
import { PictureDialog } from "../pictures/PictureDialog";
import { ExhibitCardTab } from "./ExhibitCard";
import { ExhibitCodes } from "./ExhibitCodes";
import { ExhibitVersions, MenuNote, PublishTab, Words } from "./ExhibitEditor";
import { ExhibitEditors } from "./ExhibitEditors";
import { ExhibitGone } from "./ExhibitGone";
import { ExhibitHeaderTab, ExhibitMenusTab } from "./ExhibitHeader";
import { ExhibitLookTab } from "./ExhibitLook";
import { ExhibitPages } from "./ExhibitPages";
import { ExhibitPreview } from "./ExhibitPreview";
import { ExhibitTouch } from "./ExhibitTouch";
import type { Exhibit } from "./exhibits";
import type { ExhibitWork } from "./exhibitWork";
import { readPart, type PartView } from "./pageLists";
import { stillToWrite } from "./stillToWrite";
import { useExhibitWork } from "./useExhibitWork";
import type { SitePage } from "./types";

const TITLES = {
  card: "builder.plain.d.card",
  editors: "builder.plain.d.editors",
  codes: "builder.plain.d.codes",
  touch: "builder.plain.d.touch",
  menu: "builder.plain.d.menu",
  menus: "builder.plain.menus",
  pages: "builder.plain.pages_more",
  look: "builder.plain.look_colors",
  header: "builder.plain.header_ask",
  publish: "builder.plain.publish_ask",
} as const satisfies Record<ExhibitWindow, string>;

interface Shown {
  readonly siteId: string;
  readonly exhibitId: string;
  readonly exhibitOnly: boolean;
  /** Where the details go in the builder's panel, while they are shown there. */
  readonly details: HTMLElement | undefined;
  readonly window: ExhibitWindow | undefined;
  /** The window was closed; `changed`: something of the exhibit was saved in it. */
  readonly onClose: (changed: boolean, exhibit: Exhibit) => void;
  readonly onNamed: (name: string) => void;
  /** It is in the Trash, or its draft took it off: there is nothing to build. */
  readonly onGone: () => void;
}

export function ExhibitWindows(props: Shown) {
  const { siteId, exhibitId } = props;
  const first = useQuery({
    queryKey: ["site", siteId, "exhibit-opened", exhibitId],
    queryFn: () => readPart<Exhibit>(siteId, exhibitId),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  if (first.data !== undefined) return <Held {...props} first={first.data} />;
  const { details } = props;
  if (details === undefined) return null;
  return createPortal(
    first.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(first.error)}
      </Note>
    ),
    details,
  );
}

function Held(props: Shown & { readonly first: PartView<Exhibit> }) {
  const { siteId, exhibitId, exhibitOnly, details, window: open, onNamed } = props;
  const { work: held, loaded, refresh } = useExhibitWork(siteId, props.first, exhibitOnly);
  /** Something was saved since the window was opened, so the builder reads it again. */
  const changed = useRef(false);
  const noted =
    <A extends readonly unknown[]>(work: (...given: A) => Promise<void>) =>
    async (...given: A) => {
      await work(...given);
      changed.current = true;
    };
  const work: ExhibitWork = {
    ...held,
    save: noted(held.save),
    change: noted(held.change),
    reload: noted(held.reload),
  };
  const { title } = work.exhibit;
  useEffect(() => {
    onNamed(title);
  }, [onNamed, title]);
  const close = () => {
    const did = changed.current;
    changed.current = false;
    props.onClose(did, work.exhibit);
  };
  const forms: Record<ExhibitWindow, () => ReactNode> = {
    card: () => <ExhibitCardTab key={loaded} work={work} />,
    editors: () => <ExhibitEditors siteId={siteId} exhibitId={exhibitId} />,
    codes: () => <ExhibitCodes work={work} />,
    touch: () => <ExhibitTouch key={loaded} work={work} />,
    menu: () => <MenuNote siteId={siteId} />,
    menus: () => <ExhibitMenusTab key={loaded} work={work} />,
    pages: () => <ExhibitPages loaded={loaded} work={work} />,
    look: () => <ExhibitLookTab key={loaded} work={work} />,
    header: () => (
      <>
        <ExhibitHeaderTab key={loaded} work={work} />
        {/* Bringing one back is a site manager's (T-207f, T-209b). */}
        {exhibitOnly ? null : <ExhibitVersions work={work} />}
      </>
    ),
    publish: () => (
      <>
        <Unfinished siteId={siteId} exhibit={work.exhibit} />
        <PublishTab
          work={work}
          onGone={() => {
            void refresh();
            props.onGone();
          }}
        />
        {exhibitOnly ? null : <ExhibitPreview siteId={siteId} exhibitId={exhibitId} />}
      </>
    ),
  };
  return (
    <>
      {details === undefined
        ? null
        : createPortal(
            <>
              <ExhibitGone siteId={siteId} exhibitId={exhibitId} />
              <Words key={loaded} work={work} />
            </>,
            details,
          )}
      {open === undefined ? null : (
        <PictureDialog
          title={t(
            open === "publish" && exhibitOnly ? "builder.plain.review_ask" : TITLES[open],
          )}
          close={close}
        >
          {forms[open]()}
        </PictureDialog>
      )}
    </>
  );
}

/** At most this many pages are looked through for words still to be written. */
const LOOKED_THROUGH = 40;

/** Its pages that still have the words they started with, by name. */
function Unfinished(props: { readonly siteId: string; readonly exhibit: Exhibit }) {
  const { siteId, exhibit } = props;
  const names = useQueries({
    queries: [exhibit.coverPageId, ...exhibit.pageIds].slice(0, LOOKED_THROUGH).map((id) => ({
      queryKey: ["site", siteId, "still-to-write", id],
      queryFn: async () => {
        const { name, document } = await readPart<SitePage>(siteId, id);
        return stillToWrite(document) ? name : "";
      },
      // As they are now, each time the window is opened.
      gcTime: 0,
    })),
    combine: (answers) => answers.flatMap((a) => (a.data === undefined || a.data === "" ? [] : [a.data])),
  });
  if (names.length === 0) return null;
  return (
    <Note tone="amber">
      {t("builder.plain.publish_unfinished")}
      <ul>
        {names.map((name, i) => (
          <li key={i}>{name}</li>
        ))}
      </ul>
    </Note>
  );
}
