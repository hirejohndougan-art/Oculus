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
 */
import { useNavigate, useSearchParams } from "react-router";
import { t } from "../i18n";
import { api } from "../api";
import { Note, TextLink } from "../components/ui";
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
import { hiddenKeys, smartRecord } from "../records/smartFields";

export const ADD_ITEM = "add-item";

export interface ItemAnswers {
  readonly typeKey: string;
  readonly title: string;
  readonly fields: Readonly<Record<string, FormValue>>;
}

export type ItemGroup = "what" | "who" | "from" | "lives" | "rights";

const GROUP_ORDER: readonly ItemGroup[] = ["what", "who", "from", "lives", "rights"];

const GROUP_WHY: Readonly<Record<ItemGroup, string>> = {
  what: 'What the item shows and when helps people find it. Words like "about 1920" are fine.',
  who: "Linking to the person or organization keeps every mention of them together.",
  from: "Where it came from is the start of its history, and what a donor was promised.",
  lives: "A box and shelf are how the next person finds it again.",
  rights: "Rights decide who may see it and use it, and whether it can be published.",
};

const TYPE_STEP: WizardStep = {
  key: "kind",
  question: "What is it?",
  why: "It decides which questions are asked and how the item is listed.",
  required: false,
  allowNotSure: true,
};

const TITLE_STEP: WizardStep = {
  key: "title",
  question: "What is it called?",
  why: "A short title in your own words; you can improve it later. It is public once the record is published.",
  required: true,
  allowNotSure: false,
};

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

export function itemSteps(template: FieldTemplate, hasTypes: boolean): WizardStep[] {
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
  return [...(hasTypes ? [TYPE_STEP] : []), TITLE_STEP, ...ordered];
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
  return { typeKey: a.typeKey.slice(0, 80), title: a.title.slice(0, 2000), fields };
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
  return { ...base, title: answers.title.trim(), fields };
}

export function AddItem(props: { readonly siteId: string }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const draftParam = search.get("draft");
  const abilities = useSiteAbilities(siteId);
  const templates = useTemplates(siteId);
  const types = useRecordTypes(siteId);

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
  const steps = itemSteps(template, kinds.length > 0);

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

  /** Saves the draft item; with `forApproval`, then sends it for review like the full form's button. */
  async function saveItem(
    a: ItemAnswers,
    notSure: readonly string[],
    forApproval: boolean,
  ): Promise<SavedRecord> {
    const draft = itemDraft(a, notSure, itemTemplateNow, steps);
    const saved = await api<{ record: { id: string }; version?: number }>("/api/records", {
      method: "POST",
      // A hidden field sends nothing, a calculated one what it works out (T-194c).
      body: {
        record: smartRecord(recordDraft(draft, itemTemplateNow), itemTemplateNow, undefined),
      },
      site: siteId,
    });
    const href = `/sites/${siteId}/records/${saved.record.id}`;
    if (!forApproval) return { title: draft.title, href };
    await api(`/api/records/${encodeURIComponent(saved.record.id)}/submit-for-review`, {
      method: "POST",
      body: {},
      ifMatch: saved.version ?? 1,
      site: siteId,
    });
    return { title: draft.title, href, madeWhat: t("wizard.add_item.sent_for_approval") };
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
      })}
      label={(a) => a.title.trim() || "A new item"}
      renderStep={(step, answers, set) => {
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
        const input = (
          <FieldInput
            field={field}
            value={answers.fields[field.key] ?? formValueOf(field, undefined)}
            onChange={(v) => {
              set({ ...answers, fields: { ...answers.fields, [field.key]: v } });
            }}
            onBlur={() => undefined}
            errors={undefined}
            inherited={undefined}
            siteId={siteId}
            isReadOnly={false}
          />
        );
        // S-187: "not sure" of a date: say it in words and see the date it makes.
        if (field.kind !== "date" || field.repeatable) return input;
        return (
          <>
            {input}
            <DateInWordsHelper
              onUse={(edtf) => {
                set({
                  ...answers,
                  fields: { ...answers.fields, [field.key]: formValueOf(field, edtf) },
                });
              }}
            />
          </>
        );
      }}
      answerText={(step, a) => {
        if (step.key === TYPE_STEP.key) return typeLabel(a.typeKey);
        if (step.key === TITLE_STEP.key) return a.title.trim();
        const field = fieldOf(step);
        return field === undefined ? "" : valueText(storedValueOf(field, a.fields[field.key]));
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
      nextLabel="Save and catalog another"
    />
  );
}
