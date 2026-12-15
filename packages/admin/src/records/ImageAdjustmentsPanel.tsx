/**
 * "Turn and fix the pictures" (S-437c, D-430), on a digital asset's screen:
 * rotate, flip, crop, levels, brightness, contrast, invert and greyscale
 * for each of its pictures, kept as a recipe the server applies wherever
 * the picture is shown. The uploaded file is never changed; "Back as
 * uploaded" removes the recipe. A preview (the server's own rendering of
 * the recipe, made before saving) shows the result first, and "Save for
 * every picture" applies it to all of the item's pictures (scans of a
 * book turned the same way). The server says whether the person may
 * adjust; someone who may not doesn't see the panel.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import {
  applyImageSteps,
  imageAdjustmentKey,
  NO_IMAGE_ADJUSTMENT,
  parseImageAdjustment,
  type ImageAdjustment,
  type ImageOrientationStep,
} from "@oculus/core/image-adjustments";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import settings from "../settings/Settings.module.css";
import { issuesIn } from "./model";
import styles from "./Records.module.css";

interface FileAdjustment {
  readonly fileId: string;
  readonly mediaType: string;
  readonly adjust: ImageAdjustment | null;
  readonly adjustedAt: string | null;
}

interface AdjustmentsView {
  readonly recordId: string;
  readonly files: readonly FileAdjustment[];
  readonly canAdjust: boolean;
}

export const imageAdjustmentsKey = (recordId: string) =>
  ["record", recordId, "image-adjustments"] as const;

/** The refusals the panel says in its own words; the rest as `problemText` says them. */
const PROBLEMS: Readonly<Record<string, string>> = {
  not_permitted: "adjust.problem.not_permitted",
  crop_set: "adjust.problem.crop_set",
};

/** The recipe as the server stores it: only what differs from no change. */
export function recipeJson(a: ImageAdjustment): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (a.turns !== 0) out.turns = a.turns;
  if (a.flip) out.flip = true;
  if (a.angle !== undefined && a.angle !== 0) out.angle = a.angle;
  if (a.crop !== undefined) out.crop = { ...a.crop };
  if (a.greyscale) out.greyscale = true;
  if (a.levels !== undefined) out.levels = { ...a.levels };
  if (a.brightness !== 0) out.brightness = a.brightness;
  if (a.contrast !== 0) out.contrast = a.contrast;
  if (a.invert) out.invert = true;
  return out;
}

/** The address of the server's preview of a recipe for one picture. */
export function previewUrl(recordId: string, fileId: string, a: ImageAdjustment): string {
  const recipe = encodeURIComponent(JSON.stringify(recipeJson(a)));
  return `/api/records/${encodeURIComponent(recordId)}/image-adjustments/${encodeURIComponent(fileId)}/preview?size=medium&recipe=${recipe}`;
}

const STEPS: readonly { readonly step: ImageOrientationStep; readonly label: string }[] = [
  { step: "rotate_left", label: "adjust.rotate_left" },
  { step: "rotate_right", label: "adjust.rotate_right" },
  { step: "rotate_180", label: "adjust.rotate_180" },
  { step: "flip_horizontal", label: "adjust.flip_horizontal" },
  { step: "flip_vertical", label: "adjust.flip_vertical" },
];

/** A whole number from a field, clamped; the fallback for one that isn't. */
function whole(text: string, min: number, max: number, fallback: number): number {
  const n = Number(text);
  if (text.trim() === "" || !Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function NumberField(props: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
  readonly disabled: boolean;
  readonly onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <span className={styles.adjustField}>
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        type="number"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        disabled={props.disabled}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (e.target.value.trim() !== "" && Number.isFinite(n)) {
            props.onChange(Math.min(props.max, Math.max(props.min, n)));
          }
        }}
      />
    </span>
  );
}

export function ImageAdjustmentsPanel(props: {
  readonly siteId: string;
  readonly recordId: string;
}) {
  const queries = useQueryClient();
  const read = useQuery({
    queryKey: imageAdjustmentsKey(props.recordId),
    queryFn: () =>
      api<AdjustmentsView>(`/api/records/${encodeURIComponent(props.recordId)}/image-adjustments`, {
        site: props.siteId,
      }),
    retry: false,
  });
  const [picked, setPicked] = useState<string>();
  const [draft, setDraft] = useState<ImageAdjustment>(NO_IMAGE_ADJUSTMENT);
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  // The preview address that failed to load, so a changed recipe tries again.
  const [failedUrl, setFailedUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const pickId = useId();

  const files = read.data?.files ?? [];
  const current = files.find((f) => f.fileId === picked) ?? files[0];
  const saved = current?.adjust ?? NO_IMAGE_ADJUSTMENT;

  // A new picture chosen (or the saved recipe changed): start again from
  // what is saved, adjusted while rendering (React's "information from
  // previous renders"), never in an effect.
  const savedKey = `${current?.fileId ?? ""}:${imageAdjustmentKey(saved)}`;
  const [draftFor, setDraftFor] = useState(savedKey);
  if (draftFor !== savedKey) {
    setDraftFor(savedKey);
    setDraft(saved);
  }
  useEffect(() => {
    if (status !== undefined) statusRef.current?.focus();
  }, [status]);

  async function send(body: Record<string, unknown>, done: string) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    let result: { tone: "green" | "amber"; text: string };
    try {
      await api(`/api/records/${encodeURIComponent(props.recordId)}/image-adjustments`, {
        method: "PUT",
        body,
        site: props.siteId,
      });
      result = { tone: "green", text: t(done) };
    } catch (error) {
      const code =
        error instanceof ApiError && (error.status === 422 || error.status === 403)
          ? (issuesIn(error.body)[0]?.code ?? error.code)
          : undefined;
      const key = code !== undefined && Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code] : undefined;
      result = { tone: "amber", text: key === undefined ? problemText(error) : t(key) };
    }
    await queries.invalidateQueries({ queryKey: imageAdjustmentsKey(props.recordId) });
    setStatus(result);
    setBusy(false);
    sending.current = false;
  }

  // Out of sight, not theirs to change, or no pictures: nothing to show here.
  if (read.isError && read.error instanceof ApiError && [403, 404].includes(read.error.status)) {
    return null;
  }
  if (read.isSuccess && (!read.data.canAdjust || read.data.files.length === 0)) return null;

  const changed = imageAdjustmentKey(draft) !== imageAdjustmentKey(saved);
  const checked = parseImageAdjustment(recipeJson(draft));
  const crop = draft.crop;
  const set = (change: Partial<Omit<ImageAdjustment, "crop" | "levels" | "angle">>) => {
    setDraft({ ...draft, ...change });
  };
  /** The crop set, or taken off (no key left behind). */
  const setCrop = (next: ImageAdjustment["crop"]) => {
    const rest: ImageAdjustment = {
      turns: draft.turns,
      flip: draft.flip,
      ...(draft.angle === undefined ? {} : { angle: draft.angle }),
      brightness: draft.brightness,
      contrast: draft.contrast,
      invert: draft.invert,
      greyscale: draft.greyscale,
      ...(draft.levels === undefined ? {} : { levels: draft.levels }),
    };
    setDraft(next === undefined ? rest : { ...rest, crop: next });
  };
  /** The levels set, or taken off. */
  const setLevels = (next: ImageAdjustment["levels"]) => {
    const rest: ImageAdjustment = {
      turns: draft.turns,
      flip: draft.flip,
      ...(draft.angle === undefined ? {} : { angle: draft.angle }),
      brightness: draft.brightness,
      contrast: draft.contrast,
      invert: draft.invert,
      greyscale: draft.greyscale,
      ...(draft.crop === undefined ? {} : { crop: draft.crop }),
    };
    setDraft(next === undefined ? rest : { ...rest, levels: next });
  };
  const url = current === undefined ? "" : previewUrl(props.recordId, current.fileId, draft);
  const toned = (value: boolean, key: "greyscale" | "invert") => {
    set({ [key]: value });
  };

  return (
    <section className={styles.panel} aria-labelledby="image-adjust-title">
      <h2 id="image-adjust-title" className={styles.sectionTitle}>
        {t("adjust.title")}
      </h2>
      <p className={styles.meta}>{t("adjust.help")}</p>
      <div ref={statusRef} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      {read.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : read.isError ? (
        <Note tone="amber" alert>
          {t("adjust.unreadable", { problem: problemText(read.error) })}
        </Note>
      ) : current === undefined ? null : (
        <>
          {files.length > 1 ? (
            <p className={styles.adjustField}>
              <label htmlFor={pickId}>{t("adjust.picture")}</label>
              <select
                id={pickId}
                value={current.fileId}
                disabled={busy}
                onChange={(e) => {
                  setPicked(e.target.value);
                }}
              >
                {files.map((f, i) => (
                  <option key={f.fileId} value={f.fileId}>
                    {t(f.adjust === null ? "adjust.picture_n" : "adjust.picture_n_adjusted", {
                      n: String(i + 1),
                    })}
                  </option>
                ))}
              </select>
            </p>
          ) : null}
          <div className={styles.adjustRow} role="group" aria-label={t("adjust.turn_group")}>
            {STEPS.map(({ step, label }) => (
              <Button
                key={step}
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  setDraft(applyImageSteps(draft, [step]));
                }}
              >
                {t(label)}
              </Button>
            ))}
          </div>
          {crop !== undefined ? <p className={styles.meta}>{t("adjust.crop_turn_note")}</p> : null}
          <div className={styles.adjustRow} role="group" aria-label={t("adjust.straighten_group")}>
            <NumberField
              label={t("adjust.straighten")}
              value={draft.angle ?? 0}
              min={-10}
              max={10}
              step={0.1}
              disabled={busy}
              onChange={(angle) => {
                // A straightened picture is cut again: its crop is taken off (S-437d).
                const rounded = Math.round(angle * 100) / 100;
                const rest: ImageAdjustment = {
                  turns: draft.turns,
                  flip: draft.flip,
                  brightness: draft.brightness,
                  contrast: draft.contrast,
                  invert: draft.invert,
                  greyscale: draft.greyscale,
                  ...(draft.levels === undefined ? {} : { levels: draft.levels }),
                };
                setDraft(rounded === 0 ? rest : { ...rest, angle: rounded });
              }}
            />
          </div>
          <div className={styles.adjustRow} role="group" aria-label={t("adjust.tone_group")}>
            <CheckboxField
              isSelected={draft.greyscale}
              isDisabled={busy}
              onChange={(v) => {
                toned(v, "greyscale");
              }}
            >
              <CheckboxButton className={settings.check}>
                <span className={settings.box} aria-hidden="true" />
                {t("adjust.greyscale")}
              </CheckboxButton>
            </CheckboxField>
            <CheckboxField
              isSelected={draft.invert}
              isDisabled={busy}
              onChange={(v) => {
                toned(v, "invert");
              }}
            >
              <CheckboxButton className={settings.check}>
                <span className={settings.box} aria-hidden="true" />
                {t("adjust.invert")}
              </CheckboxButton>
            </CheckboxField>
            <NumberField
              label={t("adjust.brightness")}
              value={draft.brightness}
              min={-100}
              max={100}
              disabled={busy}
              onChange={(brightness) => {
                set({ brightness: Math.round(brightness) });
              }}
            />
            <NumberField
              label={t("adjust.contrast")}
              value={draft.contrast}
              min={-100}
              max={100}
              disabled={busy}
              onChange={(contrast) => {
                set({ contrast: Math.round(contrast) });
              }}
            />
          </div>
          <div className={styles.adjustRow} role="group" aria-label={t("adjust.levels_group")}>
            <CheckboxField
              isSelected={draft.levels !== undefined}
              isDisabled={busy}
              onChange={(on) => {
                setLevels(on ? { black: 0, white: 255, gamma: 1 } : undefined);
              }}
            >
              <CheckboxButton className={settings.check}>
                <span className={settings.box} aria-hidden="true" />
                {t("adjust.levels")}
              </CheckboxButton>
            </CheckboxField>
            {draft.levels === undefined ? null : (
              <>
                <NumberField
                  label={t("adjust.levels_black")}
                  value={draft.levels.black}
                  min={0}
                  max={254}
                  disabled={busy}
                  onChange={(black) => {
                    setLevels({ ...(draft.levels ?? { white: 255, gamma: 1 }), black });
                  }}
                />
                <NumberField
                  label={t("adjust.levels_white")}
                  value={draft.levels.white}
                  min={1}
                  max={255}
                  disabled={busy}
                  onChange={(white) => {
                    setLevels({ ...(draft.levels ?? { black: 0, gamma: 1 }), white });
                  }}
                />
                <NumberField
                  label={t("adjust.levels_gamma")}
                  value={draft.levels.gamma}
                  min={0.1}
                  max={10}
                  step={0.1}
                  disabled={busy}
                  onChange={(gamma) => {
                    setLevels({ ...(draft.levels ?? { black: 0, white: 255 }), gamma });
                  }}
                />
              </>
            )}
          </div>
          <div className={styles.adjustRow} role="group" aria-label={t("adjust.crop_group")}>
            <CheckboxField
              isSelected={crop !== undefined}
              isDisabled={busy}
              onChange={(on) => {
                setCrop(on ? { x: 0, y: 0, width: 100, height: 100 } : undefined);
              }}
            >
              <CheckboxButton className={settings.check}>
                <span className={settings.box} aria-hidden="true" />
                {t("adjust.crop")}
              </CheckboxButton>
            </CheckboxField>
            {crop === undefined
              ? null
              : (["x", "y", "width", "height"] as const).map((side) => (
                  <NumberField
                    key={side}
                    label={t(`adjust.crop_${side}`)}
                    value={crop[side]}
                    min={side === "x" || side === "y" ? 0 : 1}
                    max={30_000}
                    disabled={busy}
                    onChange={(value) => {
                      setCrop({
                        ...crop,
                        [side]: whole(
                          String(value),
                          side === "x" || side === "y" ? 0 : 1,
                          30_000,
                          crop[side],
                        ),
                      });
                    }}
                  />
                ))}
          </div>
          <figure className={styles.adjustPreview}>
            {!checked.ok ? (
              <Note tone="amber">{t("adjust.not_a_recipe")}</Note>
            ) : failedUrl === url ? (
              <Note tone="amber">{t("adjust.preview_failed")}</Note>
            ) : (
              <img
                src={url}
                alt={t("adjust.preview_alt")}
                onError={() => {
                  setFailedUrl(url);
                }}
              />
            )}
            <figcaption className={styles.meta}>
              {t(changed ? "adjust.preview_unsaved" : "adjust.preview_saved")}
            </figcaption>
          </figure>
          <div className={styles.adjustRow}>
            <Button
              variant="primary"
              isDisabled={busy || !changed || !checked.ok}
              onPress={() =>
                void send(
                  { fileId: current.fileId, adjust: recipeJson(draft) },
                  "adjust.done.saved",
                )
              }
            >
              {t("adjust.save")}
            </Button>
            {files.length > 1 ? (
              <Button
                variant="secondary"
                isDisabled={busy || !checked.ok}
                onPress={() =>
                  void send({ all: true, adjust: recipeJson(draft) }, "adjust.done.saved_all")
                }
              >
                {t("adjust.save_all")}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              isDisabled={busy || current.adjust === null}
              onPress={() =>
                void send({ fileId: current.fileId, reset: true }, "adjust.done.reset")
              }
            >
              {t("adjust.reset")}
            </Button>
            {changed ? (
              <Button
                variant="link"
                isDisabled={busy}
                onPress={() => {
                  setDraft(saved);
                }}
              >
                {t("adjust.undo")}
              </Button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
