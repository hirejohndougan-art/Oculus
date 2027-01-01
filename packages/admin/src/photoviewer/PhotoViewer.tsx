/**
 * The one photo viewer in the admin (S-2880), as visitors have it (S-2740),
 * with turning a photo and keeping it turned (S-2790, TurnTools.tsx): the photo over a dark page with its story beside it (under it on a phone),
 * the other photos with it, Previous and Next, and zoom by its buttons, the
 * + and - keys, Ctrl and the wheel, or a double click; a zoomed photo is
 * moved by dragging, or by the arrow keys. It is a modal dialog: the keyboard
 * stays in it, Escape and Close leave it, and the focus goes back to what
 * opened it. What only staff may do goes in `actions`.
 *
 * Every title and note is text.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { useQuery } from "@tanstack/react-query";
import {
  NO_IMAGE_ADJUSTMENT,
  imageAdjustmentKey,
  type ImageAdjustment,
} from "@oculus/core/image-adjustments";
import { api } from "../api";
import { Button, TextLink } from "../components/ui";
import { t } from "../i18n";
import { fileUrl, viewErrorText } from "../records/FileViewer";
import { Thumbnail } from "../records/FilesPanel";
import { DrawnPhoto, useNaturalSize } from "./DrawnPhoto";
import { useOneAtATime } from "./oneAtATime";
import { imageAdjustmentsKey } from "./recipes";
import { TurnTools } from "./TurnTools";
import { thumbUrl } from "./thumbs";
import styles from "./PhotoViewer.module.css";

/** One photo the viewer shows. */
export interface ViewerPhoto {
  /** The digital asset holding it. */
  readonly recordId: string;
  readonly fileId: string;
  readonly title: string;
  readonly text?: string | undefined;
  readonly adjust?: ImageAdjustment | undefined;
  /** Where its own record is, and what the link says. */
  readonly link?: { readonly href: string; readonly text: string } | undefined;
}

/** A small picture's width with the space after it, and how many the row shows at once. */
const SMALL_STEP = 92;
const IN_SIGHT = 6;
const urlOf = (p: ViewerPhoto) => thumbUrl(p.recordId, p.fileId, p.adjust);

const MOST = 8;
const STEP = 1.5;

/** The dark side: the photo, whole or zoomed. */
function Stage(props: {
  readonly photo: ViewerPhoto;
  /** How it is shown now: its recipe, or one tried and not saved. */
  readonly adjust: ImageAdjustment;
}) {
  const { photo } = props;
  const src = fileUrl(photo.recordId, photo.fileId, "view");
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [problem, setProblem] = useState<string>();
  const from = useRef<{ x: number; y: number }>(undefined);
  /** The middle of what is seen, in fractions of the whole, kept while zooming. */
  const middle = useRef({ x: 0.5, y: 0.5 });
  const to = (next: number) => {
    const el = box.current;
    if (el !== null && el.scrollWidth > 0) {
      middle.current = {
        x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
        y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
      };
    }
    setZoom(Math.min(MOST, Math.max(1, next)));
  };
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return;
    el.scrollLeft = middle.current.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = middle.current.y * el.scrollHeight - el.clientHeight / 2;
  }, [zoom]);
  // Off by name only at each end, so the button keeps the keyboard.
  return (
    <div className={styles.stage}>
      <div
        ref={box}
        className={styles.view}
        role="group"
        aria-label={t("photoviewer.photo", { title: photo.title })}
        data-zoomed={zoom > 1}
        // It scrolls when zoomed, so the keyboard must be able to reach it.
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "+" || e.key === "=") to(zoom * STEP);
          else if (e.key === "-") to(zoom / STEP);
          else if (e.key === "0") to(1);
          else return;
          e.preventDefault();
        }}
        onWheel={(e) => {
          if (e.ctrlKey) to(zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
        }}
        onDoubleClick={() => {
          to(zoom > 1 ? 1 : 2.5);
        }}
        onPointerDown={(e) => {
          from.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          // A finger scrolls it by itself.
          if (from.current === undefined || e.buttons === 0 || e.pointerType !== "mouse") return;
          box.current?.scrollBy(from.current.x - e.clientX, from.current.y - e.clientY);
          from.current = { x: e.clientX, y: e.clientY };
        }}
      >
        {problem === undefined ? (
          <div
            className={styles.canvas}
            style={{ width: `${String(zoom * 100)}%`, height: `${String(zoom * 100)}%` }}
          >
            <DrawnPhoto
              src={src}
              adjust={props.adjust}
              alt={photo.title}
              className={styles.photo}
              onError={() => {
                void (async () => {
                  // The photo's own answer says why (HEAD opens nothing).
                  let status = 0;
                  try {
                    status = (await fetch(src, { method: "HEAD" })).status;
                  } catch {
                    // Offline.
                  }
                  setProblem(viewErrorText(status));
                })();
              }}
            />
          </div>
        ) : (
          <p role="alert" className={styles.problem}>
            {problem}
          </p>
        )}
      </div>
      {problem === undefined ? (
        <div className={styles.tools}>
          <button
            type="button"
            aria-label={t("photoviewer.zoom_out")}
            aria-disabled={zoom <= 1}
            onClick={() => {
              to(zoom / STEP);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M5 12h14" />
            </svg>
          </button>
          <span aria-live="polite">{`${String(Math.round(zoom * 100))}%`}</span>
          <button
            type="button"
            aria-label={t("photoviewer.zoom_in")}
            aria-disabled={zoom >= MOST}
            onClick={() => {
              to(zoom * STEP);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * One photo with its story, and how it is turned: tried here, kept by "Save".
 * Only what is the photo's own starts again with the next one: Previous and
 * Next stay where they are, and keep the keyboard.
 */
function Photo(props: {
  readonly siteId: string;
  readonly photo: ViewerPhoto;
  readonly onClose: () => void;
  readonly actions: ReactNode;
  readonly children: ReactNode;
}) {
  const { siteId, photo } = props;
  const adjustments = useQuery({
    queryKey: imageAdjustmentsKey(photo.recordId),
    queryFn: () =>
      api<{
        files: readonly { readonly fileId: string; readonly adjust: ImageAdjustment | null }[];
        canAdjust: boolean;
      }>(`/api/records/${encodeURIComponent(photo.recordId)}/image-adjustments`, { site: siteId }),
    retry: false,
  });
  const file = adjustments.data?.files.find((f) => f.fileId === photo.fileId);
  const saved =
    (file === undefined ? photo.adjust : (file.adjust ?? undefined)) ?? NO_IMAGE_ADJUSTMENT;
  // What is saved changed: start from it again (while rendering, never in an effect).
  const own = `${photo.recordId}-${photo.fileId}`;
  const savedKey = `${own} ${imageAdjustmentKey(saved)}`;
  const [tried, setTried] = useState({ from: savedKey, draft: saved });
  if (tried.from !== savedKey) setTried({ from: savedKey, draft: saved });
  const size = useNaturalSize(
    fileUrl(photo.recordId, photo.fileId, "view"),
    saved.crop !== undefined,
  );
  return (
    <>
      <Stage key={own} photo={photo} adjust={tried.draft} />
      <div className={styles.story}>
        <div className={styles.close}>
          <Button variant="secondary" onPress={props.onClose}>
            {t("photoviewer.close")}
          </Button>
        </div>
        <div className={styles.words}>
          <Heading slot="title" className={styles.title}>
            {photo.title}
          </Heading>
          {photo.text === undefined ? null : <p>{photo.text}</p>}
          {photo.link === undefined ? null : (
            <p>
              <TextLink href={photo.link.href}>{photo.link.text}</TextLink>
            </p>
          )}
        </div>
        <Fragment key={own}>{props.actions}</Fragment>
        <TurnTools
          key={`${own} turn`}
          siteId={siteId}
          recordId={photo.recordId}
          fileId={photo.fileId}
          saved={saved}
          draft={tried.draft}
          size={size}
          canSave={adjustments.data?.canAdjust === true && file !== undefined}
          onDraft={(draft) => {
            setTried({ from: savedKey, draft });
          }}
        />
        {props.children}
      </div>
    </>
  );
}

export function PhotoViewer(props: {
  readonly siteId: string;
  readonly photos: readonly ViewerPhoto[];
  /** Which is shown; undefined while the viewer is closed. */
  readonly index: number | undefined;
  readonly onIndex: (index: number) => void;
  readonly onClose: () => void;
  /** What staff may do with the photo shown. */
  readonly actions?: ((photo: ViewerPhoto, index: number) => ReactNode) | undefined;
}) {
  const { photos, index } = props;
  const photo = index === undefined ? undefined : photos[index];
  const count = photos.length;
  // The one shown, then the rest of the row from the first of them in sight.
  const [from, setFrom] = useState(0);
  const previews = useOneAtATime(
    index === undefined
      ? []
      : [...photos.slice(index, index + 1), ...photos.slice(from, from + IN_SIGHT)].map(urlOf),
  );
  // Round at the ends, so neither button is ever off and loses the focus.
  const move = (by: number) => {
    if (index !== undefined && count > 1) props.onIndex((index + by + count) % count);
  };
  // The arrows turn to the next photo from anywhere in the viewer but a box,
  // a slider or a zoomed photo, which use them; Alt and an arrow is the browser's.
  const shown = photo !== undefined;
  const turn = useRef(move);
  useEffect(() => {
    turn.current = move;
  });
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target instanceof Element && e.target.closest("input, [data-zoomed='true']")) return;
      if (e.key === "ArrowLeft") turn.current(-1);
      else if (e.key === "ArrowRight") turn.current(1);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [shown]);
  return (
    <ModalOverlay
      className={styles.overlay}
      isOpen={photo !== undefined}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <Modal className={styles.modal}>
        {photo === undefined || index === undefined ? null : (
          <Dialog className={styles.dialog}>
            <Photo
              siteId={props.siteId}
              photo={photo}
              onClose={props.onClose}
              actions={props.actions?.(photo, index)}
            >
              {count < 2 ? null : (
                <>
                  <p className={styles.count} aria-live="polite">
                    {t("photoviewer.at", { at: index + 1, count })}
                  </p>
                  <ul
                    className={styles.thumbs}
                    onScroll={(e) => {
                      setFrom(Math.floor(e.currentTarget.scrollLeft / SMALL_STEP));
                    }}
                  >
                    {photos.map((p, n) => (
                      <li key={`${p.recordId}-${p.fileId}`}>
                        <button
                          type="button"
                          aria-label={t("photoviewer.show", { at: n + 1, title: p.title })}
                          aria-current={n === index}
                          onClick={() => {
                            props.onIndex(n);
                          }}
                        >
                          {previews.asked(urlOf(p)) ? (
                            <Thumbnail
                              key={urlOf(p)}
                              url={urlOf(p)}
                              label=""
                              onSettled={() => {
                                previews.settle(urlOf(p));
                              }}
                            />
                          ) : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className={styles.steps}>
                    <Button
                      variant="secondary"
                      onPress={() => {
                        move(-1);
                      }}
                    >
                      {t("photoviewer.previous")}
                    </Button>
                    <Button
                      variant="secondary"
                      onPress={() => {
                        move(1);
                      }}
                    >
                      {t("photoviewer.next")}
                    </Button>
                  </div>
                </>
              )}
            </Photo>
          </Dialog>
        )}
      </Modal>
    </ModalOverlay>
  );
}
