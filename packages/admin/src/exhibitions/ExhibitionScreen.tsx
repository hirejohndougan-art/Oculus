/**
 * One exhibition (T-154b, D-316): its number, title, type, status, venue,
 * gallery, dates, curators, online exhibit and notes, and the objects
 * shown, each with its section, case, position and display days. Saved
 * whole, from the version read (`If-Match`). Objects and curators are found
 * in the catalog (the items list's search); the server checks every one.
 *
 * STAFF ONLY.
 */
import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, problemText, serverWords } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { BookedNoteLazy } from "../bookings/lazy";
import { BackLink, Button, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import { isRecordId } from "../records/model";
import { ownPlaces, useStorage } from "../storage/queries";
import styles from "../records/Records.module.css";
import {
  EXHIBITIONS_KEY,
  EXHIBITION_STATUSES,
  EXHIBITION_TYPES,
  STATUS_LABELS,
  TYPE_LABELS,
  exhibitionKey,
  moveExhibition,
  saveExhibition,
  useExhibition,
  type Exhibition,
  type ExhibitedObject,
  type ExhibitionView,
} from "./queries";
import { t } from "../i18n";

type Text = Record<
  | "number"
  | "title"
  | "type"
  | "status"
  | "venue"
  | "gallery"
  | "opensOn"
  | "closesOn"
  | "onlineExhibit"
  | "notes"
  | "locationId",
  string
>;

type ObjectRow = Record<
  "recordId" | "section" | "case" | "position" | "onDisplayFrom" | "onDisplayUntil" | "note",
  string
>;

const OBJECT_PARTS = [
  "section",
  "case",
  "position",
  "onDisplayFrom",
  "onDisplayUntil",
  "note",
] as const;
const OBJECT_LABELS: Readonly<Record<(typeof OBJECT_PARTS)[number], string>> = {
  get section() {
    return t("admin.exhibitions.exhibition_screen.section");
  },
  get case() {
    return t("admin.exhibitions.exhibition_screen.case_or_wall");
  },
  get position() {
    return t("admin.exhibitions.exhibition_screen.position");
  },
  get onDisplayFrom() {
    return t("admin.exhibitions.exhibition_screen.on_display_from_yyyy_mm_dd");
  },
  get onDisplayUntil() {
    return t("admin.exhibitions.exhibition_screen.on_display_until_yyyy_mm_dd");
  },
  get note() {
    return t("admin.exhibitions.exhibition_screen.note");
  },
};

function textOf(e: Exhibition | undefined): Text {
  return {
    number: e?.number ?? "",
    title: e?.title ?? "",
    type: e?.type ?? "temporary",
    status: e?.status ?? "planned",
    venue: e?.venue ?? "",
    gallery: e?.gallery ?? "",
    opensOn: e?.opensOn ?? "",
    closesOn: e?.closesOn ?? "",
    onlineExhibit: e?.onlineExhibit ?? "",
    notes: e?.notes ?? "",
    locationId: e?.locationId ?? "",
  };
}

function rowOf(o: ExhibitedObject): ObjectRow {
  return {
    recordId: o.recordId,
    section: o.section ?? "",
    case: o.case ?? "",
    position: o.position ?? "",
    onDisplayFrom: o.onDisplayFrom ?? "",
    onDisplayUntil: o.onDisplayUntil ?? "",
    note: o.note ?? "",
  };
}

/** Only what is filled in, trimmed: an empty box is left out, never sent as "". */
function filled<K extends string>(
  values: Record<K, string>,
  keys: readonly K[],
): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const k of keys) {
    const v = values[k].trim();
    if (v !== "") out[k] = v;
  }
  return out;
}

/** The exhibition to send, from the form. */
export function exhibitionBody(
  text: Text,
  curators: readonly string[],
  objects: readonly ObjectRow[],
): Omit<Exhibition, "id" | "organizationId"> {
  return {
    ...filled(text, [
      "venue",
      "gallery",
      "opensOn",
      "closesOn",
      "onlineExhibit",
      "notes",
      "locationId",
    ] as const),
    number: text.number.trim(),
    title: text.title.trim(),
    type: text.type,
    status: text.status,
    curatorIds: [...curators],
    objects: objects.map((o) => ({ recordId: o.recordId, ...filled(o, OBJECT_PARTS) })),
  };
}

function Form(props: { readonly view: ExhibitionView | undefined }) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  // The version the form is of. What is read again (another person's newer
  // one) is taken only while nothing here was changed: else the save is
  // refused, never put over theirs (S-1980).
  const [view, setView] = useState(props.view);
  const [text, setText] = useState<Text>(textOf(view?.exhibition));
  const [curators, setCurators] = useState<string[]>([...(view?.exhibition.curatorIds ?? [])]);
  const [objects, setObjects] = useState<ObjectRow[]>((view?.exhibition.objects ?? []).map(rowOf));
  const [names, setNames] = useState<Record<string, string>>({ ...(view?.titles ?? {}) });
  const [status, setStatus] = useState<{
    tone: "green" | "amber";
    text: string;
    issues?: string[];
  }>();
  const [busy, setBusy] = useState(false);
  const now = JSON.stringify(exhibitionBody(text, curators, objects));
  const [kept, setKept] = useState(now);
  const changed = now !== kept;
  function take(next: ExhibitionView) {
    const e = next.exhibition;
    const rows = e.objects.map(rowOf);
    setView(next);
    setText(textOf(e));
    setCurators([...e.curatorIds]);
    setObjects(rows);
    setNames((n) => ({ ...n, ...(next.titles ?? {}) }));
    setKept(JSON.stringify(exhibitionBody(textOf(e), e.curatorIds, rows)));
  }
  if (
    props.view !== undefined &&
    view !== undefined &&
    props.view.version > view.version &&
    !changed &&
    !busy
  ) {
    take(props.view);
  }
  const set = (key: keyof Text) => (v: string) => {
    setText({ ...text, [key]: v });
  };
  const nameOf = (id: string) => names[id] ?? id;
  const storage = useStorage();
  // By path: every room may have its "Shelf 1".
  const places = useMemo(
    () => (storage.data === undefined ? [] : ownPlaces(storage.data)),
    [storage.data],
  );

  async function move(action: "install" | "close") {
    if (view === undefined) return;
    if (changed) {
      // Only what is saved moves, and what is typed would go (S-1981).
      setStatus({ tone: "amber", text: t("admin.exhibitions.exhibition_screen.save_first") });
      return;
    }
    setBusy(true);
    setStatus(undefined);
    try {
      const done = await moveExhibition(view.exhibition.id, action, view.version);
      // The server may have filled in the opening or closing day too.
      take(done.view);
      queries.setQueryData(exhibitionKey(done.view.exhibition.id), done.view);
      await queries.invalidateQueries({ queryKey: EXHIBITIONS_KEY });
      const leftOut = done.left.map((l) => nameOf(l.recordId));
      setStatus({
        tone: "green",
        text: `${action === "install" ? t("admin.exhibitions.exhibition_screen.installed") : t("admin.exhibitions.exhibition_screen.closed")}: ${String(done.moved.length)} ${t(
          "admin.exhibitions.exhibition_screen.objects_moved",
          { count: done.moved.length },
        )}${leftOut.length === 0 ? "" : `; ${t("admin.exhibitions.exhibition_screen.left_where_they_were_left_out", { leftOut: leftOut.join(", ") })}`}.`,
      });
    } catch (error) {
      setStatus({
        tone: "amber",
        text: t("admin.exhibitions.exhibition_screen.nothing_moved_problem", {
          problem:
            error instanceof ApiError && error.status === 412
              ? t("admin.exhibitions.exhibition_screen.someone_else_saved_this_exhibition_since")
              : serverWords(error),
        }),
      });
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setStatus(undefined);
    const sent = now;
    try {
      const saved = await saveExhibition(
        exhibitionBody(text, curators, objects),
        view?.exhibition.id,
        view?.version ?? 0,
      );
      setView(saved);
      setKept(sent);
      queries.setQueryData(exhibitionKey(saved.exhibition.id), saved);
      await queries.invalidateQueries({ queryKey: EXHIBITIONS_KEY });
      if (view === undefined) {
        await navigate(`/exhibitions/${saved.exhibition.id}`, { replace: true });
        return;
      }
      setStatus({ tone: "green", text: t("admin.exhibitions.exhibition_screen.saved") });
    } catch (error) {
      const issues =
        error instanceof ApiError && Array.isArray(error.body.issues)
          ? (error.body.issues as { path?: unknown[]; message?: unknown }[]).map(
              (i) =>
                `${Array.isArray(i.path) ? i.path.join(" › ") : ""}: ${typeof i.message === "string" ? i.message : ""}`,
            )
          : [];
      setStatus({
        tone: "amber",
        text:
          error instanceof ApiError && error.status === 412
            ? t("admin.exhibitions.exhibition_screen.someone_else_saved_this_exhibition_since")
            : t("admin.exhibitions.exhibition_screen.not_saved_problem", {
                problem: problemText(error),
              }),
        issues,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <BackLink href="/exhibitions">
        {t("admin.exhibitions.exhibition_screen.back_to_exhibitions")}
      </BackLink>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>
            {view === undefined
              ? t("admin.exhibitions.exhibition_screen.new_exhibition")
              : view.exhibition.title}
          </h1>
          <p className={styles.lead}>
            {view === undefined
              ? t("admin.exhibitions.exhibition_screen.an_exhibition_in_the_building")
              : t("admin.exhibitions.exhibition_screen.number_version_version", {
                  number: view.exhibition.number,
                  version: view.version,
                })}
          </p>
        </div>
      </div>

      {view !== undefined && view.overlaps.length > 0 ? (
        <Note tone="amber">
          {t("admin.exhibitions.exhibition_screen.also_shown_at_the_same")}{" "}
          {view.overlaps
            .map((o) =>
              t("admin.exhibitions.exhibition_screen.record_id_in_title_number", {
                recordId: nameOf(o.recordId),
                title: o.title,
                number: o.number,
              }),
            )
            .join("; ")}
          .
        </Note>
      ) : null}
      {/* Everything else its objects are booked for (S-634); a day left empty is open. */}
      {text.status === "closed" ||
      text.status === "cancelled" ||
      (text.opensOn.trim() === "" && text.closesOn.trim() === "") ? null : (
        <BookedNoteLazy
          recordIds={objects.map((o) => o.recordId).filter((id) => isRecordId(id))}
          from={text.opensOn.trim() === "" ? text.closesOn : text.opensOn}
          to={text.closesOn.trim() === "" ? "9999-12-31" : text.closesOn}
          except={view === undefined ? undefined : { kind: "exhibition", id: view.exhibition.id }}
          {...(view === undefined ? {} : { without: "exhibition" as const })}
          nameOf={nameOf}
        />
      )}

      <div className={styles.grid}>
        <TextInput
          label={t("admin.exhibitions.exhibition_screen.exhibition_number")}
          value={text.number}
          onChange={set("number")}
          isRequired
        />
        <TextInput
          label={t("admin.exhibitions.exhibition_screen.title")}
          value={text.title}
          onChange={set("title")}
          isRequired
        />
        <Choice
          label={t("admin.exhibitions.exhibition_screen.type")}
          value={text.type}
          onChange={set("type")}
          options={EXHIBITION_TYPES.map((t) => ({ id: t, label: TYPE_LABELS[t] ?? t }))}
        />
        <Choice
          label={t("admin.exhibitions.exhibition_screen.status")}
          value={text.status}
          onChange={set("status")}
          options={EXHIBITION_STATUSES.map((t) => ({ id: t, label: STATUS_LABELS[t] ?? t }))}
        />
        <TextInput
          label={t("admin.exhibitions.exhibition_screen.venue")}
          help={t("admin.exhibitions.exhibition_screen.leave_empty_for_your_own")}
          value={text.venue}
          onChange={set("venue")}
        />
        <TextInput
          label={t("admin.exhibitions.exhibition_screen.gallery")}
          value={text.gallery}
          onChange={set("gallery")}
        />
        <TextInput
          day
          label={t("admin.exhibitions.exhibition_screen.opens_yyyy_mm_dd")}
          value={text.opensOn}
          onChange={set("opensOn")}
        />
        <TextInput
          day
          label={t("admin.exhibitions.exhibition_screen.closes_yyyy_mm_dd")}
          value={text.closesOn}
          onChange={set("closesOn")}
        />
        <TextInput
          label={t("admin.exhibitions.exhibition_screen.online_exhibit")}
          help={t("admin.exhibitions.exhibition_screen.a_page_on_your_sites")}
          value={text.onlineExhibit}
          onChange={set("onlineExhibit")}
        />
        <TextInput
          label={t("admin.exhibitions.exhibition_screen.notes")}
          value={text.notes}
          onChange={set("notes")}
          multiline
        />
        {places.length === 0 ? null : (
          <Choice
            label={t("admin.exhibitions.exhibition_screen.where_the_objects_go_when")}
            value={text.locationId}
            onChange={set("locationId")}
            options={[
              { id: "", label: t("admin.exhibitions.exhibition_screen.not_chosen_yet") },
              // Its place may be in another site's storage (S-3540): kept, and said to be so.
              ...(text.locationId === "" || places.some((l) => l.id === text.locationId)
                ? []
                : [
                    {
                      id: text.locationId,
                      label: t("admin.exhibitions.exhibition_screen.other_site_place"),
                    },
                  ]),
              ...places.map((l) => ({ id: l.id, label: l.label })),
            ]}
          />
        )}
      </div>

      <section aria-labelledby="curators-heading">
        <h2 id="curators-heading">{t("admin.exhibitions.exhibition_screen.curators")}</h2>
        {curators.length === 0 ? (
          <p>{t("admin.exhibitions.exhibition_screen.none_listed")}</p>
        ) : null}
        <ul>
          {curators.map((id) => (
            <li key={id}>
              {nameOf(id)}{" "}
              <Button
                variant="secondary"
                onPress={() => {
                  setCurators(curators.filter((c) => c !== id));
                }}
              >
                {t("admin.exhibitions.exhibition_screen.remove_id", { id: nameOf(id) })}
              </Button>
            </li>
          ))}
        </ul>
        <CatalogPicker
          label={t("admin.exhibitions.exhibition_screen.find_a_curator_in_the")}
          want="agent"
          verb={t("admin.exhibitions.exhibition_screen.add")}
          onChoose={(hit) => {
            if (!isRecordId(hit.recordId) || curators.includes(hit.recordId)) return;
            setNames({ ...names, [hit.recordId]: hit.title });
            setCurators([...curators, hit.recordId]);
          }}
        />
      </section>

      <section aria-labelledby="objects-heading">
        <h2 id="objects-heading">{t("admin.exhibitions.exhibition_screen.objects_shown")}</h2>
        {objects.length === 0 ? <p>{t("admin.exhibitions.exhibition_screen.none_yet")}</p> : null}
        {objects.map((o, i) => (
          <fieldset key={o.recordId} className={styles.fieldset}>
            <legend className={styles.legend}>{nameOf(o.recordId)}</legend>
            <div className={styles.parts}>
              {OBJECT_PARTS.map((part) => (
                <TextInput
                  key={part}
                  day={part === "onDisplayFrom" || part === "onDisplayUntil"}
                  label={OBJECT_LABELS[part]}
                  value={o[part]}
                  onChange={(v) => {
                    setObjects(objects.map((x, j) => (j === i ? { ...x, [part]: v } : x)));
                  }}
                />
              ))}
            </div>
            <Button
              variant="secondary"
              onPress={() => {
                setObjects(objects.filter((_, j) => j !== i));
              }}
            >
              {t("admin.exhibitions.exhibition_screen.take_record_id_off_the_exhibition", {
                recordId: nameOf(o.recordId),
              })}
            </Button>
          </fieldset>
        ))}
        <CatalogPicker
          label={t("admin.exhibitions.exhibition_screen.find_an_object_in_the")}
          want="record"
          verb={t("admin.exhibitions.exhibition_screen.add")}
          onChoose={(hit) => {
            if (!isRecordId(hit.recordId) || objects.some((o) => o.recordId === hit.recordId))
              return;
            setNames({ ...names, [hit.recordId]: hit.title });
            setObjects([
              ...objects,
              {
                recordId: hit.recordId,
                section: "",
                case: "",
                position: "",
                onDisplayFrom: "",
                onDisplayUntil: "",
                note: "",
              },
            ]);
          }}
        />
      </section>

      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={busy}
          onPress={() => {
            void save();
          }}
        >
          {busy
            ? t("admin.exhibitions.exhibition_screen.saving")
            : view === undefined
              ? t("admin.exhibitions.exhibition_screen.make_the_exhibition")
              : t("admin.exhibitions.exhibition_screen.save")}
        </Button>
        {view?.exhibition.status === "planned" && view.exhibition.locationId !== undefined ? (
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              void move("install");
            }}
          >
            {t("admin.exhibitions.exhibition_screen.install_move_the_objects_there")}
          </Button>
        ) : null}
        {view?.exhibition.status === "installed" ? (
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() => {
              void move("close");
            }}
          >
            {t("admin.exhibitions.exhibition_screen.close_move_the_objects_back")}
          </Button>
        ) : null}
      </div>
      {status === undefined ? null : (
        <div role="status">
          <Note tone={status.tone}>{status.text}</Note>
          {status.issues === undefined || status.issues.length === 0 ? null : (
            <ul className={styles.issues}>
              {status.issues.map((t, i) => (
                <li key={String(i)}>{t}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );
}

/** `/exhibitions/new` and `/exhibitions/:exhibitionId`. */
export function ExhibitionScreen(props: { readonly isNew?: boolean }) {
  const { exhibitionId } = useParams();
  const id = props.isNew === true ? undefined : exhibitionId;
  const valid = id !== undefined && isRecordId(id);
  const read = useExhibition(id ?? "", valid);
  if (props.isNew === true) return <Form view={undefined} />;
  // One missed look at the server isn't "not found", and never takes away a
  // form being filled in (S-1981).
  if (!valid || (read.data === undefined && read.error !== null)) {
    const missing = !valid || (read.error instanceof ApiError && read.error.status === 404);
    return (
      <>
        <BackLink href="/exhibitions">
          {t("admin.exhibitions.exhibition_screen.back_to_exhibitions")}
        </BackLink>
        <h1 className={styles.pageTitle}>
          {missing
            ? t("admin.exhibitions.exhibition_screen.exhibition_not_found")
            : t("admin.exhibitions.exhibitions.exhibitions")}
        </h1>
        <Note tone="amber">
          {missing
            ? t("admin.exhibitions.exhibition_screen.there_is_no_such_exhibition")
            : problemText(read.error)}
        </Note>
      </>
    );
  }
  if (read.data === undefined)
    return <p role="status">{t("admin.exhibitions.exhibition_screen.loading")}</p>;
  return <Form key={read.data.exhibition.id} view={read.data} />;
}
