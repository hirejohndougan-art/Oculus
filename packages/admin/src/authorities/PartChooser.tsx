/**
 * Which part of a photo stands in a card's frame (S-2880): the frame drawn
 * over the photo, dragged to where it should be, or moved and sized by three
 * sliders that any keyboard or screen reader can use, with the frame as it
 * will look beside it. Nothing is saved until "Use this part".
 */
import { useId, useRef, useState, type PointerEvent } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { partAt } from "@oculus/core/main-picture-parts";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { DrawnPhoto, useNaturalSize } from "../photoviewer/DrawnPhoto";
import type { TagRegion } from "../phototags/model";
import { fileUrl } from "../records/FileViewer";
import { partFor, shownSize, type AuthorityPhoto } from "./pictures";
import styles from "./Card.module.css";

const percent = (v: number) => `${String(v * 100)}%`;

export function PartChooser(props: {
  readonly photo: AuthorityPhoto;
  /** The part shown now, when it is this photo's. */
  readonly part?: TagRegion | undefined;
  readonly busy: boolean;
  readonly problem?: string | undefined;
  readonly onSave: (part: TagRegion) => void;
  readonly onClose: () => void;
}) {
  const { photo } = props;
  const src = fileUrl(photo.recordId, photo.fileId, "view");
  const [failed, setFailed] = useState(false);
  const file = useNaturalSize(src, true, () => {
    setFailed(true);
  });
  const [moved, setMoved] = useState<TagRegion>();
  const from = useRef<{ x: number; y: number; part: TagRegion }>(undefined);
  const id = useId();
  const size = file === undefined ? undefined : shownSize(photo, file);
  const part = file === undefined ? undefined : (moved ?? props.part ?? partFor(photo, file));
  /** The frame's middle at (`x`, `y`) and `w` wide, all in fractions of the photo. */
  const place = (x: number, y: number, w: number) => {
    if (size === undefined) return;
    setMoved(partAt(size, x * size.width, y * size.height, w * size.width));
  };
  const drag = (e: PointerEvent<HTMLElement>) => {
    const start = from.current;
    const box = e.currentTarget.getBoundingClientRect();
    if (start === undefined || box.width === 0 || box.height === 0) return;
    place(
      start.part.x + start.part.w / 2 + (e.clientX - start.x) / box.width,
      start.part.y + start.part.h / 2 + (e.clientY - start.y) / box.height,
      start.part.w,
    );
  };
  return (
    <ModalOverlay
      className={styles.chooserOverlay}
      isOpen
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <Modal className={styles.chooserModal}>
        <Dialog className={styles.chooser}>
          <Heading slot="title" className={styles.sectionTitle}>
            {t("card.part.title")}
          </Heading>
          <p>{t("card.part.help")}</p>
          {failed ? (
            <Note tone="amber" alert>
              {t("card.part.unreadable")}
            </Note>
          ) : part === undefined || size === undefined ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            <div className={styles.chooserRow}>
              <div
                className={styles.chooserPhoto}
                style={{
                  aspectRatio: `${String(size.width)} / ${String(size.height)}`,
                  // As tall as the window allows, whatever the photo's shape.
                  maxWidth: `min(100%, calc(56vh * ${String(size.width / size.height)}))`,
                }}
                onPointerDown={(e) => {
                  from.current = { x: e.clientX, y: e.clientY, part };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={drag}
                onPointerUp={() => {
                  from.current = undefined;
                }}
                onPointerCancel={() => {
                  from.current = undefined;
                }}
              >
                <DrawnPhoto
                  className={styles.chooserPicture}
                  src={src}
                  adjust={photo.adjust}
                  alt={photo.title}
                />
                <span
                  aria-hidden="true"
                  className={styles.chooserBox}
                  style={{
                    left: percent(part.x),
                    top: percent(part.y),
                    width: percent(part.w),
                    height: percent(part.h),
                  }}
                />
              </div>
              <div className={styles.chooserSide}>
                <span className={styles.frame} aria-hidden="true">
                  <DrawnPhoto
                    className={styles.framePicture}
                    src={src}
                    adjust={photo.adjust}
                    part={part}
                    alt=""
                  />
                </span>
                {(
                  [
                    [
                      "size",
                      part.w,
                      (v) => {
                        place(part.x + part.w / 2, part.y + part.h / 2, v);
                      },
                    ],
                    [
                      "across",
                      part.x + part.w / 2,
                      (v) => {
                        place(v, part.y + part.h / 2, part.w);
                      },
                    ],
                    [
                      "down",
                      part.y + part.h / 2,
                      (v) => {
                        place(part.x + part.w / 2, v, part.w);
                      },
                    ],
                  ] satisfies [string, number, (v: number) => void][]
                ).map(([name, value, change]) => (
                  <p key={name} className={styles.slider}>
                    <label htmlFor={`${id}-${name}`}>{t(`card.part.${name}`)}</label>
                    <input
                      id={`${id}-${name}`}
                      type="range"
                      min={name === "size" ? 5 : 0}
                      max={100}
                      value={Math.round(value * 100)}
                      onChange={(e) => {
                        change(Number(e.target.value) / 100);
                      }}
                    />
                  </p>
                ))}
              </div>
            </div>
          )}
          {props.problem === undefined ? null : (
            <Note tone="amber" alert>
              {props.problem}
            </Note>
          )}
          <div className={styles.buttons}>
            <Button
              variant="primary"
              isDisabled={props.busy || part === undefined}
              onPress={() => {
                if (part !== undefined) props.onSave(part);
              }}
            >
              {t("card.part.save")}
            </Button>
            <Button variant="secondary" isDisabled={props.busy} onPress={props.onClose}>
              {t("common.cancel")}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
