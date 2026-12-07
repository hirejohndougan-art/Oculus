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
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { containerPath } from "./Container";
import { errorText } from "./Storage";
import { STORAGE_KEY, useRecordHeads, useStorage } from "./queries";

interface RecordStorage {
  readonly whereabouts: {
    readonly current: { readonly id: string };
    readonly currentLabel: string;
    readonly position: string | null;
    readonly since: string;
    readonly away: boolean;
  } | null;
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
  unreadable: 'the text isn\'t a list like "Box 1; Folder 2"',
  ambiguous: "two containers there match",
  already_placed: "it already has a location",
  too_deep: "there are no more storage levels below",
  name_taken: "a place there already has that name",
  too_many: "too many new containers at once",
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
  // Every path worked out once (a map, not a walk per location).
  const byId = new Map(view.locations.map((l) => [l.location.id, l.location]));
  const paths = new Map<string, string>();
  const pathOf = (id: string): string => {
    const known = paths.get(id);
    if (known !== undefined) return known;
    const l = byId.get(id);
    if (l === undefined) return "";
    const path =
      l.parentId === undefined || l.parentId === id ? l.name : `${pathOf(l.parentId)} › ${l.name}`;
    paths.set(id, path);
    return path;
  };
  const deepest = view.levels.levels.length - 1;
  const places = view.locations
    .map((l) => l.location)
    .filter((l) => l.kind !== "external" && l.level !== undefined && l.level < deepest)
    .map((l) => ({ id: l.id, label: pathOf(l.id) }))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));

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
      <legend className={styles.legend}>Place in boxes from the storage-location text</legend>
      <p className={styles.meta}>
        For this record and everything filed under it: text like &ldquo;Box 1; Folder 2&rdquo; in
        the storage location becomes containers on the place you choose. Records that already have a
        location are left alone.
      </p>
      <Choice
        label="On which shelf or place"
        value={placeId}
        options={places}
        onChange={setPlaceId}
      />
      <TextInput
        label="Day they were placed"
        value={movedOn}
        onChange={setMovedOn}
        maxLength={10}
        help="YYYY-MM-DD"
      />
      <div className={styles.actions}>
        <Button
          variant="secondary"
          onPress={() => void send(false)}
          isDisabled={busy || placeId === ""}
        >
          Check
        </Button>
        {reply !== null && !reply.applied && reply.placed.length > 0 ? (
          <Button variant="primary" onPress={() => void send(true)} isDisabled={busy}>
            Do it
          </Button>
        ) : null}
      </div>
      {reply === null ? null : (
        <div role="status">
          <p>
            {reply.applied ? "Done: " : "It would "}
            {reply.applied ? "made" : "make"} {reply.made.length} container
            {reply.made.length === 1 ? "" : "s"} and {reply.applied ? "placed" : "place"}{" "}
            {reply.placed.length} record{reply.placed.length === 1 ? "" : "s"}.
          </p>
          {reply.made.length === 0 ? null : (
            <ul className={styles.parts} aria-label="New containers">
              {reply.made.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
          {reply.unplaced.length === 0 ? null : (
            <>
              <p>Left for you to place:</p>
              <ul className={styles.parts} aria-label="Not placed">
                {reply.unplaced.map((u) => (
                  <li key={u.recordId}>
                    {heads.get(u.recordId)?.title ?? "A record"}: &ldquo;{u.text}&rdquo;,{" "}
                    {REASONS[u.reason] ?? u.reason}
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
    <section className={styles.panel} aria-labelledby="storage-title">
      <h2 id="storage-title" className={styles.sectionTitle}>
        Storage
      </h2>
      {w === null ? (
        <p className={styles.meta}>No location recorded yet.</p>
      ) : (
        <p>
          <TextLink href={containerPath(w.current.id)}>{w.currentLabel}</TextLink>
          {w.position === null ? "" : `, ${w.position}`} since {w.since}
          {w.away ? " (away from its usual place)" : ""}
        </p>
      )}
      <Button variant="secondary" onPress={() => void calculate()} isDisabled={busy}>
        Calculate extent
      </Button>
      {extent === null ? null : extent.draft === null ? (
        <p role="status">None of this or what is filed under it is in a container yet.</p>
      ) : (
        <p role="status">
          Draft extent: <strong>{extent.draft}</strong>. Copy it into the extent field if it is
          right.
          {extent.notInContainers > 0
            ? ` ${String(extent.notInContainers)} of the records aren't in a container.`
            : ""}
        </p>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <LinkText recordId={props.recordId} />
    </section>
  );
}
