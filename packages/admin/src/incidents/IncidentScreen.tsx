/**
 * One damage or loss incident (S-628, D-673;
 * `/sites/:siteId/incidents/:incidentId`): what happened, its objects, a
 * condition report of any of them with pictures, who was told, the whole
 * incident as a PDF, and a description of a lost object under Object ID's
 * headings for the police, first filled from its record. STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { ApiError, api, apiFile, problemText } from "../api";
import { CONDITIONS } from "../care/care-words";
import { Problem, problemOf } from "../care/parts";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { IncidentForm } from "./IncidentForm";
import {
  INCIDENTS_KEY,
  MAX_CHOSEN,
  MAX_DRAWN,
  OBJECT_ID_KEYS,
  type IncidentView,
} from "./incident-words";
import { Pictures } from "./pictures";

const enc = encodeURIComponent;

/** Gives the browser a PDF to save. */
async function save(path: string, name: string, body?: unknown): Promise<void> {
  const blob = await apiFile(path, {
    type: "application/pdf",
    ...(body === undefined ? {} : { body }),
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function ReportForm(props: {
  readonly view: IncidentView;
  readonly recordId: string;
  readonly onDone: () => void;
}) {
  const { view, recordId } = props;
  const queries = useQueryClient();
  const [form, setForm] = useState({
    checkedOn: localToday(),
    checkedBy: "",
    condition: "needs_conservation",
    note: "",
    photos: [] as readonly string[],
  });
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/incidents/${enc(view.id)}/reports`, {
        method: "POST",
        body: {
          report: {
            recordId,
            checkedOn: form.checkedOn.trim(),
            ...(form.checkedBy.trim() === "" ? {} : { checkedBy: form.checkedBy.trim() }),
            condition: form.condition,
            note: form.note.trim(),
            photos: form.photos,
          },
        },
      });
      await queries.invalidateQueries({ queryKey: INCIDENTS_KEY });
      props.onDone();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("incidents.report.add")}</legend>
      <TextInput
        day
        label={t("condition.check.on")}
        value={form.checkedOn}
        onChange={(checkedOn) => {
          setForm({ ...form, checkedOn });
        }}
        maxLength={10}
        isRequired
      />
      <TextInput
        label={t("incidents.report.by")}
        value={form.checkedBy}
        onChange={(checkedBy) => {
          setForm({ ...form, checkedBy });
        }}
        maxLength={200}
      />
      <Choice
        label={t("condition.check.found")}
        value={form.condition}
        options={CONDITIONS.map((c) => ({ id: c, label: t(`condition.is.${c}`) }))}
        onChange={(condition) => {
          setForm({ ...form, condition });
        }}
      />
      <TextInput
        label={t("condition.check.note")}
        value={form.note}
        onChange={(note) => {
          setForm({ ...form, note });
        }}
        maxLength={2_000}
        multiline
      />
      <Pictures
        recordId={recordId}
        siteId={view.siteId}
        chosen={form.photos}
        most={MAX_CHOSEN}
        onChange={(photos) => {
          setForm({ ...form, photos });
        }}
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void send()}>
          {t("incidents.report.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

type Fields = Readonly<Record<(typeof OBJECT_ID_KEYS)[number], string>>;

function PoliceForm(props: {
  readonly view: IncidentView;
  readonly recordId: string;
  readonly onDone: () => void;
}) {
  const path = `/api/incidents/${enc(props.view.id)}/objects/${enc(props.recordId)}/description`;
  const draft = useQuery({
    queryKey: [...INCIDENTS_KEY, "description", props.view.id, props.recordId],
    queryFn: () => api<{ fields: Fields }>(path),
    refetchOnWindowFocus: false,
  });
  const [changed, setChanged] = useState<Partial<Fields>>({});
  const [photos, setPhotos] = useState<readonly string[]>([]);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  if (draft.data === undefined) {
    return draft.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Problem>{problemOf(draft.error)}</Problem>
    );
  }
  const fields: Fields = { ...draft.data.fields, ...changed };

  async function print() {
    setBusy(true);
    setProblem(undefined);
    try {
      await save(`${path}.pdf`, "object-description.pdf", {
        fields,
        photos,
      });
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("incidents.police")}</legend>
      <p className={styles.meta}>{t("incidents.police_help")}</p>
      {OBJECT_ID_KEYS.map((key) => (
        <TextInput
          key={key}
          label={t(`incidents.object_id.${key}`)}
          value={fields[key]}
          onChange={(value) => {
            setChanged({ ...changed, [key]: value });
          }}
          maxLength={5_000}
          multiline
        />
      ))}
      <Pictures
        recordId={props.recordId}
        siteId={props.view.siteId}
        chosen={photos}
        most={MAX_DRAWN}
        onChange={setPhotos}
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button variant="secondary" isDisabled={busy} onPress={() => void print()}>
          {t("incidents.police_print")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

function Told(props: { readonly name: string; readonly text: string }) {
  return props.text === "" ? null : (
    <div className={styles.pair}>
      <dt>{props.name}</dt>
      <dd>{props.text}</dd>
    </div>
  );
}

export default function IncidentScreen() {
  const { siteId = "", incidentId = "" } = useParams();
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<{ what: "report" | "police"; recordId: string }>();
  const [problem, setProblem] = useState<string>();
  const read = useQuery({
    queryKey: [...INCIDENTS_KEY, "one", incidentId],
    queryFn: () => api<IncidentView>(`/api/incidents/${enc(incidentId)}`),
    refetchOnWindowFocus: false,
  });
  const view = read.data;
  const back = <BackLink href={`/sites/${siteId}/incidents`}>{t("incidents.back")}</BackLink>;
  if (view === undefined) {
    return (
      <>
        {back}
        {read.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {read.error instanceof ApiError && read.error.status === 404
              ? t("incidents.no_such")
              : problemText(read.error)}
          </Note>
        )}
      </>
    );
  }
  const i = view.incident;
  const unseen = t("incidents.unseen");
  if (editing) {
    return (
      <>
        <h1 className={styles.pageTitle}>{i.summary}</h1>
        <IncidentForm
          siteId={view.siteId}
          view={view}
          onDone={() => {
            setEditing(false);
          }}
        />
      </>
    );
  }
  return (
    <>
      {back}
      <div>
        <h1 className={styles.pageTitle}>{i.summary}</h1>
        <p className={styles.lead}>
          {t("incidents.line", {
            kind: t(`incidents.kind.${i.kind}`),
            when: i.happenedOn,
            status: t(`incidents.status.${i.status}`),
            objects: i.objects.length,
          })}
        </p>
      </div>
      <div className={styles.actions}>
        {view.mayEdit ? (
          <Button
            onPress={() => {
              setEditing(true);
            }}
          >
            {t("incidents.change")}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          onPress={() => {
            setProblem(undefined);
            save(`/api/incidents/${enc(view.id)}/report.pdf`, "incident-report.pdf").catch(
              (error: unknown) => {
                setProblem(problemOf(error));
              },
            );
          }}
        >
          {t("incidents.download")}
        </Button>
      </div>
      <Problem>{problem}</Problem>
      {view.lenders.length === 0 ? null : (
        <Note tone="amber">
          {t("incidents.lenders", { names: view.lenders.map((l) => l.lender).join("; ") })}
        </Note>
      )}
      <dl>
        <Told name={t("incidents.reported_by")} text={i.reportedBy} />
        <Told name={t("incidents.how_found")} text={i.howFound} />
        <Told name={t("incidents.cause")} text={i.cause} />
        <Told name={t("incidents.done")} text={i.done} />
        <Told name={t("incidents.lessons")} text={i.lessons} />
      </dl>
      <section className={styles.panel} aria-labelledby="incident-objects">
        <h2 id="incident-objects" className={styles.sectionTitle}>
          {t("incidents.objects")}
        </h2>
        <ul className={styles.parts}>
          {i.objects.map((o) => {
            const title = view.titles[o.recordId];
            const href = title === undefined ? undefined : recordPath(view.siteId, o.recordId);
            const reports = view.reports.filter((r) => r.recordId === o.recordId);
            return (
              <li key={o.recordId}>
                {href === undefined ? (title ?? unseen) : <TextLink href={href}>{title}</TextLink>}
                {" · "}
                {t(`incidents.outcome.${o.outcome}`)}
                {o.note === "" ? "" : ` · ${o.note}`}
                {reports.map((r, at) => (
                  <p key={at} className={styles.meta}>
                    {t("incidents.report.line", {
                      when: r.check.checkedOn,
                      who: r.check.checkedBy,
                      condition: t(`condition.is.${r.check.condition}`),
                    })}
                    {r.check.note === undefined ? "" : ` · ${r.check.note}`}
                    {r.photos.length === 0
                      ? ""
                      : ` · ${t("incidents.report.photos", { titles: r.photos.map((p) => p.title).join("; ") })}`}
                  </p>
                ))}
                {title === undefined ? null : (
                  <div className={styles.actions}>
                    {view.mayEdit ? (
                      <Button
                        variant="secondary"
                        aria-label={t("incidents.report.add_one", { title })}
                        onPress={() => {
                          setOpen({ what: "report", recordId: o.recordId });
                        }}
                      >
                        {t("incidents.report.add")}
                      </Button>
                    ) : null}
                    <Button
                      variant="link"
                      aria-label={t("incidents.police_one", { title })}
                      onPress={() => {
                        setOpen({ what: "police", recordId: o.recordId });
                      }}
                    >
                      {t("incidents.police")}
                    </Button>
                  </div>
                )}
                {open?.recordId !== o.recordId ? null : open.what === "report" ? (
                  <ReportForm
                    view={view}
                    recordId={o.recordId}
                    onDone={() => {
                      setOpen(undefined);
                    }}
                  />
                ) : (
                  <PoliceForm
                    view={view}
                    recordId={o.recordId}
                    onDone={() => {
                      setOpen(undefined);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <section className={styles.panel} aria-labelledby="incident-told">
        <h2 id="incident-told" className={styles.sectionTitle}>
          {t("incidents.told")}
        </h2>
        {i.told.length === 0 ? (
          <p className={styles.meta}>{t("incidents.told_none")}</p>
        ) : (
          <ul>
            {i.told.map((p, at) => (
              <li key={at}>
                <strong>{p.name}</strong> ({t(`incidents.as.${p.as}`)}):{" "}
                {p.toldOn === null
                  ? t("incidents.not_told")
                  : t("incidents.was_told", { when: p.toldOn })}
                {p.note === "" ? "" : ` · ${p.note}`}
              </li>
            ))}
          </ul>
        )}
      </section>
      <details>
        <summary>{t("incidents.history", { count: view.history.length })}</summary>
        <ol>
          {view.history.map((v) => (
            <li key={v.version}>
              {t("care.done_line", { when: localDayOf(v.savedAt), who: v.savedBy })}
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
