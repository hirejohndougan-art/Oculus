/**
 * The one photo viewer in the admin (S-2880), as visitors have it (S-2740):
 * the photo over a dark page with its story beside it (under it on a phone),
 * the other photos with it, Previous and Next, and zoom by its buttons, the
 * + and - keys, Ctrl and the wheel, or a double click; a zoomed photo is
 * moved by dragging, or by the arrow keys. It is a modal dialog: the keyboard
 * stays in it, Escape and Close leave it, and the focus goes back to what
 * opened it. What only staff may do goes in `actions`.
 *
 * Every title and note is text.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import { Button, TextLink } from "../components/ui";
import { t } from "../i18n";
import { fileUrl, viewErrorText } from "../records/FileViewer";
import { Thumbnail } from "../records/FilesPanel";
import { DrawnPhoto } from "./DrawnPhoto";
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

const MOST = 8;
const STEP = 1.5;

/** The dark side: the photo, whole or zoomed. */
function Stage(props: { readonly photo: ViewerPhoto; readonly onMove: (by: 1 | -1) => void }) {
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
          else if (zoom === 1 && e.key === "ArrowLeft") props.onMove(-1);
          else if (zoom === 1 && e.key === "ArrowRight") props.onMove(1);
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
              adjust={photo.adjust}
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
            disabled={zoom <= 1}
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
            disabled={zoom >= MOST}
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

export function PhotoViewer(props: {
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
  // Round at the ends, so neither button is ever off and loses the focus.
  const move = (by: number) => {
    if (index !== undefined && count > 1) props.onIndex((index + by + count) % count);
  };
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
            <Stage
              key={`${photo.recordId}-${photo.fileId}`}
              photo={photo}
              onMove={(by) => {
                move(by);
              }}
            />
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
              {props.actions?.(photo, index)}
              {count < 2 ? null : (
                <>
                  <p className={styles.count} aria-live="polite">
                    {t("photoviewer.at", { at: index + 1, count })}
                  </p>
                  <ul className={styles.thumbs}>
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
                          <Thumbnail
                            url={`${fileUrl(p.recordId, p.fileId, "thumbnail")}?size=medium`}
                            label=""
                          />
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
            </div>
          </Dialog>
        )}
      </Modal>
    </ModalOverlay>
  );
}
