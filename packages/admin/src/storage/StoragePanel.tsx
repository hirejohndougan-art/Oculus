/**
 * A record's storage on its page (T-133f3, D-290): where it is now (with
 * its folder or position) and "Calculate extent", which adds up the boxes
 * it and everything filed under it sit in, as a draft for the extent field.
 * Staff-only; shown only when the server answers (it decides who may see).
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { containerPath } from "./Container";
import { errorText } from "./Storage";
import { STORAGE_KEY, boxPlaces, useRecordHeads, useStorage } from "./queries";
import { t } from "../i18n";
import { tx } from "../tx";

interface RecordStorage {
  readonly whereabouts: {
    readonly current: { readonly id: string };
    readonly currentLabel: string;
    readonly position: string | null;
    readonly since: string;
    readonly away: boolean;
  } | null;
  /** Its moves, oldest first. */
  readonly history?: readonly { readonly authorisedBy?: string }[];
}

interface LinkReply {
  readonly applied: boolean;
  readonly made: readonly string[];
  readonly placed: readonly { readonly recordId: string; readonly label: string }[];
  readonly unplaced: readonly {
    readonly recordId: string;
    readonly text: string;
    readonly reason: string;
  }[];
}

const REASONS: Readonly<Record<string, string>> = {
  get unreadable() {
    return t("admin.storage.storage_panel.the_text_isn_t_a_list");
  },
  get ambiguous() {
    return t("admin.storage.storage_panel.two_containers_there_match");
  },
  get already_placed() {
    return t("admin.storage.storage_panel.it_already_has_a_location");
  },
  get too_deep() {
    return t("admin.storage.storage_panel.there_are_no_more_storage_levels");
  },
  get name_taken() {
    return t("admin.storage.storage_panel.a_place_there_already_has_that");
  },
  get too_many() {
    return t("admin.storage.storage_panel.too_many_new_containers_at_once");
  },
};

/** "Box 1; Folder 2" text into containers (T-133e3): check first, then do it. */
function LinkText(props: { readonly recordId: string }) {
  const storage = useStorage();
  const queries = useQueryClient();
  const [placeId, setPlace] = useState("");
  const [movedOn, setDay] = useState("");
  const [reply, setReply] = useState<LinkReply | null>(null);
  const heads = useRecordHeads(reply?.unplaced.map((u) => u.recordId) ?? []);
  // A changed place or day needs a new check before anything is done.
  const setPlaceId = (v: string) => {
    setPlace(v);
    setReply(null);
  };
  const setMovedOn = (v: string) => {
    setDay(v);
    setReply(null);
  };
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const view = storage.data;
  if (view === undefined) return null;
  const places = boxPlaces(view);

  async function send(apply: boolean) {
    setBusy(true);
    setProblem(null);
    try {
      const link = { placeId, recordId: props.recordId, movedOn: movedOn.trim(), apply };
      const answer = await api<LinkReply>("/api/storage/text-links", {
        method: "POST",
        body: {
          link:
            apply && reply !== null
              ? { ...link, expect: { made: reply.made.length, placed: reply.placed.length } }
              : link,
        },
      });
      setReply(answer);
      if (apply) {
        await queries.invalidateQueries({ queryKey: STORAGE_KEY });
        await queries.invalidateQueries({ queryKey: ["record-storage"] });
      }
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>
        {t("admin.storage.storage_panel.place_in_boxes_from_the")}
      </legend>
      <p className={styles.meta}>
        {t("admin.storage.storage_panel.for_this_record_and_everything_filed")}
      </p>
      <Choice
        label={t("admin.storage.storage_panel.on_which_shelf_or_place")}
        value={placeId}
        options={places}
        onChange={setPlaceId}
      />
      <TextInput
        label={t("admin.storage.storage_panel.day_they_were_placed")}
        value={movedOn}
        onChange={setMovedOn}
        maxLength={10}
        help={t("admin.storage.storage_panel.yyyy_mm_dd")}
      />
      <div className={styles.actions}>
        <Button
          variant="secondary"
          onPress={() => void send(false)}
          isDisabled={busy || placeId === ""}
        >
          {t("admin.storage.storage_panel.check")}
        </Button>
        {reply !== null && !reply.applied && reply.placed.length > 0 ? (
          <Button variant="primary" onPress={() => void send(true)} isDisabled={busy}>
            {t("admin.storage.storage_panel.do_it")}
          </Button>
        ) : null}
      </div>
      {reply === null ? null : (
        <div role="status">
          <p>
            {t(
              reply.applied
                ? "admin.storage.storage_panel.made_and_placed"
                : "admin.storage.storage_panel.would_make_and_place",
              { made: reply.made.length, placed: reply.placed.length },
            )}
          </p>
          {reply.made.length === 0 ? null : (
            <ul
              className={styles.parts}
              aria-label={t("admin.storage.storage_panel.new_containers")}
            >
              {reply.made.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
          {reply.unplaced.length === 0 ? null : (
            <>
              <p>{t("admin.storage.storage_panel.left_for_you_to_place")}</p>
              <ul className={styles.parts} aria-label={t("admin.storage.storage_panel.not_placed")}>
                {reply.unplaced.map((u) => (
                  <li key={u.recordId}>
                    {heads.get(u.recordId)?.title ?? t("admin.storage.storage_panel.a_record")}:
                    &ldquo;{u.text}&rdquo;, {REASONS[u.reason] ?? u.reason}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </fieldset>
  );
}

interface ExtentFound {
  readonly containers: number;
  readonly withoutProfile: number;
  readonly cubicFeet: number;
  readonly notInContainers: number;
  readonly draft: string | null;
}

export function StoragePanel(props: { readonly recordId: string }) {
  const enc = encodeURIComponent(props.recordId);
  const where = useQuery({
    queryKey: ["record-storage", props.recordId],
    queryFn: () => api<RecordStorage>(`/api/records/${enc}/storage`),
    retry: false,
  });
  const [extent, setExtent] = useState<ExtentFound | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (where.data === undefined) return null;
  const w = where.data.whereabouts;
  // Who authorised its latest move (S-634).
  const authorisedBy = where.data.history?.at(-1)?.authorisedBy;

  async function calculate() {
    setBusy(true);
    setProblem(null);
    try {
      setExtent(await api<ExtentFound>(`/api/records/${enc}/extent`));
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <RecordPanel
      titleId="storage-title"
      title={t("admin.storage.storage_panel.storage")}
      status={
        w === null
          ? t("records.facts.no_place")
          : [w.currentLabel, w.position].filter(Boolean).join(", ")
      }
    >
      {w === null ? (
        <p className={styles.meta}>{t("admin.storage.storage_panel.no_location_recorded_yet")}</p>
      ) : (
        <p>
          {tx("admin.storage.storage_panel.link_what_since_since_what2", {
            link: <TextLink href={containerPath(w.current.id)}>{w.currentLabel}</TextLink>,
            what: w.position === null ? "" : `, ${w.position}`,
            since: w.since,
            what2: w.away ? t("admin.storage.storage_panel.away_from_its_usual_place") : "",
          })}
          {authorisedBy === undefined
            ? ""
            : t("admin.storage.storage_panel.authorised_by", { name: authorisedBy })}
        </p>
      )}
      <Button variant="secondary" onPress={() => void calculate()} isDisabled={busy}>
        {t("admin.storage.storage_panel.calculate_extent")}
      </Button>
      {extent === null ? null : extent.draft === null ? (
        <p role="status">{t("admin.storage.storage_panel.none_of_this_or_what")}</p>
      ) : (
        <p role="status">
          {tx("admin.storage.storage_panel.draft_extent_name_copy_it_into", {
            name: <strong>{extent.draft}</strong>,
            what:
              extent.notInContainers > 0
                ? ` ${t("admin.storage.storage_panel.not_in_containers_of_the_records", { notInContainers: extent.notInContainers })}`
                : "",
          })}
        </p>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <LinkText recordId={props.recordId} />
    </RecordPanel>
  );
}
