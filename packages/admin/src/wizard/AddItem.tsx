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
 *
 * S-931d: it starts with "What do you have?" in plain words (`have.ts`),
 * which picks the kind of record: an item, an archival unit for a box,
 * folder or album, a place or an event, each with its own template's
 * questions; a person goes on to the "Add a person" wizard. Type and Format
 * are filled in from the answer where the template has them, and asked so
 * they can be changed.
 */
import { useId, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { FileTrigger } from "react-aria-components";
import { t } from "../i18n";
import { api, serverWords } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { FieldInput } from "../records/FieldInput";
import { Choice, TextInput } from "../records/controls";
import { CatalogPicker } from "../accessions/CatalogPicker";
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
import { RecordingNote, UploadGuide } from "../records/UploadGuide";
import { mayCatalog } from "./way";
import { QUESTION_ID, Wizard, type PossibleDuplicate, type SavedRecord } from "./Wizard";
import { DateInWordsHelper } from "./DateInWords";
import { WizardProblem, stepsFromTemplate, type WizardStep } from "./model";
import { PlainTerm } from "./PlainTerm";
import { profileOfTemplate } from "./plain";
import { addFileToItem, scanTemplateFor } from "./itemFiles";
import { hiddenKeys, smartRecord } from "../records/smartFields";
import {
  NOT_SURE,
  asksOf,
  fillsAs,
  fillsOf,
  haveHint,
  haveLabel,
  haveOf,
  havesFor,
  kindOf,
  stillFilled,
  typeFor,
  type Ask,
  type Have,
  type HaveAnswer,
} from "./have";

export const ADD_ITEM = "add-item";

/** A date made by the "Not sure of the date?" helper, and what its words said that the date can't. */
export interface DateNote {
  readonly edtf: string;
  readonly note: string;
}

export interface ItemAnswers extends HaveAnswer {
  /** The collection or other unit a box, folder or album is part of, if any (S-931d). */
  readonly parentId: string;
  readonly parentTitle: string;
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
    return t("wizard.add_item.which_type");
  },
  get why() {
    return t("admin.wizard.add_item.it_decides_which_questions_are_asked");
  },
  required: false,
  allowNotSure: true,
  plainKey: "item_kind",
};

/** "What do you have?" (S-931d), and what "I'm not sure" asks after it. */
const HAVE_STEP: WizardStep = {
  key: "have",
  get question() {
    return t("wizard.have.question");
  },
  get why() {
    return t("wizard.have.why");
  },
  required: true,
  allowNotSure: false,
};
const LIKE_STEP: WizardStep = {
  key: "have-like",
  get question() {
    return t("wizard.have.like.question");
  },
  get why() {
    return t("wizard.have.ask_why");
  },
  required: true,
  allowNotSure: false,
};
const WHICH_STEP: WizardStep = {
  key: "have-which",
  get question() {
    return t("wizard.have.which.question");
  },
  get why() {
    return t("wizard.have.ask_why");
  },
  required: true,
  allowNotSure: false,
};
const PARENT_STEP: WizardStep = {
  key: "parent",
  get question() {
    return t("wizard.add_item.parent_question");
  },
  get why() {
    return t("wizard.add_item.parent_why");
  },
  required: false,
  allowNotSure: true,
};

/** The first question's steps for what was answered so far. */
export function haveSteps(a: HaveAnswer, haves: readonly Have[]): WizardStep[] {
  return [HAVE_STEP, ...asksOf(a, haves).map((ask) => ("like" in ask ? LIKE_STEP : WHICH_STEP))];
}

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
export function filesStep(recording = false): WizardStep {
  // A tape or film: its own words, on the first-time path too.
  if (recording) {
    return {
      key: "files",
      question: t("wizard.add_item.recording_question"),
      why: t("wizard.add_item.recording_why"),
      required: false,
      allowNotSure: false,
    };
  }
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

/** The template for a kind of record: its first type's own, else the first for that kind. */
export function itemTemplate(
  templates: readonly TemplateSummary[],
  types: readonly RecordTypeSummary[],
  kind = "object",
): FieldTemplate | undefined {
  const forItems = templates.filter((t) => t.template.appliesTo.includes(kind));
  const typed = types.find((t) => t.kind === kind);
  return (
    forItems.find((t) => t.key === typed?.defaultTemplateKey)?.template ?? forItems[0]?.template
  );
}

/** The site's item types that use `template` (the ones this wizard can file under). */
export function itemTypes(
  types: readonly RecordTypeSummary[],
  template: FieldTemplate,
  kind = "object",
): RecordTypeSummary[] {
  return types.filter((t) => t.kind === kind && t.defaultTemplateKey === template.key);
}

export function itemSteps(
  template: FieldTemplate,
  hasTypes: boolean,
  offersFiles = false,
  have?: Have,
): WizardStep[] {
  const groupOf = new Map<string, ItemGroup>();
  for (const f of template.fields) {
    // Type and Format are asked when an answer fills them, so they can be changed (S-931d).
    const filled = have !== undefined && kindOf(have) === "object" && fillsAs(f) !== undefined;
    const g = itemGroupOf(f) ?? (f.required || filled ? "what" : undefined);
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
    ...(offersFiles ? [own(filesStep(have === "recording"))] : []),
    own(TITLE_STEP),
    ...(have === "container" ? [PARENT_STEP] : []),
    ...ordered,
  ];
}

/** A new wizard's answers: nothing chosen, so no template's fields yet. */
export const EMPTY_ITEM: ItemAnswers = Object.freeze({
  have: "",
  like: "",
  which: "",
  parentId: "",
  parentTitle: "",
  typeKey: "",
  title: "",
  fields: Object.freeze({}),
});

/** The first question's answers in stored answers; an item for a wizard left before S-931d asked it. */
export function decodeHave(raw: unknown): HaveAnswer {
  const a = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown, missing: string) => (typeof v === "string" ? v.slice(0, 40) : missing);
  return { have: text(a.have, "object"), like: text(a.like, ""), which: text(a.which, "") };
}

/** What one kind of answer is asked with: its template and its types. */
export interface Form {
  readonly kind: string;
  readonly template: FieldTemplate;
  readonly types: readonly RecordTypeSummary[];
}

/** Whether a form value has the shape this field's form gives (one part or a list, text or parts). */
function fits(field: FieldDefinition, value: FormValue | undefined): boolean {
  if (value === undefined) return false;
  const shape = (v: FormValue): string => {
    const part: unknown = Array.isArray(v) ? v[0] : v;
    const parts = typeof part === "object" && part !== null ? Object.keys(part).sort() : [];
    return `${String(Array.isArray(v))} ${typeof part} ${parts.join(" ")}`;
  };
  return shape(value) === shape(formValueOf(field, undefined));
}

/**
 * The answers with the first question answered differently (S-931d): what
 * the old answer filled in goes, what the person typed stays where the new
 * template has the same field, and the new answer's Type, Format and the
 * site's own type are filled in where nothing was typed.
 */
export function answerHave(
  a: ItemAnswers,
  next: HaveAnswer,
  haves: readonly Have[],
  formOf: (have: Have) => Form | undefined,
): ItemAnswers {
  const before = haveOf(a, haves);
  const after = haveOf(next, haves);
  const answers = { ...a, have: next.have, like: next.like, which: next.which };
  if (before === after) return answers;
  const old = before === undefined ? undefined : formOf(before);
  const now = after === undefined ? undefined : formOf(after);
  const template = now?.template ?? old?.template;
  if (template === undefined) return answers;
  const gone = old === undefined ? {} : fillsOf(old.template, before);
  const fills = now === undefined ? {} : fillsOf(template, after);
  const fields: Record<string, FormValue> = {};
  for (const f of template.fields) {
    const was = old?.template.fields.find((x) => x.key === f.key);
    const same = was === undefined || (was.kind === f.kind && was.repeatable === f.repeatable);
    const value = same && fits(f, a.fields[f.key]) ? a.fields[f.key] : undefined;
    const typed = stillFilled(f, value, gone) ? undefined : value;
    fields[f.key] =
      typed !== undefined && storedValueOf(f, typed) !== undefined
        ? typed
        : formValueOf(f, fills[f.key]);
  }
  const types = now?.types ?? [];
  const guessed = old === undefined ? "" : typeFor(old.types, before);
  const typeKey =
    a.typeKey !== "" && a.typeKey !== guessed && types.some((x) => x.key === a.typeKey)
      ? a.typeKey
      : typeFor(types, after);
  return { ...answers, fields, typeKey };
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeItem(raw: unknown, template: FieldTemplate): ItemAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  if (typeof a.typeKey !== "string" || typeof a.title !== "string") return undefined;
  const fields: Record<string, FormValue> = Object.fromEntries(
    template.fields.map((f) => [f.key, formValueOf(f, undefined)]),
  );
  const stored = typeof a.fields === "object" && a.fields !== null ? a.fields : {};
  for (const f of template.fields) {
    const v = (stored as Record<string, unknown>)[f.key];
    // Kept as a record keeps it, so read as one: a number, a measurement or a
    // yes or no isn't a form's text (S-2024).
    if (v !== undefined) fields[f.key] = formValueOf(f, v);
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
    ...decodeHave(raw),
    parentId: typeof a.parentId === "string" ? a.parentId.slice(0, 80) : "",
    parentTitle: typeof a.parentTitle === "string" ? a.parentTitle.slice(0, 500) : "",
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
  kind = "object",
): Draft {
  // "Not sure" of the type leaves out the one the first question filled in.
  const typeKey = notSure.includes(TYPE_STEP.key) ? "" : answers.typeKey;
  const made = newDraft(kind, template, typeKey);
  // A box, folder or album holds things without being a whole collection:
  // the file level, inside the unit it was said to be part of (S-931d).
  const base =
    kind === "archival_unit"
      ? {
          ...made,
          level: "file",
          parentId: notSure.includes(PARENT_STEP.key) ? "" : answers.parentId,
        }
      : made;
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

/** The most files one item, or one batch, is given at once. */
const MAX_FILES = 500;
/** What a computer keeps in a folder for itself (.DS_Store, Thumbs.db), never a photo. */
const NOT_A_PHOTO = /^(\.|thumbs\.db$|desktop\.ini$)/i;

/** The photo or scan step's controls (S-471): choose files, take a photo, or choose a folder. */
function FilesStep(props: {
  readonly answers: ItemAnswers;
  readonly set: (answers: ItemAnswers) => void;
  readonly picked: readonly Picked[];
  readonly setPicked: (picked: readonly Picked[]) => void;
}) {
  const { answers, picked } = props;
  const [leftOut, setLeftOut] = useState(0);
  const choose = (list: FileList | null) => {
    if (list === null) return;
    // A folder holds other things too: only its files with something in them.
    const usable = [...list].filter((f) => f.size > 0 && !NOT_A_PHOTO.test(f.name));
    const files = usable.slice(0, MAX_FILES - picked.length);
    setLeftOut(usable.length - files.length);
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
      <UploadGuide />
      {leftOut === 0 ? null : (
        <Note tone="amber" alert>
          {t("wizard.add_item.files_limit", { max: MAX_FILES, count: leftOut })}
        </Note>
      )}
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
                </Button>{" "}
                <RecordingNote file={p.file} />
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

/**
 * One answer among a few, each with a hint under it (S-931d): ordinary radio
 * buttons, so the arrow keys, a screen reader and a thumb all work. The
 * step's question names the group.
 */
function HaveChoices(props: {
  readonly value: string;
  readonly options: readonly {
    readonly id: string;
    readonly label: string;
    readonly hint: string;
  }[];
  readonly onChange: (id: string) => void;
}): ReactNode {
  const name = useId();
  return (
    <div role="radiogroup" aria-labelledby={QUESTION_ID} className={styles.haves}>
      {props.options.map((o) => (
        <label key={o.id} className={styles.have}>
          <input
            type="radio"
            name={name}
            value={o.id}
            checked={props.value === o.id}
            aria-labelledby={`${name}-${o.id}`}
            aria-describedby={`${name}-${o.id}-hint`}
            onChange={() => {
              props.onChange(o.id);
            }}
          />
          <span>
            <strong id={`${name}-${o.id}`}>{o.label}</strong>
            <span id={`${name}-${o.id}-hint`} className={styles.meta}>
              {o.hint}
            </span>
          </span>
        </label>
      ))}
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
  // A batch that stopped partway goes on as one, even with a single photo left (S-2025).
  const [stopped, setStopped] = useState(false);

  if (abilities.isPending || templates.isPending || types.isPending) {
    return <p role="status">{t("common.loading")}</p>;
  }
  if (abilities.data === undefined || !mayCatalog(abilities.data.createKinds)) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("wizard.add_item.title")}</h1>
        <Note tone="blue">{t("wizard.add_item.no_rights")}</Note>
      </>
    );
  }
  const createKinds = abilities.data.createKinds;
  // S-931d: only what the person may make here, and what has a template to ask with.
  const haves = havesFor(
    (kind) =>
      createKinds.includes(kind) &&
      itemTemplate(templates.data ?? [], types.data ?? [], kind) !== undefined,
  );
  const firstHave = haves[0];
  if (firstHave === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("wizard.add_item.title")}</h1>
        <Note tone="amber">{t("wizard.add_item.no_template")}</Note>
        <TextLink href={`/sites/${siteId}`}>{t("wizard.add_item.back_to_items")}</TextLink>
      </>
    );
  }
  const formOf = (have: Have): Form | undefined => {
    const kind = kindOf(have);
    const template = itemTemplate(templates.data ?? [], types.data ?? [], kind);
    return template === undefined
      ? undefined
      : { kind, template, types: itemTypes(types.data ?? [], template, kind) };
  };
  const anyForm = formOf(firstHave);
  if (anyForm === undefined) return null;
  /** What the answers so far are asked with; before the first answer, the first one offered. */
  const formFor = (a: HaveAnswer): Form => {
    const have = haveOf(a, haves);
    return (have === undefined ? undefined : formOf(have)) ?? anyForm;
  };
  // S-471: a photo or scan step when the site may keep scans and the person may add them.
  const scanTemplateOf = (form: Form) =>
    form.kind === "object" && createKinds.includes("digital_asset")
      ? scanTemplateFor(templates.data ?? [], form.template.key)
      : undefined;
  const allStepsOf = (a: ItemAnswers): readonly WizardStep[] => {
    const have = haveOf(a, haves);
    // A person goes on to their own wizard: nothing more is asked here.
    if (have === "person") return haveSteps(a, haves);
    const form = formFor(a);
    return [
      ...haveSteps(a, haves),
      ...itemSteps(
        form.template,
        form.types.length > 0,
        scanTemplateOf(form) !== undefined,
        have ?? firstHave,
      ),
    ];
  };
  const fieldOf = (step: WizardStep, a: ItemAnswers) =>
    formFor(a).template.fields.find((f) => f.key === step.fieldKey);
  const draftFrom = (a: ItemAnswers, notSure: readonly string[]) => {
    const form = formFor(a);
    return itemDraft(a, notSure, form.template, allStepsOf(a), form.kind);
  };
  // Smart forms (T-194c, D-612): a field its rule hides isn't asked, and one
  // that fills itself never is.
  const stepsFor = (a: ItemAnswers): readonly WizardStep[] => {
    const { template } = formFor(a);
    const hidden = hiddenKeys(
      template,
      recordDraft(draftFrom(a, []), template).fields as Readonly<Record<string, unknown>>,
    );
    return allStepsOf(a).filter((s) => {
      const f = fieldOf(s, a);
      return f === undefined || (!hidden.has(f.key) && f.calculate === undefined);
    });
  };
  const typeLabel = (a: ItemAnswers) =>
    formFor(a).types.find((t) => t.key === a.typeKey)?.label ?? "";
  /** Where a saved record of this kind opens. */
  const pageOf = (kind: string, id: string) =>
    kind === "archival_unit"
      ? `/sites/${siteId}/collections/${id}`
      : kind === "object"
        ? `/sites/${siteId}/records/${id}`
        : `/sites/${siteId}/authorities/${id}`;
  const choosePicked = (next: readonly Picked[]) => {
    setPicked(next);
    setStopped(false);
    setPickedTotal(next.reduce((m, p) => Math.max(m, p.n), 0));
  };

  /**
   * Saves one draft item titled `title` and adds `files` to it: the names of
   * files that failed, and why it wasn't sent for approval when that failed.
   * Once the item is saved nothing here throws: trying again would make a
   * second one (S-2025).
   */
  async function saveOne(
    a: ItemAnswers,
    notSure: readonly string[],
    title: string,
    files: readonly File[],
    forApproval: boolean,
  ): Promise<{
    readonly id: string;
    readonly failed: readonly string[];
    readonly notSent?: string;
  }> {
    const form = formFor(a);
    const scanTemplate = scanTemplateOf(form);
    const draft = { ...draftFrom(a, notSure), title };
    const saved = await api<{ record: { id: string }; version?: number }>("/api/records", {
      method: "POST",
      // A hidden field sends nothing, a calculated one what it works out (T-194c).
      body: {
        record: smartRecord(recordDraft(draft, form.template), form.template, undefined),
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
      try {
        await api(`/api/records/${encodeURIComponent(saved.record.id)}/submit-for-review`, {
          method: "POST",
          body: {},
          ifMatch: saved.version ?? 1,
          site: siteId,
        });
      } catch (error) {
        return { id: saved.record.id, failed, notSent: serverWords(error) };
      }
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
    const { kind } = formFor(a);
    if (kind !== "object" || a.batch !== true || (picked.length < 2 && !stopped)) {
      const made = await saveOne(
        a,
        notSure,
        title,
        picked.map((p) => p.file),
        forApproval,
      );
      choosePicked([]);
      const what =
        made.notSent !== undefined
          ? t("wizard.add_item.not_sent", { problem: made.notSent })
          : forApproval
            ? t("wizard.add_item.sent_for_approval")
            : t("wizard.add_item.saved_draft");
      return {
        title,
        href: pageOf(kind, made.id),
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
    const notSent: string[] = [];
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
        if (made.notSent !== undefined) notSent.push(made.notSent);
      } catch (error) {
        // What was saved stays saved; only the photos left are kept for another try.
        setPicked(left);
        setStopped(true);
        throw new WizardProblem(
          t("wizard.add_item.batch_stopped", { done, problem: serverWords(error) }),
          { cause: error },
        );
      }
      done += 1;
      left = left.filter((x) => x !== p);
    }
    choosePicked([]);
    const what =
      notSent.length > 0
        ? t("wizard.add_item.not_sent_many", {
            count: notSent.length,
            problem: [...new Set(notSent)].slice(0, 3).join(" "),
          })
        : forApproval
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
      steps={allStepsOf(EMPTY_ITEM)}
      stepsFor={stepsFor}
      initial={EMPTY_ITEM}
      check={(step, a) =>
        // Nothing is asked of a kind nobody chose: the first question is answered first.
        (step.key === HAVE_STEP.key && a.have === "") ||
        (step.key === LIKE_STEP.key && a.like === "") ||
        (step.key === WHICH_STEP.key && haveOf(a, haves) === undefined)
          ? t("wizard.have.choose")
          : undefined
      }
      elsewhere={(a) =>
        haveOf(a, haves) === "person"
          ? () => {
              void navigate(`/sites/${siteId}/wizards/add-person`);
            }
          : undefined
      }
      draftId={draftParam ?? undefined}
      decode={(raw) => decodeItem(raw, formFor(decodeHave(raw)).template)}
      encode={(a) => ({
        have: a.have,
        like: a.like,
        which: a.which,
        parentId: a.parentId,
        parentTitle: a.parentTitle,
        typeKey: a.typeKey,
        title: a.title,
        fields: Object.fromEntries(
          formFor(a)
            .template.fields.map((f) => [f.key, storedValueOf(f, a.fields[f.key])] as const)
            .filter(([, v]) => v !== undefined),
        ),
        dateNotes: a.dateNotes ?? {},
        batch: a.batch === true,
        fileNames: a.fileNames ?? [],
      })}
      label={(a) => a.title.trim() || t("admin.wizard.add_item.a_new_item")}
      renderStep={(step, answers, set, mode) => {
        const asks = asksOf(answers, haves);
        const answer = (next: Partial<HaveAnswer>) => {
          const { have, like, which } = answers;
          set(answerHave(answers, { have, like, which, ...next }, haves, formOf));
        };
        if (step.key === HAVE_STEP.key) {
          return (
            <HaveChoices
              value={answers.have}
              options={[...haves, NOT_SURE].map((h) => ({
                id: h,
                label: haveLabel(h),
                hint: haveHint(h),
              }))}
              onChange={(have) => {
                answer({ have, like: "", which: "" });
              }}
            />
          );
        }
        if (step.key === LIKE_STEP.key) {
          return (
            <HaveChoices
              value={answers.like}
              options={asks
                .flatMap((ask: Ask) => ("like" in ask ? ask.like : []))
                .map((like) => ({
                  id: like,
                  label: t(`wizard.have.like.${like}.label`),
                  hint: t(`wizard.have.like.${like}.hint`),
                }))}
              onChange={(like) => {
                answer({ like, which: "" });
              }}
            />
          );
        }
        if (step.key === WHICH_STEP.key) {
          return (
            <HaveChoices
              value={answers.which}
              options={asks
                .flatMap((ask: Ask) => ("which" in ask ? ask.which : []))
                .map((h) => ({
                  id: h,
                  label: t(`wizard.have.which.${h}.label`),
                  hint: t(`wizard.have.which.${h}.hint`),
                }))}
              onChange={(which) => {
                answer({ which });
              }}
            />
          );
        }
        if (step.key === PARENT_STEP.key) {
          return (
            <>
              {answers.parentId === "" ? null : (
                <p>
                  {t("wizard.add_item.parent_chosen", { title: answers.parentTitle })}{" "}
                  <Button
                    variant="link"
                    onPress={() => {
                      set({ ...answers, parentId: "", parentTitle: "" });
                    }}
                  >
                    {t("wizard.term.remove_button")}
                  </Button>
                </p>
              )}
              <CatalogPicker
                label={t("wizard.add_item.parent_find")}
                want="record"
                kinds={["archival_unit"]}
                verb={t("admin.wizard.add_loan.choose")}
                onChoose={(hit) => {
                  set({ ...answers, parentId: hit.recordId, parentTitle: hit.title });
                }}
              />
            </>
          );
        }
        if (step.key === TYPE_STEP.key) {
          return (
            <Choice
              label={t("wizard.add_item.what_kind")}
              value={answers.typeKey}
              onChange={(v) => {
                set({ ...answers, typeKey: v });
              }}
              options={formFor(answers).types.map((t) => ({ id: t.key, label: t.label }))}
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
        const field = fieldOf(step, answers);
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
            numbering="fill"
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
        if (step.key === HAVE_STEP.key) return a.have === "" ? "" : haveLabel(a.have);
        if (step.key === LIKE_STEP.key) {
          return a.like === "" ? "" : t(`wizard.have.like.${a.like}.label`);
        }
        if (step.key === WHICH_STEP.key) {
          return a.which === "" ? "" : t(`wizard.have.which.${a.which}.label`);
        }
        if (step.key === PARENT_STEP.key) return a.parentTitle;
        if (step.key === TYPE_STEP.key) return typeLabel(a);
        if (step.key === "files") {
          if (picked.length === 0) return "";
          const names = picked.map((p) => p.file.name).join(", ");
          return a.batch === true && picked.length > 1
            ? t("wizard.add_item.files_answer_batch", { count: picked.length, names })
            : t("wizard.add_item.files_answer", { count: picked.length, names });
        }
        if (step.key === TITLE_STEP.key) return a.title.trim();
        const field = fieldOf(step, a);
        if (field === undefined) return "";
        const text = valueText(storedValueOf(field, a.fields[field.key]));
        const note = field.kind === "date" ? liveDateNote(a, field) : undefined;
        return note === undefined || text === ""
          ? text
          : `${text} (${t("wizard.add_item.date_note", { note })})`;
      }}
      checkDuplicates={async (a) => {
        const title = a.title.trim();
        const { kind } = formFor(a);
        if (title === "") return [];
        // Only its own kind: a scan or a place of that name would fill the few asked for.
        const query = new URLSearchParams({ q: title.slice(0, 200), kind, limit: "5" });
        const reply = await api<{ records: readonly ListedRecord[] }>(
          `/api/records?${query.toString()}`,
          { site: siteId },
        );
        return reply.records
          .filter((r) => r.kind === kind && r.title.trim().toLowerCase() === title.toLowerCase())
          .map((r): PossibleDuplicate => ({
            id: r.recordId,
            title: r.title,
            href: pageOf(kind, r.recordId),
          }));
      }}
      fullForm={(a, notSure) => {
        const have = haveOf(a, haves);
        const form = `/sites/${siteId}/records/new`;
        // Before the first answer there is no form to fill in: it asks the kind itself.
        if (have === undefined) void navigate(form);
        else if (have === "person") void navigate(`${form}?kind=agent`);
        else void navigate(form, { state: { fromWizard: draftFrom(a, notSure) } });
      }}
      save={(a, notSure) => saveItem(a, notSure, false)}
      saveForApproval={(a, notSure) => saveItem(a, notSure, true)}
      approvalLabel={t("wizard.add_item.send_for_approval")}
      nextLabel={t("admin.wizard.add_item.save_and_catalog_another")}
    />
  );
}
