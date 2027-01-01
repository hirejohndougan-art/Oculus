/**
 * "Add a person" (T-138g, D-386): the first wizard on the framework (T-179,
 * D-385). Who it is (a person, a family or an organization), the name in
 * its parts (written in the order DACS and the Library of Congress use, as
 * the record editor's name composer does), then the few questions the
 * site's agent template asks that matter most at the start (its required
 * fields, the dates of existence, the history or biography, occupations),
 * then the review with a check for people of a similar name already here.
 * Saved as a draft agent record through `POST /api/records`, like the full
 * form, so the server's checks, approval step and change log apply.
 */
import { useNavigate, useSearchParams } from "react-router";
import { api } from "../api";
import { BackLink, Note } from "../components/ui";
import { FieldInput } from "../records/FieldInput";
import { Choice, TextInput } from "../records/controls";
import {
  AGENT_TYPES,
  formValueOf,
  newDraft,
  recordDraft,
  storedValueOf,
  valueText,
  type Draft,
  type FieldDefinition,
  type FieldTemplate,
  type FormValue,
} from "../records/model";
import { EMPTY_NAME_PARTS, composeName, type NameParts } from "../records/nameParts";
import { useRecordTypes, useSiteAbilities, useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import { Wizard, type PossibleDuplicate } from "./Wizard";
import { stepsFromTemplate, type WizardStep } from "./model";
import { hiddenKeys, smartRecord } from "../records/smartFields";
import { t } from "../i18n";
import { tx } from "../tx";

export const ADD_PERSON = "add-person";

export interface PersonAnswers {
  readonly agentType: string;
  readonly parts: NameParts;
  readonly fields: Readonly<Record<string, FormValue>>;
}

const TYPE_LABELS: Readonly<Record<string, string>> = {
  get person() {
    return t("admin.wizard.add_person.a_person");
  },
  get family() {
    return t("admin.wizard.add_person.a_family");
  },
  get organization() {
    return t("admin.wizard.add_person.an_organization_a_business_a_church");
  },
};

const KIND_STEP: WizardStep = {
  key: "kind",
  get question() {
    return t("admin.wizard.add_person.is_this_a_person_a_family");
  },
  get why() {
    return t("admin.wizard.add_person.it_decides_how_the_name_is");
  },
  required: true,
  allowNotSure: false,
  plainKey: "person_kind",
};

const NAME_STEP: WizardStep = {
  key: "name",
  get question() {
    return t("admin.wizard.add_person.what_is_the_name");
  },
  get why() {
    return t("admin.wizard.add_person.the_name_is_written_in_the");
  },
  required: true,
  allowNotSure: false,
  plainKey: "person_name",
};

/** The template fields asked about at the start: required ones, dates, history, occupations. */
export function askedAtStart(field: FieldDefinition): boolean {
  if (field.required) return true;
  const words = `${field.key} ${field.label}`.toLowerCase();
  return field.kind === "date" || /histor|biograph|occupation|function/.test(words);
}

/** The site's template for people: the agent record type's, else the first for agents. */
export function personTemplate(
  templates: readonly { readonly key: string; readonly template: FieldTemplate }[],
  types: readonly { readonly kind: string; readonly defaultTemplateKey: string }[],
): FieldTemplate | undefined {
  const forAgents = templates.filter((t) => t.template.appliesTo.includes("agent"));
  const typed = types.find((t) => t.kind === "agent");
  return (
    forAgents.find((t) => t.key === typed?.defaultTemplateKey)?.template ??
    forAgents.find((t) => t.key === "isaar-cpf-agent")?.template ??
    forAgents[0]?.template
  );
}

export function personSteps(template: FieldTemplate): WizardStep[] {
  // S-543: a person's dates are when they lived, not when something was made.
  const asked = stepsFromTemplate(template, { only: askedAtStart }).map((s) =>
    s.plainKey === "date" ? { ...s, plainKey: "person_dates" } : s,
  );
  return [KIND_STEP, NAME_STEP, ...asked];
}

function emptyAnswers(template: FieldTemplate): PersonAnswers {
  const fields: Record<string, FormValue> = {};
  for (const f of template.fields) fields[f.key] = formValueOf(f, undefined);
  return { agentType: "person", parts: EMPTY_NAME_PARTS, fields };
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodePerson(raw: unknown, template: FieldTemplate): PersonAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  if (typeof a.agentType !== "string" || !(AGENT_TYPES as readonly string[]).includes(a.agentType))
    return undefined;
  if (typeof a.parts !== "object" || a.parts === null) return undefined;
  const p = a.parts as Record<string, unknown>;
  const parts = { ...EMPTY_NAME_PARTS };
  for (const k of Object.keys(EMPTY_NAME_PARTS) as (keyof NameParts)[]) {
    const v = p[k];
    if (v !== undefined && typeof v !== "string") return undefined;
    if (typeof v === "string") (parts as Record<string, string>)[k] = v.slice(0, 2000);
  }
  const empty = emptyAnswers(template);
  const fields: Record<string, FormValue> = { ...empty.fields };
  const stored = typeof a.fields === "object" && a.fields !== null ? a.fields : {};
  for (const f of template.fields) {
    const v = (stored as Record<string, unknown>)[f.key];
    // Kept as a record keeps it, so read as one: a number, a measurement or a
    // yes or no isn't a form's text (S-2024).
    if (v !== undefined) fields[f.key] = formValueOf(f, v);
  }
  return { agentType: a.agentType, parts, fields };
}

/** The draft record the answers make; "not sure" answers are left empty, never guessed. */
export function personDraft(
  answers: PersonAnswers,
  notSure: readonly string[],
  template: FieldTemplate,
  steps: readonly WizardStep[],
): Draft {
  const base = newDraft("agent", template);
  const fields: Record<string, FormValue> = { ...base.fields };
  for (const f of template.fields) {
    const step = steps.find((s) => s.fieldKey === f.key);
    const unsure = step !== undefined && notSure.includes(step.key);
    fields[f.key] = unsure
      ? formValueOf(f, undefined)
      : (answers.fields[f.key] ?? fields[f.key] ?? "");
  }
  return {
    ...base,
    agentType: answers.agentType,
    title: composeName(answers.agentType, answers.parts),
    fields,
  };
}

function NameStep(props: {
  readonly answers: PersonAnswers;
  readonly set: (a: PersonAnswers) => void;
}) {
  const { answers } = props;
  const type = answers.agentType;
  const part = (key: keyof NameParts) => (value: string) => {
    props.set({ ...answers, parts: { ...answers.parts, [key]: value } });
  };
  const name = composeName(type, answers.parts);
  return (
    <>
      <TextInput
        label={
          type === "person"
            ? t("admin.wizard.add_person.surname_or_the_one_name")
            : t("admin.wizard.add_person.name")
        }
        value={answers.parts.name}
        onChange={part("name")}
        maxLength={300}
        isRequired
      />
      {type === "person" ? (
        <>
          <TextInput
            label={t("admin.wizard.add_person.forenames")}
            value={answers.parts.forenames}
            onChange={part("forenames")}
            maxLength={300}
          />
          <TextInput
            label={t("admin.wizard.add_person.title_or_epithet_if_any")}
            help={t("admin.wizard.add_person.jr_captain_dr")}
            value={answers.parts.title}
            onChange={part("title")}
            maxLength={300}
          />
        </>
      ) : null}
      {type === "organization" ? (
        <TextInput
          label={t("admin.wizard.add_person.subordinate_units_if_any")}
          help={t("admin.wizard.add_person.one_per_line_from_the")}
          value={answers.parts.subordinate}
          onChange={part("subordinate")}
          multiline
        />
      ) : null}
      {type === "person" ? null : (
        <TextInput
          label={t("admin.wizard.add_person.place_if_it_tells_them")}
          value={answers.parts.place}
          onChange={part("place")}
          maxLength={300}
        />
      )}
      <TextInput
        label={t("admin.wizard.add_person.dates_in_the_name_if")}
        help={t("admin.wizard.add_person.leave_out_a_living_person")}
        value={answers.parts.dates}
        onChange={part("dates")}
        maxLength={300}
      />
      <p aria-live="polite">
        {name === "" ? (
          t("admin.wizard.add_person.type_the_name_to_see")
        ) : (
          <>{tx("admin.wizard.add_person.reads_name", { name: <strong>{name}</strong> })}</>
        )}
      </p>
    </>
  );
}

export function AddPerson(props: { readonly siteId: string }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const draftParam = search.get("draft");
  const abilities = useSiteAbilities(siteId);
  const templates = useTemplates(siteId);
  const types = useRecordTypes(siteId);

  if (abilities.isPending || templates.isPending || types.isPending) {
    return <p role="status">{t("admin.wizard.add_person.loading")}</p>;
  }
  if (abilities.data?.createKinds.includes("agent") !== true) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.add_person.add_a_person")}</h1>
        <Note tone="blue">{t("admin.wizard.add_person.your_role_on_this_site")}</Note>
      </>
    );
  }
  const template = personTemplate(templates.data ?? [], types.data ?? []);
  if (template === undefined) {
    return (
      <>
        <BackLink href={`/sites/${siteId}/wizards`}>
          {t("common.back_to", { place: t("admin.wizard.add_person.wizards") })}
        </BackLink>
        <h1 className={styles.pageTitle}>{t("admin.wizard.add_person.add_a_person")}</h1>
        <Note tone="amber">{t("admin.wizard.add_person.there_is_no_template_for_people")}</Note>
      </>
    );
  }
  const steps = personSteps(template);
  const fieldOf = (step: WizardStep) => template.fields.find((f) => f.key === step.fieldKey);
  // Smart forms (T-194c, D-612): a field its rule hides isn't asked, and one
  // that fills itself never is.
  const stepsFor = (a: PersonAnswers): readonly WizardStep[] => {
    const values = recordDraft(personDraft(a, [], template, steps), template).fields as Readonly<
      Record<string, unknown>
    >;
    const hidden = hiddenKeys(template, values);
    return steps.filter((s) => {
      const f = fieldOf(s);
      return f === undefined || (!hidden.has(f.key) && f.calculate === undefined);
    });
  };

  return (
    <Wizard<PersonAnswers>
      key={draftParam ?? "new"}
      siteId={siteId}
      wizard={ADD_PERSON}
      title={t("admin.wizard.add_person.add_a_person")}
      lead={t("admin.wizard.add_person.a_person_family_or_organization")}
      steps={steps}
      stepsFor={stepsFor}
      initial={emptyAnswers(template)}
      draftId={draftParam ?? undefined}
      decode={(raw) => decodePerson(raw, template)}
      encode={(a) => ({
        agentType: a.agentType,
        parts: a.parts,
        fields: Object.fromEntries(
          template.fields
            .map((f) => [f.key, storedValueOf(f, a.fields[f.key])] as const)
            .filter(([, v]) => v !== undefined),
        ),
      })}
      label={(a) => composeName(a.agentType, a.parts) || t("admin.wizard.add_person.a_new_person")}
      renderStep={(step, answers, set) => {
        if (step.key === KIND_STEP.key) {
          return (
            <Choice
              label={t("admin.wizard.add_person.who_is_it")}
              value={answers.agentType}
              onChange={(v) => {
                set({ ...answers, agentType: v === "" ? "person" : v });
              }}
              options={AGENT_TYPES.map((t) => ({ id: t, label: TYPE_LABELS[t] ?? t }))}
            />
          );
        }
        if (step.key === NAME_STEP.key) return <NameStep answers={answers} set={set} />;
        const field = fieldOf(step);
        if (field === undefined) return null;
        return (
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
            stepTitled
          />
        );
      }}
      answerText={(step, a) => {
        if (step.key === KIND_STEP.key) return TYPE_LABELS[a.agentType] ?? a.agentType;
        // The name step is answered once the surname (or the one name) is given.
        if (step.key === NAME_STEP.key) {
          return a.parts.name.trim() === "" ? "" : composeName(a.agentType, a.parts);
        }
        const field = fieldOf(step);
        return field === undefined ? "" : valueText(storedValueOf(field, a.fields[field.key]));
      }}
      checkDuplicates={async (a) => {
        const name = a.parts.name.trim();
        if (name === "") return [];
        const query = new URLSearchParams({ kind: "agent", q: name.slice(0, 200), limit: "10" });
        const reply = await api<{
          authorities: readonly { recordId: string; title: string }[];
        }>(`/api/authorities?${query.toString()}`, { site: siteId });
        return reply.authorities.map((r): PossibleDuplicate => ({
          id: r.recordId,
          title: r.title,
          href: `/sites/${siteId}/authorities/${r.recordId}`,
        }));
      }}
      fullForm={(a, notSure) => {
        void navigate(`/sites/${siteId}/records/new`, {
          state: { fromWizard: personDraft(a, notSure, template, steps) },
        });
      }}
      save={async (a, notSure) => {
        const draft = personDraft(a, notSure, template, steps);
        const saved = await api<{ record: { id: string } }>("/api/records", {
          method: "POST",
          // A hidden field sends nothing, a calculated one what it works out (T-194c).
          body: { record: smartRecord(recordDraft(draft, template), template, undefined) },
          site: siteId,
        });
        return { title: draft.title, href: `/sites/${siteId}/authorities/${saved.record.id}` };
      }}
      nextLabel={t("admin.wizard.add_person.save_and_add_another")}
    />
  );
}
