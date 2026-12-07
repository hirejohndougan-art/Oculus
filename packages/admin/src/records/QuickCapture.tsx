/**
 * Quick capture (T-145b, D-329): the few things done in the stacks, laid
 * out for a phone. Find a record by its ID number (or title) and take
 * photos onto it, or start a new draft with a few quick fields (title, and
 * the template's date, location and notes when it has them) and then take
 * its photos. Photos go through the item's files (ItemFiles, D-224): each
 * becomes a scan record linked to the item, uploaded with the ordinary
 * calls, so the server checks everything as it always does. Nothing is kept
 * in the browser: a photo not sent is shown as failed, to send again.
 */
import { useState } from "react";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "./controls";
import { ItemFiles } from "./ItemFiles";
import { newDraft, recordDraft, recordPath, type ListedRecord } from "./model";
import type { FieldDefinition, FieldTemplate } from "./model";
import { useRecord, useRecordTypes, useSiteAbilities, useTemplates } from "./queries";
import styles from "./Records.module.css";

/** The kinds a quick field may be: one line or a few of plain text. */
const QUICK_KINDS = new Set(["text", "long_text", "date"]);

export interface QuickField {
  readonly role: "date" | "location" | "notes";
  readonly field: FieldDefinition;
}

/**
 * The template's quick fields, at most one each: its first date field, its
 * first text field about location or place, and its first about notes or a
 * description. Repeatable fields are left out (the full form is for those).
 */
export function quickFields(template: FieldTemplate | undefined): QuickField[] {
  const out: QuickField[] = [];
  const used = new Set<string>();
  const pick = (role: QuickField["role"], test: (f: FieldDefinition) => boolean) => {
    const field = (template?.fields ?? []).find(
      (f) => !used.has(f.key) && QUICK_KINDS.has(f.kind) && !f.repeatable && test(f),
    );
    if (field === undefined) return;
    used.add(field.key);
    out.push({ role, field });
  };
  const words = (f: FieldDefinition) => `${f.key} ${f.label}`.toLowerCase();
  pick("date", (f) => f.kind === "date");
  pick("location", (f) => f.kind !== "date" && /locat|place|where|shelf/.test(words(f)));
  pick("notes", (f) => f.kind !== "date" && /note|descri|remark|comment/.test(words(f)));
  return out;
}

function Chosen(props: { readonly siteId: string; readonly recordId: string }) {
  const record = useRecord(props.siteId, props.recordId);
  if (record.data === undefined) {
    return record.error === null ? (
      <p role="status">Loading…</p>
    ) : (
      <Note tone="amber">{problemText(record.error)}</Note>
    );
  }
  const { record: r, can, state } = record.data;
  const path = recordPath(props.siteId, r.id);
  return (
    <>
      <p>
        <strong>{r.title}</strong>
        {path === undefined ? null : (
          <>
            {" · "}
            <TextLink href={path}>Open the full record</TextLink>
          </>
        )}
      </p>
      {r.kind !== "object" && r.kind !== "archival_unit" ? (
        <Note tone="amber">
          Photos are added here to items and archival units only. Open the record to add its files.
        </Note>
      ) : (
        <>
          {can.edit ? null : <Note tone="amber">You may not add photos to this record.</Note>}
          <ItemFiles
            siteId={props.siteId}
            recordId={r.id}
            {...(r.templateKey === undefined ? {} : { templateKey: r.templateKey })}
            canAdd={can.edit}
            published={state === "published"}
            camera
          />
        </>
      )}
    </>
  );
}

export function QuickCapture(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const types = useRecordTypes(siteId);
  const templates = useTemplates(siteId);
  const abilities = useSiteAbilities(siteId);
  const [find, setFind] = useState("");
  const [found, setFound] = useState<readonly ListedRecord[]>();
  const [chosen, setChosen] = useState<string>();
  const [typeKey, setTypeKey] = useState("");
  const [title, setTitle] = useState("");
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);

  const creatable = (types.data ?? []).filter(
    (t) => abilities.data?.createKinds.includes(t.kind) === true,
  );
  const type = creatable.find((t) => t.key === typeKey);
  const template = templates.data?.find((t) => t.key === type?.defaultTemplateKey)?.template;
  const quick = quickFields(template);

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    setNote(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  const search = () =>
    attempt(async () => {
      const q = find.trim();
      if (q === "") return;
      const query = new URLSearchParams({ q, limit: "10" });
      const reply = await api<{ records: ListedRecord[] }>(`/api/records?${query.toString()}`, {
        site: siteId,
      });
      setFound(reply.records);
      if (reply.records.length === 1) setChosen(reply.records[0]?.recordId);
    });

  const create = () =>
    attempt(async () => {
      if (type === undefined || template === undefined) return;
      const draft = newDraft(type.kind, template, type.key);
      const fields = { ...draft.fields };
      for (const q of quick) fields[q.field.key] = values[q.field.key] ?? "";
      const record = recordDraft({ ...draft, title, fields }, template);
      const saved = await api<{ record: { id: string }; version: number }>("/api/records", {
        method: "POST",
        body: { record },
        site: siteId,
      });
      setChosen(saved.record.id);
      setFound(undefined);
      setTitle("");
      setValues({});
      setNote("Saved as a draft. Take its photos below.");
    });

  return (
    <div>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>Quick capture</h1>
          <p className={styles.lead}>
            Photos and a few details from the stacks, for {props.siteName}. Everything you add here
            starts as a draft.
          </p>
        </div>
      </div>

      <section className={styles.panel} aria-labelledby="find-title">
        <h2 id="find-title" className={styles.sectionTitle}>
          Add photos to a record
        </h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <TextInput
            label="ID number or title"
            value={find}
            onChange={setFind}
            maxLength={200}
            name="find"
          />
          <Button type="submit" variant="secondary" isDisabled={busy || find.trim() === ""}>
            Find
          </Button>
        </form>
        {found === undefined ? null : found.length === 0 ? (
          <p className={styles.meta}>Nothing found. Try another number, or start a new draft.</p>
        ) : (
          <ul aria-label="Records found">
            {found.map((r) => (
              <li key={r.recordId}>
                <Button
                  variant="link"
                  onPress={() => {
                    setChosen(r.recordId);
                  }}
                >
                  {r.recordId === chosen ? `${r.title} (chosen)` : r.title}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {chosen === undefined ? null : <Chosen key={chosen} siteId={siteId} recordId={chosen} />}
      </section>

      <section className={styles.panel} aria-labelledby="new-title">
        <h2 id="new-title" className={styles.sectionTitle}>
          Start a new draft
        </h2>
        {abilities.data !== undefined && creatable.length === 0 ? (
          <p className={styles.meta}>You may not add records on this site.</p>
        ) : (
          <>
            <Choice
              label="What is it?"
              value={typeKey}
              onChange={setTypeKey}
              options={creatable.map((t) => ({ id: t.key, label: t.label }))}
              placeholder="Choose a record type"
            />
            {type === undefined ? null : (
              <>
                <TextInput
                  label="Title"
                  value={title}
                  onChange={setTitle}
                  maxLength={500}
                  isRequired
                />
                {quick.map((q) => (
                  <TextInput
                    key={q.field.key}
                    label={q.field.label}
                    value={values[q.field.key] ?? ""}
                    multiline={q.field.kind === "long_text"}
                    maxLength={q.field.kind === "long_text" ? 5000 : 500}
                    onChange={(v) => {
                      setValues({ ...values, [q.field.key]: v });
                    }}
                  />
                ))}
                <Button
                  variant="primary"
                  isDisabled={busy || title.trim() === "" || template === undefined}
                  onPress={() => void create()}
                >
                  Save the draft
                </Button>
              </>
            )}
          </>
        )}
      </section>
      {note === undefined ? null : <Note tone="blue">{note}</Note>}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}
