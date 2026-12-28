/**
 * "Old map over today's" (T-215, D-1465), on a scan's or an item's
 * screen: a person lines the scanned map up with the ground in the Allmaps
 * Editor (a free website, no account), and pastes or uploads here what it
 * gives, a Georeference Annotation. Oculus reads it, keeps what it says and
 * tells back what the map covers. Nothing shows to visitors until "Show to
 * visitors" is pressed. The server says who may change it.
 */
import { useEffect, useId, useRef, useState } from "react";
import { FileTrigger } from "react-aria-components";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MAX_ANNOTATION_CHARS } from "@oculus/core/old-maps";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { ConfirmPanel } from "./controls";
import { issuesIn } from "./model";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

/** A picture and its old map, as `GET /api/records/:id/old-maps` lists them. */
export interface OldMapPicture {
  readonly fileId: string;
  readonly assetId: string;
  readonly assetTitle: string;
  readonly name: string;
  readonly canEdit: boolean;
  readonly version: number;
  readonly map?: {
    readonly shown: boolean;
    readonly sheets: number;
    readonly points: number;
    readonly across: number;
    readonly down: number;
    readonly fit: number;
    readonly outOfDate?: true;
  };
}

const EDITOR = "https://editor.allmaps.org/";
export const oldMapsKey = (recordId: string) => ["record", recordId, "old-maps"] as const;

/** The refusals said in the panel's own words; the rest as `problemText` says them. */
const PROBLEMS: Readonly<Record<string, string>> = {
  not_json: "oldmap.problem.not_json",
  not_georeference: "oldmap.problem.not_georeference",
  too_long: "oldmap.problem.too_long",
  too_many_maps: "oldmap.problem.too_many_maps",
  too_many_points: "oldmap.problem.too_many_points",
  outline_too_long: "oldmap.problem.outline_too_long",
  too_few_points: "oldmap.problem.too_few_points",
  points_in_line: "oldmap.problem.points_in_line",
  not_on_earth: "oldmap.problem.not_on_earth",
  other_file: "oldmap.problem.other_file",
  other_picture: "oldmap.problem.other_picture",
  picture_too_large: "oldmap.problem.picture_too_large",
  no_picture: "oldmap.problem.no_picture",
  version_conflict: "oldmap.problem.version_conflict",
  not_permitted: "oldmap.problem.not_permitted",
};

function wordsFor(error: unknown): string {
  const code =
    error instanceof ApiError && [403, 409, 422].includes(error.status)
      ? (issuesIn(error.body)[0]?.code ?? error.code)
      : undefined;
  const key = code !== undefined && Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code] : undefined;
  return key === undefined ? problemText(error) : t(key);
}

const miles = (meters: number) => (Math.round((meters / 1609.344) * 10) / 10).toString();
const feet = (meters: number) => Math.round(meters * 3.28084).toLocaleString();

export function OldMapPanel(props: { readonly siteId: string; readonly recordId: string }) {
  const { siteId, recordId } = props;
  const queries = useQueryClient();
  const me = useMe();
  const origin = me.data?.sites.find((s) => s.siteId === siteId)?.publicOrigin ?? undefined;
  const read = useQuery({
    queryKey: oldMapsKey(recordId),
    queryFn: () =>
      api<{ readonly pictures: readonly OldMapPicture[] }>(
        `/api/records/${encodeURIComponent(recordId)}/old-maps`,
        { site: siteId },
      ),
    retry: false,
  });
  const [picked, setPicked] = useState<string>();
  const [typed, setTyped] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const said = useRef<HTMLDivElement>(null);
  const pickId = useId();
  const pasteId = useId();
  const addressId = useId();
  useEffect(() => {
    if (status !== undefined) said.current?.focus();
  }, [status]);

  const pictures = (read.data?.pictures ?? []).filter((p) => p.canEdit || p.map !== undefined);
  if (read.isError && read.error instanceof ApiError && [403, 404].includes(read.error.status)) {
    return null;
  }
  if (read.isPending || (read.isSuccess && pictures.length === 0)) return null;
  const current =
    pictures.find((p) => p.fileId === picked) ??
    pictures.find((p) => p.map !== undefined) ??
    pictures[0];
  const map = current?.map;

  async function send(method: "PUT" | "DELETE", body: Record<string, unknown>, done: string) {
    if (current === undefined || busy) return;
    setBusy(true);
    const path = `/api/old-maps/${encodeURIComponent(current.fileId)}`;
    try {
      if (method === "PUT") {
        await api(path, {
          method,
          site: siteId,
          body: { ...body, expectedVersion: current.version },
        });
      } else {
        await api(`${path}?version=${String(current.version)}`, { method, site: siteId });
      }
      if ("annotation" in body || method === "DELETE") setTyped("");
      setStatus({ tone: "green", text: t(done) });
    } catch (error) {
      setStatus({ tone: "amber", text: wordsFor(error) });
    }
    setAsking(false);
    await queries.invalidateQueries({ queryKey: oldMapsKey(recordId) });
    setBusy(false);
  }

  async function choose(files: FileList | null) {
    const file = files?.[0];
    if (file === undefined) return;
    if (file.size > MAX_ANNOTATION_CHARS) {
      setStatus({ tone: "amber", text: t("oldmap.problem.too_long") });
      return;
    }
    setTyped(await file.text());
  }

  const shownAt =
    origin === undefined || current === undefined
      ? undefined
      : `${origin}/records/${current.assetId}`;
  return (
    <RecordPanel
      titleId="old-map-title"
      title={t("oldmap.title")}
      status={t(
        map === undefined
          ? "oldmap.status.none"
          : map.shown
            ? "oldmap.status.shown"
            : "oldmap.status.hidden",
      )}
      warn={map?.outOfDate === true}
    >
      <p className={styles.meta}>{t("oldmap.help")}</p>
      <div ref={said} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      {read.isError || current === undefined ? (
        <Note tone="amber" alert>
          {problemText(read.error)}
        </Note>
      ) : (
        <>
          {pictures.length > 1 ? (
            <p className={styles.adjustField}>
              <label htmlFor={pickId}>{t("oldmap.picture")}</label>
              <select
                id={pickId}
                value={current.fileId}
                disabled={busy}
                onChange={(e) => {
                  setPicked(e.target.value);
                  setTyped("");
                  setStatus(undefined);
                }}
              >
                {pictures.map((p) => (
                  <option key={p.fileId} value={p.fileId}>
                    {p.map === undefined ? p.name : t("oldmap.picture_lined_up", { name: p.name })}
                  </option>
                ))}
              </select>
            </p>
          ) : null}
          {map === undefined ? null : (
            <>
              <p>
                <strong>{t(map.shown ? "oldmap.now_shown" : "oldmap.now_hidden")}</strong>{" "}
                {t("oldmap.covers", {
                  across: miles(map.across),
                  down: miles(map.down),
                  points: map.points,
                })}{" "}
                {t("oldmap.fit", { feet: feet(map.fit) })}
              </p>
              {map.outOfDate === true ? <Note tone="amber">{t("oldmap.out_of_date")}</Note> : null}
              {map.shown && shownAt !== undefined ? (
                <p>
                  <a
                    href={`${shownAt}?oldmap=${current.fileId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("oldmap.open")}
                  </a>
                </p>
              ) : null}
              {current.canEdit ? (
                <div className={styles.actions}>
                  <Button
                    variant={map.shown ? "secondary" : "primary"}
                    isDisabled={busy}
                    onPress={() =>
                      void send(
                        "PUT",
                        { shown: !map.shown },
                        map.shown ? "oldmap.done_hidden" : "oldmap.done_shown",
                      )
                    }
                  >
                    {t(map.shown ? "oldmap.hide" : "oldmap.show")}
                  </Button>
                  <Button
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() => {
                      setAsking(true);
                    }}
                  >
                    {t("oldmap.remove")}
                  </Button>
                </div>
              ) : null}
              <ConfirmPanel
                isOpen={asking}
                title={t("oldmap.remove_title")}
                confirmLabel={t("oldmap.remove")}
                danger
                busy={busy}
                onConfirm={() => void send("DELETE", {}, "oldmap.done_removed")}
                onCancel={() => {
                  setAsking(false);
                }}
              >
                <p>{t("oldmap.remove_help")}</p>
              </ConfirmPanel>
            </>
          )}
          {current.canEdit ? (
            <>
              <h3>{t(map === undefined ? "oldmap.line_up" : "oldmap.line_up_again")}</h3>
              <ol>
                <li>
                  {t("oldmap.step_open")}{" "}
                  <a href={EDITOR} target="_blank" rel="noopener noreferrer">
                    {t("oldmap.editor")}
                  </a>
                </li>
                <li>
                  {shownAt === undefined ? (
                    t("oldmap.step_no_site")
                  ) : (
                    <>
                      <label htmlFor={addressId}>{t("oldmap.step_address")}</label>
                      <input
                        id={addressId}
                        className={styles.addressBox}
                        readOnly
                        value={`${shownAt}/files/${current.fileId}/iiif/info.json`}
                        onFocus={(e) => {
                          e.currentTarget.select();
                        }}
                      />
                    </>
                  )}
                </li>
                <li>{t("oldmap.step_points")}</li>
                <li>{t("oldmap.step_paste")}</li>
              </ol>
              <label htmlFor={pasteId}>{t("oldmap.paste")}</label>
              <textarea
                id={pasteId}
                className={styles.textarea}
                rows={6}
                spellCheck={false}
                maxLength={MAX_ANNOTATION_CHARS}
                value={typed}
                disabled={busy}
                onChange={(e) => {
                  setTyped(e.target.value);
                }}
              />
              <div className={styles.actions}>
                <Button
                  variant={map === undefined ? "primary" : "secondary"}
                  isDisabled={busy || typed.trim() === ""}
                  onPress={() =>
                    void send(
                      "PUT",
                      { annotation: typed },
                      map?.shown === true ? "oldmap.done_saved_shown" : "oldmap.done_saved",
                    )
                  }
                >
                  {t("oldmap.save")}
                </Button>
                <FileTrigger
                  acceptedFileTypes={[".json", "application/json", "application/ld+json"]}
                  onSelect={(files) => void choose(files)}
                >
                  <Button variant="secondary" isDisabled={busy}>
                    {t("oldmap.choose")}
                  </Button>
                </FileTrigger>
              </div>
            </>
          ) : null}
        </>
      )}
    </RecordPanel>
  );
}
