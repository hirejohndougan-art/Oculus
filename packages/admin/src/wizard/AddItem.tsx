/**
 * "Catalog an item" (T-180): the everyday wizard. What it is (the site's
 * own types of item), a title, what it shows and when, who made it or is
 * in it, where it came from, where it lives and its rights, in that order.
 * The questions come from the site's item template: each of its fields is
 * sorted into one of those groups by its kind and name, so a museum
 * object and an archival letter ask what their own template has. Fields
 * the groups don't take are left to the full form, except required ones,
 * which are asked with "what it shows". Saved as a draft item record
 * through `POST /api/records`, like the full form, so the server's checks,
 * approval step and change log apply. Steps order after Spectrum 5.1's
 * cataloguing procedure (a reference only).
 *
 * S-471 (D-578) adds the rest of T-180: a "photo or scan" step after the
 * kind (choose files, take a photo, or choose a folder) when the site may
 * keep scans, each file added after the item is saved as the item's own
 * "Add files" adds it (a scan record that represents the item, then the
 * upload); batch mode, one draft item per photo with the same answers; and
 * the date helper's note ("late 1920s" beside 192X) kept in the item's date
 * note field, or its general notes when it has none.
 */
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { FileTrigger } from "react-aria-components";
import { t } from "../i18n";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { FieldInput } from "../records/FieldInput";
import { Choice, TextInput } from "../records/controls";
import {
  formValueOf,
  newDraft,
  recordDraft,
  storedValueOf,
  valueText,
  type Draft,
  type FieldDefinition,
  type FieldTemplate,
  type FormValue,
  type ListedRecord,
  type RecordTypeSummary,
  type TemplateSummary,
} from "../records/model";
import { useRecordTypes, useSiteAbilities, useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { Wizard, type PossibleDuplicate, type SavedRecord } from "./Wizard";
import { DateInWordsHelper } from "./DateInWords";
import { stepsFromTemplate, type WizardStep } from "./model";
import { PlainTerm } from "./PlainTerm";
import { profileOfTemplate } from "./plain";
import { addFileToItem, scanTemplateFor } from "./itemFiles";
import { hiddenKeys, smartRecord } from "../records/smartFields";

export const ADD_ITEM = "add-item";

/** A date made by the "Not sure of the date?" helper, and what its words said that the date can't. */
export interface DateNote {
  readonly edtf: string;
  readonly note: string;
}

export interface ItemAnswers {
  readonly typeKey: string;
  readonly title: string;
  readonly fields: Readonly<Record<string, FormValue>>;
  /** The helper's notes, by date field key (S-471): kept while the field still holds that date. */
  readonly dateNotes?: Readonly<Record<string, DateNote>>;
  /** Batch mode: one draft item per chosen photo (S-471). */
  readonly batch?: boolean;
  /**
   * The names of the files chosen, so a wizard picked up later can say which
   * to choose again: files themselves aren't kept with an unfinished wizard.
   */
  readonly fileNames?: readonly string[];
}

export type ItemGroup = "what" | "who" | "from" | "lives" | "rights";

const GROUP_ORDER: readonly ItemGroup[] = ["what", "who", "from", "lives", "rights"];

const GROUP_WHY: Readonly<Record<ItemGroup, string>> = {
  get what() {
    return t("admin.wizard.add_item.what_the_item_shows_and_when");
  },
  get who() {
    return t("admin.wizard.add_item.linking_to_the_person_or_organization");
  },
  get from() {
    return t("admin.wizard.add_item.where_it_came_from_is_the");
  },
  get lives() {
    return t("admin.wizard.add_item.a_box_and_shelf_are_how");
  },
  get rights() {
    return t("admin.wizard.add_item.rights_decide_who_may_see_it");
  },
};

const TYPE_STEP: WizardStep = {
  key: "kind",
  get question() {
    return t("admin.wizard.add_item.what_is_it");
  },
  get why() {
    return t("admin.wizard.add_item.it_decides_which_questions_are_asked");
  },
  required: false,
  allowNotSure: true,
  plainKey: "item_kind",
};

const TITLE_STEP: WizardStep = {
  key: "title",
  get question() {
    return t("admin.wizard.add_item.what_is_it_called");
  },
  get why() {
    return t("admin.wizard.add_item.a_short_title_in_your_own");
  },
  required: true,
  allowNotSure: false,
  plainKey: "item_title",
};

/** The photo or scan step (S-471): optional, so Next with nothing chosen moves on. */
export function filesStep(): WizardStep {
  return {
    key: "files",
    question: t("wizard.add_item.files_question"),
    why: t("wizard.add_item.files_why"),
    required: false,
    allowNotSure: false,
    plainKey: "item_files",
  };
}

const NOTE_KINDS: ReadonlySet<string> = new Set(["text", "long_text"]);

/**
 * Where the date helper's note is kept (S-471, D-578): the template's own
 * date note field (a text field whose name says it is a note or remark on
 * a date), else its general notes field, else nowhere (the review says so).
 */
export function dateNoteField(template: FieldTemplate): FieldDefinition | undefined {
  const usable = template.fields.filter((f) => !f.inherited && NOTE_KINDS.has(f.kind));
  const words = (f: FieldDefinition) => `${f.key.replace(/_/g, " ")} ${f.label}`.toLowerCase();
  return (
    usable.find((f) =>
      /\bdates?\b.{0,16}(note|remark|comment|display|qualif)|(note|remark|comment)s?.{0,16}\bdates?\b/.test(
        words(f),
      ),
    ) ??
    usable.find(
      (f) =>
        /^(general )?notes?$/.test(f.label.trim().toLowerCase()) ||
        /^(general_)?notes?$/.test(f.key),
    )
  );
}

/** The helper's note for a date field, when the field still holds the date the helper made. */
function liveDateNote(answers: ItemAnswers, field: FieldDefinition): string | undefined {
  const kept = answers.dateNotes?.[field.key];
  if (kept === undefined) return undefined;
  return storedValueOf(field, answers.fields[field.key]) === kept.edtf ? kept.note : undefined;
}

/** `text` added on a line of its own to a text field's value. */
function appendText(field: FieldDefinition, value: FormValue | undefined, text: string): FormValue {
  if (field.repeatable) {
    const list = Array.isArray(value) ? (value as readonly string[]) : [];
    return [...list.filter((v) => typeof v === "string" && v.trim() !== ""), text];
  }
  const now = typeof value === "string" ? value.trim() : "";
  return now === "" ? text : `${now}\n${text}`;
}

/** Which group a template field belongs to, or undefined when the wizard leaves it to the full form. */
export function itemGroupOf(field: FieldDefinition): ItemGroup | undefined {
  const words = `${field.key} ${field.label}`.toLowerCase();
  if (field.kind === "rights" || /\brights?\b|licen[sc]e/.test(words)) return "rights";
  if (/storage|location|shelf|\bbox\b/.test(words) && !/cop(y|ies)|original/.test(words))
    return "lives";
  if (/acquisition|accession|provenance|custodial|donor|credit/.test(words)) return "from";
  if (
    (field.kind === "record_link" && field.recordKinds?.includes("agent") === true) ||
    /creator|author|maker|photographer|artist|sitter/.test(words)
  ) {
    return "who";
  }
  if (
    field.kind === "date" ||
    /descri|scope|content|summary|subject|medium|material|extent|dimension|date/.test(words)
  ) {
    return "what";
  }
  return undefined;
}

/** The template for items: the first item type's own, else the first for objects. */
export function itemTemplate(
  templates: readonly TemplateSummary[],
  types: readonly RecordTypeSummary[],
): FieldTemplate | undefined {
  const forItems = templates.filter((t) => t.template.appliesTo.includes("object"));
  const typed = types.find((t) => t.kind === "object");
  return (
    forItems.find((t) => t.key === typed?.defaultTemplateKey)?.template ?? forItems[0]?.template
  );
}

/** The site's item types that use `template` (the ones this wizard can file under). */
export function itemTypes(
  types: readonly RecordTypeSummary[],
  template: FieldTemplate,
): RecordTypeSummary[] {
  return types.filter((t) => t.kind === "object" && t.defaultTemplateKey === template.key);
}

export function itemSteps(
  template: FieldTemplate,
  hasTypes: boolean,
  offersFiles = false,
): WizardStep[] {
  const groupOf = new Map<string, ItemGroup>();
  for (const f of template.fields) {
    const g = itemGroupOf(f) ?? (f.required ? "what" : undefined);
    if (g !== undefined) groupOf.set(f.key, g);
  }
  const asked = stepsFromTemplate(template, { only: (f) => groupOf.has(f.key) }).map((s) => {
    const f = template.fields.find((x) => x.key === s.fieldKey);
    const g = groupOf.get(s.fieldKey ?? "");
    return f?.help === undefined && g !== undefined ? { ...s, why: GROUP_WHY[g] } : s;
  });
  const rank = (s: WizardStep) => GROUP_ORDER.indexOf(groupOf.get(s.fieldKey ?? "") ?? "what");
  const ordered = [...asked].sort((a, b) => rank(a) - rank(b));
  // The wizard's own steps give the template's kind of site's examples too (S-577).
  const profile = profileOfTemplate(template.key);
  const own = (step: WizardStep): WizardStep =>
    profile === undefined ? step : { ...step, plainProfile: profile };
  return [
    ...(hasTypes ? [own(TYPE_STEP)] : []),
    ...(offersFiles ? [own(filesStep())] : []),
    own(TITLE_STEP),
    ...ordered,
  ];
}

function emptyAnswers(template: FieldTemplate): ItemAnswers {
  return {
    typeKey: "",
    title: "",
    fields: Object.fromEntries(template.fields.map((f) => [f.key, formValueOf(f, undefined)])),
  };
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeItem(raw: unknown, template: FieldTemplate): ItemAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  if (typeof a.typeKey !== "string" || typeof a.title !== "string") return undefined;
  const empty = emptyAnswers(template);
  const fields: Record<string, FormValue> = { ...empty.fields };
  const stored = typeof a.fields === "object" && a.fields !== null ? a.fields : {};
  for (const f of template.fields) {
    const v = (stored as Record<string, unknown>)[f.key];
    if (v !== undefined) fields[f.key] = formValueOf(f, storedValueOf(f, v as FormValue));
  }
  const dateNotes: Record<string, DateNote> = {};
  if (typeof a.dateNotes === "object" && a.dateNotes !== null) {
    for (const [key, v] of Object.entries(a.dateNotes as Record<string, unknown>)) {
      if (!template.fields.some((f) => f.key === key && f.kind === "date")) continue;
      const n = v as Record<string, unknown> | null;
      if (n !== null && typeof n.edtf === "string" && typeof n.note === "string") {
        dateNotes[key] = { edtf: n.edtf.slice(0, 200), note: n.note.slice(0, 500) };
      }
    }
  }
  const fileNames = Array.isArray(a.fileNames)
    ? a.fileNames.filter((n): n is string => typeof n === "string").slice(0, 500)
    : [];
  return {
    typeKey: a.typeKey.slice(0, 80),
    title: a.title.slice(0, 2000),
    fields,
    dateNotes,
    batch: a.batch === true,
    fileNames: fileNames.map((n) => n.slice(0, 300)),
  };
}

/** The draft record the answers make; "not sure" answers are left empty, never guessed. */
export function itemDraft(
  answers: ItemAnswers,
  notSure: readonly string[],
  template: FieldTemplate,
  steps: readonly WizardStep[],
): Draft {
  const base = newDraft("object", template, answers.typeKey);
  const fields: Record<string, FormValue> = { ...base.fields };
  for (const f of template.fields) {
    const step = steps.find((s) => s.fieldKey === f.key);
    const unsure = step !== undefined && notSure.includes(step.key);
    fields[f.key] = unsure
      ? formValueOf(f, undefined)
      : (answers.fields[f.key] ?? fields[f.key] ?? "");
  }
  // S-471: the date helper's notes, for dates still as the helper made them.
  const noteField = dateNoteField(template);
  if (noteField !== undefined) {
    for (const f of template.fields) {
      if (f.kind !== "date") continue;
      const step = steps.find((s) => s.fieldKey === f.key);
      if (step !== undefined && notSure.includes(step.key)) continue;
      const note = liveDateNote(answers, f);
      if (note === undefined) continue;
      fields[noteField.key] = appendText(noteField, fields[noteField.key], `${f.label}: ${note}`);
    }
  }
  return { ...base, title: answers.title.trim(), fields };
}

/** A chosen file, numbered by its place in what was chosen (batch mode's "2 of 5"). */
interface Picked {
  readonly file: File;
  readonly n: number;
}

/** The photo or scan step's controls (S-471): choose files, take a photo, or choose a folder. */
function FilesStep(props: {
  readonly answers: ItemAnswers;
  readonly set: (answers: ItemAnswers) => void;
  readonly picked: readonly Picked[];
  readonly setPicked: (picked: readonly Picked[]) => void;
}) {
  const { answers, picked } = props;
  const choose = (list: FileList | null) => {
    if (list === null) return;
    // A folder holds other things too: only its files with something in them.
    const files = [...list].filter((f) => f.size > 0).slice(0, 500 - picked.length);
    const start = picked.reduce((m, p) => Math.max(m, p.n), 0);
    const next = [...picked, ...files.map((file, i) => ({ file, n: start + i + 1 }))];
    props.setPicked(next);
    props.set({ ...answers, fileNames: next.map((p) => p.file.name) });
  };
  const earlier = answers.fileNames ?? [];
  return (
    <div className={styles.parts}>
      {picked.length === 0 && earlier.length > 0 ? (
        <Note tone="amber">
          {t("wizard.add_item.files_lost", {
            count: earlier.length,
            names: earlier.slice(0, 5).join(", "),
          })}
        </Note>
      ) : null}
      <div className={styles.actions}>
        <FileTrigger allowsMultiple onSelect={choose}>
          <Button variant="secondary">{t("wizard.add_item.choose_files")}</Button>
        </FileTrigger>
        <FileTrigger acceptedFileTypes={["image/*"]} defaultCamera="environment" onSelect={choose}>
          <Button variant="secondary">{t("wizard.add_item.take_photo")}</Button>
        </FileTrigger>
        <FileTrigger acceptDirectory onSelect={choose}>
          <Button variant="secondary">{t("wizard.add_item.choose_folder")}</Button>
        </FileTrigger>
      </div>
      {picked.length === 0 ? null : (
        <div>
          <p className={styles.meta}>{t("wizard.add_item.chosen_files")}</p>
          <ul>
            {picked.map((p) => (
              <li key={p.n}>
                {p.file.name}{" "}
                <Button
                  variant="link"
                  aria-label={t("wizard.add_item.remove_file", { name: p.file.name })}
                  onPress={() => {
                    const rest = picked.filter((x) => x !== p);
                    props.setPicked(rest);
                    props.set({ ...answers, fileNames: rest.map((x) => x.file.name) });
                  }}
                >
                  {t("wizard.term.remove_button")}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {picked.length > 1 ? (
        <div>
          <label>
            <input
              type="checkbox"
              checked={answers.batch === true}
              onChange={(event) => {
                props.set({ ...answers, batch: event.target.checked });
              }}
            />{" "}
            {t("wizard.add_item.batch")}
          </label>
          <p className={styles.meta}>{t("wizard.add_item.batch_help")}</p>
        </div>
      ) : null}
    </div>
  );
}

export function AddItem(props: { readonly siteId: string }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const draftParam = search.get("draft");
  const abilities = useSiteAbilities(siteId);
  const templates = useTemplates(siteId);
  const types = useRecordTypes(siteId);
  // Files can't be kept with an unfinished wizard: they wait here until the save.
  const [picked, setPicked] = useState<readonly Picked[]>([]);
  const [pickedTotal, setPickedTotal] = useState(0);

  if (abilities.isPending || templates.isPending || types.isPending) {
    return <p role="status">{t("common.loading")}</p>;
  }
  if (abilities.data?.createKinds.includes("object") !== true) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("wizard.add_item.title")}</h1>
        <Note tone="blue">{t("wizard.add_item.no_rights")}</Note>
      </>
    );
  }
  const template = itemTemplate(templates.data ?? [], types.data ?? []);
  if (template === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("wizard.add_item.title")}</h1>
        <Note tone="amber">{t("wizard.add_item.no_template")}</Note>
        <TextLink href={`/sites/${siteId}/wizards`}>{t("wizard.back_to_wizards")}</TextLink>
      </>
    );
  }
  const itemTemplateNow: FieldTemplate = template;
  const kinds = itemTypes(types.data ?? [], template);
  // S-471: a photo or scan step when the site may keep scans and the person may add them.
  const scanTemplate = abilities.data.createKinds.includes("digital_asset")
    ? scanTemplateFor(templates.data ?? [], template.key)
    : undefined;
  const steps = itemSteps(template, kinds.length > 0, scanTemplate !== undefined);
  const fieldOf = (step: WizardStep) => template.fields.find((f) => f.key === step.fieldKey);
  // Smart forms (T-194c, D-612): a field its rule hides isn't asked, and one
  // that fills itself never is.
  const stepsFor = (a: ItemAnswers): readonly WizardStep[] => {
    const hidden = hiddenKeys(
      template,
      recordDraft(itemDraft(a, [], template, steps), template).fields as Readonly<
        Record<string, unknown>
      >,
    );
    return steps.filter((s) => {
      const f = fieldOf(s);
      return f === undefined || (!hidden.has(f.key) && f.calculate === undefined);
    });
  };
  const typeLabel = (key: string) => kinds.find((t) => t.key === key)?.label ?? "";
  const choosePicked = (next: readonly Picked[]) => {
    setPicked(next);
    setPickedTotal(next.reduce((m, p) => Math.max(m, p.n), 0));
  };

  /** Saves one draft item titled `title` and adds `files` to it; the names of files that failed. */
  async function saveOne(
    a: ItemAnswers,
    notSure: readonly string[],
    title: string,
    files: readonly File[],
    forApproval: boolean,
  ): Promise<{ readonly id: string; readonly failed: readonly string[] }> {
    const draft = { ...itemDraft(a, notSure, itemTemplateNow, steps), title };
    const saved = await api<{ record: { id: string }; version?: number }>("/api/records", {
      method: "POST",
      // A hidden field sends nothing, a calculated one what it works out (T-194c).
      body: {
        record: smartRecord(recordDraft(draft, itemTemplateNow), itemTemplateNow, undefined),
      },
      site: siteId,
    });
    const failed: string[] = [];
    for (const file of files) {
      if (scanTemplate === undefined) break;
      try {
        await addFileToItem(siteId, saved.record.id, file, scanTemplate);
      } catch {
        failed.push(file.name);
      }
    }
    if (forApproval) {
      await api(`/api/records/${encodeURIComponent(saved.record.id)}/submit-for-review`, {
        method: "POST",
        body: {},
        ifMatch: saved.version ?? 1,
        site: siteId,
      });
    }
    return { id: saved.record.id, failed };
  }

  /** Saves the item (or, in batch mode, one item per photo); with `forApproval`, sends each for review. */
  async function saveItem(
    a: ItemAnswers,
    notSure: readonly string[],
    forApproval: boolean,
  ): Promise<SavedRecord> {
    const title = a.title.trim();
    const failedNote = (what: string, failed: readonly string[]) =>
      failed.length === 0
        ? what
        : t("wizard.add_item.files_failed", { what, names: failed.join(", ") });
    if (a.batch !== true || picked.length < 2) {
      const made = await saveOne(
        a,
        notSure,
        title,
        picked.map((p) => p.file),
        forApproval,
      );
      choosePicked([]);
      const what = forApproval
        ? t("wizard.add_item.sent_for_approval")
        : t("wizard.add_item.saved_draft");
      return {
        title,
        href: `/sites/${siteId}/records/${made.id}`,
        ...(forApproval || made.failed.length > 0
          ? { madeWhat: failedNote(what, made.failed) }
          : {}),
      };
    }
    // Batch mode: each photo its own draft item, numbered as it was chosen.
    const total = Math.max(pickedTotal, ...picked.map((p) => p.n));
    let left = [...picked];
    let done = 0;
    const failed: string[] = [];
    for (const p of picked) {
      try {
        const made = await saveOne(
          a,
          notSure,
          t("wizard.add_item.batch_title", { title, n: p.n, total }),
          [p.file],
          forApproval,
        );
        failed.push(...made.failed);
      } catch (error) {
        // What was saved stays saved; only the photos left are kept for another try.
        setPicked(left);
        throw new Error(t("wizard.add_item.batch_stopped", { done, problem: problemText(error) }), {
          cause: error,
        });
      }
      done += 1;
      left = left.filter((x) => x !== p);
    }
    choosePicked([]);
    const what = forApproval
      ? t("wizard.add_item.saved_for_approval_many")
      : t("wizard.add_item.saved_drafts");
    return {
      title: t("wizard.add_item.batch_saved", { count: done }),
      href: `/sites/${siteId}/records`,
      madeWhat: failedNote(what, failed),
    };
  }

  return (
    <Wizard<ItemAnswers>
      key={draftParam ?? "new"}
      siteId={siteId}
      wizard={ADD_ITEM}
      title={t("wizard.add_item.title")}
      lead={t("wizard.add_item.lead")}
      steps={steps}
      stepsFor={stepsFor}
      initial={emptyAnswers(template)}
      draftId={draftParam ?? undefined}
      decode={(raw) => decodeItem(raw, template)}
      encode={(a) => ({
        typeKey: a.typeKey,
        title: a.title,
        fields: Object.fromEntries(
          template.fields
            .map((f) => [f.key, storedValueOf(f, a.fields[f.key])] as const)
            .filter(([, v]) => v !== undefined),
        ),
        dateNotes: a.dateNotes ?? {},
        batch: a.batch === true,
        fileNames: a.fileNames ?? [],
      })}
      label={(a) => a.title.trim() || t("admin.wizard.add_item.a_new_item")}
      renderStep={(step, answers, set, mode) => {
        if (step.key === TYPE_STEP.key) {
          return (
            <Choice
              label={t("wizard.add_item.what_kind")}
              value={answers.typeKey}
              onChange={(v) => {
                set({ ...answers, typeKey: v });
              }}
              options={kinds.map((t) => ({ id: t.key, label: t.label }))}
            />
          );
        }
        if (step.key === "files") {
          return <FilesStep answers={answers} set={set} picked={picked} setPicked={choosePicked} />;
        }
        if (step.key === TITLE_STEP.key) {
          return (
            <TextInput
              label={t("wizard.add_item.title_label")}
              value={answers.title}
              onChange={(v) => {
                set({ ...answers, title: v });
              }}
              maxLength={500}
              isRequired
            />
          );
        }
        const field = fieldOf(step);
        if (field === undefined) return null;
        const value = answers.fields[field.key] ?? formValueOf(field, undefined);
        const change = (v: FormValue) => {
          set({ ...answers, fields: { ...answers.fields, [field.key]: v } });
        };
        // S-543 (3): on the first-time path a term is chosen from ordinary words, never an address.
        if (mode.firstTime && field.kind === "controlled_term") {
          return <PlainTerm siteId={siteId} field={field} value={value} onChange={change} />;
        }
        const input = (
          <FieldInput
            field={field}
            value={value}
            onChange={change}
            onBlur={() => undefined}
            errors={undefined}
            inherited={undefined}
            siteId={siteId}
            isReadOnly={false}
            stepTitled
          />
        );
        // S-187: "not sure" of a date: say it in words and see the date it makes.
        if (field.kind !== "date" || field.repeatable) return input;
        return (
          <>
            {input}
            <DateInWordsHelper
              onUse={(edtf, note) => {
                const notes = Object.fromEntries(
                  Object.entries(answers.dateNotes ?? {}).filter(([k]) => k !== field.key),
                );
                if (note !== undefined) notes[field.key] = { edtf, note };
                set({
                  ...answers,
                  fields: { ...answers.fields, [field.key]: formValueOf(field, edtf) },
                  dateNotes: notes,
                });
              }}
            />
          </>
        );
      }}
      answerText={(step, a) => {
        if (step.key === TYPE_STEP.key) return typeLabel(a.typeKey);
        if (step.key === "files") {
          if (picked.length === 0) return "";
          const names = picked.map((p) => p.file.name).join(", ");
          return a.batch === true && picked.length > 1
            ? t("wizard.add_item.files_answer_batch", { count: picked.length, names })
            : t("wizard.add_item.files_answer", { count: picked.length, names });
        }
        if (step.key === TITLE_STEP.key) return a.title.trim();
        const field = fieldOf(step);
        if (field === undefined) return "";
        const text = valueText(storedValueOf(field, a.fields[field.key]));
        const note = field.kind === "date" ? liveDateNote(a, field) : undefined;
        return note === undefined || text === ""
          ? text
          : `${text} (${t("wizard.add_item.date_note", { note })})`;
      }}
      checkDuplicates={async (a) => {
        const title = a.title.trim();
        if (title === "") return [];
        const query = new URLSearchParams({ q: title.slice(0, 200), limit: "5" });
        const reply = await api<{ records: readonly ListedRecord[] }>(
          `/api/records?${query.toString()}`,
          { site: siteId },
        );
        return reply.records
          .filter(
            (r) => r.kind === "object" && r.title.trim().toLowerCase() === title.toLowerCase(),
          )
          .map((r): PossibleDuplicate => ({
            id: r.recordId,
            title: r.title,
            href: `/sites/${siteId}/records/${r.recordId}`,
          }));
      }}
      fullForm={(a, notSure) => {
        void navigate(`/sites/${siteId}/records/new`, {
          state: { fromWizard: itemDraft(a, notSure, template, steps) },
        });
      }}
      save={(a, notSure) => saveItem(a, notSure, false)}
      saveForApproval={(a, notSure) => saveItem(a, notSure, true)}
      approvalLabel={t("wizard.add_item.send_for_approval")}
      nextLabel={t("admin.wizard.add_item.save_and_catalog_another")}
    />
  );
}
