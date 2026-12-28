/**
 * Turning a photo in the viewer (S-2790): a quarter turn left or right, a
 * flip, any angle by hand, and "Restore", back to the photo as it was
 * uploaded. Anyone may turn it to look. Only "Save", for someone the server
 * lets change the photo, keeps it: as the photo's recipe (D-430), shown
 * everywhere, the file itself never changed.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  NO_IMAGE_ADJUSTMENT,
  applyImageSteps,
  imageAdjustmentKey,
  isNoImageAdjustment,
  type ImageAdjustment,
  type ImageOrientationStep,
} from "@oculus/core/image-adjustments";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import type { PhotoSize } from "./DrawnPhoto";
import { imageAdjustmentsKey, recipeJson, turnedTo } from "./recipes";
import styles from "./PhotoViewer.module.css";

const ICONS = {
  rotate_left: "M4 5v5h5M4.6 10A8 8 0 1 1 4 14",
  rotate_right: "M20 5v5h-5M19.4 10A8 8 0 1 0 20 14",
  flip_horizontal: "M12 3v18M9 7L3 17h6zM15 7l6 10h-6z",
} as const;

export function TurnTools(props: {
  readonly siteId: string;
  /** The digital asset holding it. */
  readonly recordId: string;
  readonly fileId: string;
  /** The recipe it is shown with everywhere now. */
  readonly saved: ImageAdjustment;
  readonly draft: ImageAdjustment;
  /** The file's own size, needed to keep a crop on the same part of the photo. */
  readonly size: PhotoSize | undefined;
  readonly canSave: boolean;
  readonly onDraft: (draft: ImageAdjustment) => void;
}) {
  const { draft, saved } = props;
  const queries = useQueryClient();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  // "Save" goes off once it is done: the keyboard goes to what it says, still
  // inside the viewer, so Escape closes it.
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status !== undefined) said.current?.focus();
  }, [status]);
  const changed = imageAdjustmentKey(draft) !== imageAdjustmentKey(saved);
  const angle = draft.angle ?? 0;
  const show = (next: ImageAdjustment) => {
    setStatus(undefined);
    props.onDraft(next);
  };

  async function save() {
    setBusy(true);
    try {
      await api(`/api/records/${encodeURIComponent(props.recordId)}/image-adjustments`, {
        method: "PUT",
        site: props.siteId,
        body: isNoImageAdjustment(draft)
          ? { fileId: props.fileId, reset: true }
          : { fileId: props.fileId, adjust: recipeJson(draft) },
      });
      setStatus({ tone: "green", text: t("photoviewer.turn.saved") });
      // Wherever its small copies are listed with their recipes.
      await Promise.all([
        queries.invalidateQueries({ queryKey: imageAdjustmentsKey(props.recordId) }),
        queries.invalidateQueries({
          predicate: ({ queryKey }) => queryKey[0] === "record" && queryKey[2] === "scans",
        }),
        queries.invalidateQueries({ queryKey: ["authority-photos"] }),
      ]);
    } catch (error) {
      setStatus({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.turn} role="group" aria-label={t("photoviewer.turn.label")}>
      <div className={styles.turnSteps}>
        {(
          [
            ["rotate_left", "photoviewer.turn.left"],
            ["rotate_right", "photoviewer.turn.right"],
            ["flip_horizontal", "photoviewer.turn.flip"],
          ] satisfies [ImageOrientationStep & keyof typeof ICONS, string][]
        ).map(([step, words]) => (
          <button
            key={step}
            type="button"
            disabled={busy}
            onClick={() => {
              show(applyImageSteps(draft, [step], props.size));
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d={ICONS[step]} />
            </svg>
            {t(words)}
          </button>
        ))}
      </div>
      <p className={styles.turnHand}>
        <label htmlFor={id}>{t("photoviewer.turn.by_hand")}</label>
        <output htmlFor={id}>{t("photoviewer.turn.degrees", { angle })}</output>
        <input
          id={id}
          type="range"
          min={-45}
          max={45}
          step={0.5}
          value={angle}
          disabled={busy}
          aria-valuetext={t("photoviewer.turn.degrees", { angle })}
          onChange={(e) => {
            show(turnedTo(draft, Number(e.target.value)));
          }}
        />
      </p>
      <div className={styles.turnKeep}>
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() => {
            show(NO_IMAGE_ADJUSTMENT);
          }}
        >
          {t("photoviewer.turn.restore")}
        </Button>
        {props.canSave ? (
          <Button variant="primary" isDisabled={busy || !changed} onPress={() => void save()}>
            {t("photoviewer.turn.save")}
          </Button>
        ) : null}
      </div>
      <p className={styles.turnNote}>
        {t(props.canSave ? "photoviewer.turn.note_save" : "photoviewer.turn.note_look")}
        {saved.crop !== undefined && draft.crop === undefined && changed
          ? ` ${t("photoviewer.turn.crop_off")}`
          : null}
      </p>
      <div ref={said} tabIndex={-1} aria-live="polite">
        {status === undefined ? null : (
          <Note tone={status.tone} alert={status.tone === "amber"}>
            {status.text}
          </Note>
        )}
      </div>
    </div>
  );
}
