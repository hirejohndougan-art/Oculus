/**
 * "Picture size and watermark" (T-158b2, D-432, D-436): a largest public
 * side and a watermark for a site (in its settings) or a record (an item, a
 * collection or a digital asset, on its screen). The nearest setting
 * applies to a digital asset's pictures: the asset's own, else its item's,
 * else the collections above, else the site's. With none, the public sees
 * full size and no watermark. The panel says what applies here now, and
 * the server says whether the person may change it (`records.publish` on a
 * record, `site.settings` on a site); someone who may not sees it read-only.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { issuesIn } from "./model";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

interface Watermark {
  readonly kind: "name" | "logo";
  readonly position: "bottom_right" | "bottom_left" | "top_right" | "top_left" | "center";
  readonly opacity: number;
}

interface Rights {
  readonly largestSide?: number;
  readonly watermark?: Watermark;
}

interface RightsView {
  readonly target: "site" | "record";
  readonly id: string;
  readonly largestSide: number | null;
  readonly watermark: Watermark | null;
  readonly setAt: string | null;
  readonly applies: Rights;
  readonly canChange: boolean;
}

export type ImageRightsTarget = { readonly siteId: string } | { readonly recordId: string };

const POSITIONS: readonly Watermark["position"][] = [
  "bottom_right",
  "bottom_left",
  "top_right",
  "top_left",
  "center",
];

function pathOf(target: ImageRightsTarget): string {
  return "siteId" in target
    ? `/api/sites/${encodeURIComponent(target.siteId)}/image-rights`
    : `/api/records/${encodeURIComponent(target.recordId)}/image-rights`;
}

export const imageRightsKey = (target: ImageRightsTarget) =>
  [
    "image-rights",
    "siteId" in target ? `site:${target.siteId}` : `record:${target.recordId}`,
  ] as const;

/** What applies, in words. */
export function appliesText(rights: Rights): string {
  const side =
    rights.largestSide === undefined
      ? t("image_rights.full_size")
      : t("image_rights.at_most", { side: rights.largestSide.toLocaleString("en-US") });
  const mark =
    rights.watermark === undefined
      ? t("image_rights.no_watermark")
      : t(
          rights.watermark.kind === "name"
            ? "image_rights.watermark_name"
            : "image_rights.watermark_logo",
          {
            where: t(`image_rights.position.${rights.watermark.position}`),
            opacity: String(rights.watermark.opacity),
          },
        );
  return t("image_rights.applies", { side, mark });
}

export function ImageRightsPanel(props: {
  readonly siteId: string;
  readonly target: ImageRightsTarget;
}) {
  const queries = useQueryClient();
  const read = useQuery({
    queryKey: imageRightsKey(props.target),
    queryFn: () => api<RightsView>(pathOf(props.target), { site: props.siteId }),
    retry: false,
  });
  const [capOn, setCapOn] = useState(false);
  const [side, setSide] = useState("2000");
  const [mark, setMark] = useState<"none" | "name" | "logo">("none");
  const [position, setPosition] = useState<Watermark["position"]>("bottom_right");
  const [opacity, setOpacity] = useState("40");
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const ids = { cap: useId(), side: useId(), mark: useId(), position: useId(), opacity: useId() };

  // The form starts from what is set here, again whenever that changes
  // (adjusted while rendering, never in an effect).
  const stored = read.data;
  const storedKey =
    stored === undefined ? "" : JSON.stringify([stored.largestSide, stored.watermark]);
  const [formFor, setFormFor] = useState("");
  if (stored !== undefined && formFor !== storedKey) {
    setFormFor(storedKey);
    setCapOn(stored.largestSide !== null);
    setSide(String(stored.largestSide ?? 2000));
    setMark(stored.watermark?.kind ?? "none");
    setPosition(stored.watermark?.position ?? "bottom_right");
    setOpacity(String(stored.watermark?.opacity ?? 40));
  }
  useEffect(() => {
    if (status !== undefined) statusRef.current?.focus();
  }, [status]);

  async function save() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    let result: { tone: "green" | "amber"; text: string };
    try {
      await api(pathOf(props.target), {
        method: "PUT",
        site: props.siteId,
        body: {
          largestSide: capOn ? Number(side) : null,
          watermark: mark === "none" ? null : { kind: mark, position, opacity: Number(opacity) },
        },
      });
      result = { tone: "green", text: t("image_rights.done") };
    } catch (error) {
      const code =
        error instanceof ApiError && error.status === 422
          ? issuesIn(error.body)[0]?.code
          : undefined;
      result = {
        tone: "amber",
        text:
          code === "bad_largest_side"
            ? t("image_rights.problem.side")
            : code === "bad_watermark"
              ? t("image_rights.problem.watermark")
              : problemText(error),
      };
    }
    await queries.invalidateQueries({ queryKey: imageRightsKey(props.target) });
    setStatus(result);
    setBusy(false);
    sending.current = false;
  }

  if (read.isError && read.error instanceof ApiError && [403, 404].includes(read.error.status)) {
    return null;
  }
  const disabled = busy || read.data?.canChange !== true;

  return (
    <RecordPanel
      titleId={`${ids.cap}-title`}
      title={t("image_rights.title")}
      status={
        stored === undefined
          ? undefined
          : t(
              stored.largestSide === null && stored.watermark === null
                ? "records.panel.nothing_set"
                : "records.panel.set_here",
            )
      }
    >
      <p className={styles.meta}>
        {t("siteId" in props.target ? "image_rights.help_site" : "image_rights.help_record")}
      </p>
      <div ref={statusRef} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      {read.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : read.data === undefined ? (
        <Note tone="amber" alert>
          {t("image_rights.unreadable", { problem: problemText(read.error) })}
        </Note>
      ) : (
        <>
          <p>{appliesText(read.data.applies)}</p>
          {read.data.canChange ? null : (
            <p className={styles.meta}>{t("image_rights.read_only")}</p>
          )}
          <div className={styles.adjustRow}>
            <span className={styles.adjustField}>
              <label htmlFor={ids.cap}>{t("image_rights.size")}</label>
              <select
                id={ids.cap}
                value={capOn ? "cap" : "full"}
                disabled={disabled}
                onChange={(e) => {
                  setCapOn(e.target.value === "cap");
                }}
              >
                <option value="full">{t("image_rights.size_full")}</option>
                <option value="cap">{t("image_rights.size_cap")}</option>
              </select>
            </span>
            {capOn ? (
              <span className={styles.adjustField}>
                <label htmlFor={ids.side}>{t("image_rights.side")}</label>
                <input
                  id={ids.side}
                  type="number"
                  min={200}
                  max={30000}
                  step={1}
                  value={side}
                  disabled={disabled}
                  onChange={(e) => {
                    setSide(e.target.value);
                  }}
                />
              </span>
            ) : null}
          </div>
          <div className={styles.adjustRow}>
            <span className={styles.adjustField}>
              <label htmlFor={ids.mark}>{t("image_rights.watermark")}</label>
              <select
                id={ids.mark}
                value={mark}
                disabled={disabled}
                onChange={(e) => {
                  setMark(e.target.value as "none" | "name" | "logo");
                }}
              >
                <option value="none">{t("image_rights.watermark_none")}</option>
                <option value="name">{t("image_rights.watermark_kind_name")}</option>
                <option value="logo">{t("image_rights.watermark_kind_logo")}</option>
              </select>
            </span>
            {mark === "none" ? null : (
              <>
                <span className={styles.adjustField}>
                  <label htmlFor={ids.position}>{t("image_rights.where")}</label>
                  <select
                    id={ids.position}
                    value={position}
                    disabled={disabled}
                    onChange={(e) => {
                      setPosition(e.target.value as Watermark["position"]);
                    }}
                  >
                    {POSITIONS.map((p) => (
                      <option key={p} value={p}>
                        {t(`image_rights.position.${p}`)}
                      </option>
                    ))}
                  </select>
                </span>
                <span className={styles.adjustField}>
                  <label htmlFor={ids.opacity}>{t("image_rights.opacity")}</label>
                  <input
                    id={ids.opacity}
                    type="number"
                    min={10}
                    max={100}
                    step={1}
                    value={opacity}
                    disabled={disabled}
                    onChange={(e) => {
                      setOpacity(e.target.value);
                    }}
                  />
                </span>
              </>
            )}
          </div>
          {read.data.canChange ? (
            <div className={styles.adjustRow}>
              <Button variant="primary" isDisabled={busy} onPress={() => void save()}>
                {t("image_rights.save")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </RecordPanel>
  );
}
