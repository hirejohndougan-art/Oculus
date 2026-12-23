/**
 * "Make a deed of gift form" (T-188): a guided T-069. Start from one of the
 * starter templates (the nine the attorney approved wording for) or from a
 * copy of one of the organization's own, say which choices the donor gets
 * (restrictions, what happens to items the organization doesn't keep), see
 * whose name goes on it, and save it as a draft for the person allowed to
 * approve deed wording. Everything goes through the template routes
 * (`POST /api/deed-templates` with `copyOf`, then `PUT` with `If-Match`), so
 * the server's checks apply and nothing here approves anything: a copy is
 * always a new draft, and its wording needs its own approval before a donor
 * sees it. Other languages are added as translations on the template's page
 * (T-069f).
 *
 * S-475 added what T-188 left: the copyright route as a question (starting
 * from the standard deed, who keeps the copyright picks between the starter
 * that transfers it and the one where the donor keeps it and gives a
 * license), and the preview step shows the form as it will be saved, on a
 * phone and as the printed page (DeedPreview), read through
 * `GET /api/deed-templates/starters/:key` or the template's own route.
 */
import { t } from "../i18n";
import { DeedPreview } from "./DeedPreview";
import { ApiError, api, problemText } from "../api";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import type {
  DeedBlock,
  DeedSection,
  DeedTemplate,
  DeedTemplateView,
  StarterSummary,
} from "../deeds/model";
import type { DeedTemplateSummary } from "../deeds/model";
import { Wizard } from "./Wizard";
import type { WizardStep } from "./model";

export const ADD_DEED_FORM = "add-deed-form";

export interface DeedFormAnswers {
  /** `starter:<key>` or `template:<id>`; "" until chosen. */
  readonly source: string;
  /** The words shown for the source in the review. */
  readonly sourceLabel: string;
  readonly title: string;
  /** "keep" or "leave out" the donor's restriction choice. */
  readonly restrictions: string;
  /** "keep" or "leave out" the question on items the organization doesn't keep. */
  readonly disposal: string;
}

const EMPTY: DeedFormAnswers = Object.freeze({
  source: "",
  sourceLabel: "",
  title: "",
  restrictions: "keep",
  disposal: "keep",
});

/** The two starters the copyright question chooses between. */
export const COPYRIGHT_ROUTES: Readonly<Record<"transfer" | "keep", string>> = Object.freeze({
  transfer: "starter:standard-deed",
  keep: "starter:donor-keeps-copyright",
});

/** Which copyright route a source is, or undefined when the question doesn't apply. */
export function copyrightRoute(source: string): "transfer" | "keep" | undefined {
  if (source === COPYRIGHT_ROUTES.transfer) return "transfer";
  if (source === COPYRIGHT_ROUTES.keep) return "keep";
  return undefined;
}

export const DEED_FORM_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "start",
    question: "Which form do you want to start from?",
    why: "A starter has wording the attorney approved; a copy of one of your own keeps what you already settled. Either way it starts as a draft.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "copyright",
    question: "Who keeps the copyright?",
    why: "The donor can give you the copyright with the gift, or keep it and give you a license to copy, publish and share. The two starters have attorney-approved wording for each.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "name",
    question: "What should the form be called?",
    why: "Staff see this name when they choose a form for a gift.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "organization",
    question: "Whose name goes on it?",
    why: "The form says who the donor is giving to. The name comes from your organization's settings, so change it there, not in the form.",
    required: false,
    allowNotSure: false,
  },
  {
    key: "restrictions",
    question: "Can the donor ask for restrictions?",
    why: "Some donors want papers closed for a time. Leave the question out if your organization accepts only open gifts.",
    required: false,
    allowNotSure: true,
  },
  {
    key: "disposal",
    question: "Does the donor say what happens to items you don't keep?",
    why: "Return them, offer them elsewhere, or dispose of them. It saves a conversation later.",
    required: false,
    allowNotSure: true,
  },
  {
    key: "preview",
    question: "Does it look right?",
    why: "This is the form as it will be saved, on a donor's phone and as the printed page. It is saved as a draft, and the person allowed to approve deed wording approves it on its page.",
    required: false,
    allowNotSure: false,
  },
]);

/** The steps for the answers so far: the copyright question only for the two starters it chooses between. */
export function deedFormSteps(a: Pick<DeedFormAnswers, "source">): readonly WizardStep[] {
  return copyrightRoute(a.source) === undefined
    ? DEED_FORM_STEPS.filter((s) => s.key !== "copyright")
    : DEED_FORM_STEPS;
}

/** Blocks the donor's restriction choice is made of, by id. */
export const RESTRICTION_BLOCKS: ReadonlySet<string> = new Set([
  "restriction",
  "closed-until-date",
  "restriction-other",
]);
/** Blocks of the question on items the organization doesn't keep. */
export const DISPOSAL_BLOCKS: ReadonlySet<string> = new Set(["disposal-lead", "disposal"]);

/**
 * The template with the choices the person turned off taken out; a section
 * left with nothing in it goes too. The wording of what stays is untouched.
 */
export function shapeDeedTemplate(
  template: DeedTemplate,
  answers: Pick<DeedFormAnswers, "title" | "restrictions" | "disposal" | "source">,
  notSure: readonly string[] = [],
): DeedTemplate {
  const drop = new Set<string>();
  if (answers.restrictions === "leave out" && !notSure.includes("restrictions")) {
    for (const id of RESTRICTION_BLOCKS) drop.add(id);
  }
  if (answers.disposal === "leave out" && !notSure.includes("disposal")) {
    for (const id of DISPOSAL_BLOCKS) drop.add(id);
  }
  const sections: DeedSection[] = [];
  for (const s of template.sections) {
    const blocks: DeedBlock[] = s.blocks.filter((b) => !drop.has(b.id));
    if (blocks.length === 0 && s.blocks.length > 0) continue;
    sections.push(blocks.length === s.blocks.length ? s : { ...s, blocks });
  }
  return { ...template, title: answers.title.trim(), sections };
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeDeedForm(raw: unknown): DeedFormAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, string> = { ...EMPTY };
  for (const k of Object.keys(EMPTY)) {
    const v = a[k];
    if (v === undefined) continue;
    if (typeof v !== "string") return undefined;
    out[k] = v.slice(0, 500);
  }
  return out as unknown as DeedFormAnswers;
}

/** The body of `POST /api/deed-templates` for a source choice, or undefined when none. */
export function copyBody(source: string): { copyOf: Record<string, string> } | undefined {
  if (source.startsWith("starter:") && source.length > 8) {
    return { copyOf: { starter: source.slice(8) } };
  }
  if (source.startsWith("template:") && source.length > 9) {
    return { copyOf: { templateId: source.slice(9) } };
  }
  return undefined;
}

/** The wording a source starts from: a starter's, or the organization's own template's. */
async function sourceTemplate(source: string): Promise<DeedTemplate | undefined> {
  if (source.startsWith("starter:") && source.length > 8) {
    const reply = await api<{ starter: { template: DeedTemplate } }>(
      `/api/deed-templates/starters/${encodeURIComponent(source.slice(8))}`,
    );
    return reply.starter.template;
  }
  if (source.startsWith("template:") && source.length > 9) {
    const reply = await api<{ template: DeedTemplateView }>(
      `/api/deed-templates/${encodeURIComponent(source.slice(9))}`,
    );
    return reply.template.template;
  }
  return undefined;
}

function Preview(props: { readonly answers: DeedFormAnswers; readonly organization: string }) {
  const { answers: a } = props;
  const source = useQuery({
    queryKey: ["deed-templates", "preview", a.source],
    queryFn: () => sourceTemplate(a.source),
    enabled: copyBody(a.source) !== undefined,
    staleTime: 60_000,
  });
  if (copyBody(a.source) === undefined) return <p>{t("admin.wizard.deed_form.ready")}</p>;
  if (source.isPending) return <p role="status">{t("common.loading")}</p>;
  if (source.isError || source.data === undefined) {
    return (
      <Note tone="amber">
        {t("admin.wizard.deed_form.preview_failed", { problem: problemText(source.error) })}
      </Note>
    );
  }
  return (
    <>
      <DeedPreview template={shapeDeedTemplate(source.data, a)} organization={props.organization} />
      <p>{t("admin.wizard.deed_form.ready")}</p>
    </>
  );
}

const COPYRIGHT_CHOICES = [
  { id: "transfer", label: "The donor gives us the copyright with the gift" },
  { id: "keep", label: "The donor keeps it and gives us a license" },
];

const CHOICES = [
  { id: "keep", label: "Yes, include it" },
  { id: "leave out", label: "No, leave it out" },
];

export function AddDeedForm(props: { readonly siteId: string; readonly draftId?: string | null }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const me = useMe();
  const starters = useQuery({
    queryKey: ["deed-templates", "starters"],
    queryFn: async () =>
      (await api<{ starters: StarterSummary[] }>("/api/deed-templates/starters")).starters,
  });
  const own = useQuery({
    queryKey: ["deed-templates", "list"],
    queryFn: async () =>
      (await api<{ templates: DeedTemplateSummary[] }>("/api/deed-templates")).templates,
  });
  if (starters.isPending || own.isPending || me.isPending) {
    return <p role="status">{t("common.loading")}</p>;
  }
  if (own.error instanceof ApiError && own.error.code === "not_permitted") {
    return (
      <>
        <h1>{t("admin.wizard.deed_form.title")}</h1>
        <Note tone="blue">{t("admin.wizard.deed_form.no_rights")}</Note>
      </>
    );
  }
  const options = [
    ...(starters.data ?? []).map((s) => ({ id: `starter:${s.key}`, label: s.title })),
    ...(own.data ?? [])
      .filter((x) => x.status !== "retired")
      .map((x) => ({ id: `template:${x.id}`, label: `Your copy: ${x.title}` })),
  ];
  const purposeOf = (source: string) =>
    starters.data?.find((s) => `starter:${s.key}` === source)?.purpose;
  const organization = me.data?.organizationName ?? "";
  return (
    <Wizard<DeedFormAnswers>
      siteId={siteId}
      wizard={ADD_DEED_FORM}
      title={t("admin.wizard.deed_form.title")}
      lead={t("admin.wizard.deed_form.lead")}
      steps={DEED_FORM_STEPS}
      stepsFor={deedFormSteps}
      initial={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeDeedForm}
      encode={(a) => ({ ...a })}
      label={(a) => a.title.trim() || a.sourceLabel || "A new deed form"}
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "start":
            return (
              <Choice
                label={t("admin.wizard.deed_form.start_from")}
                value={a.source}
                options={options}
                help={purposeOf(a.source)}
                onChange={(v) => {
                  const label = options.find((o) => o.id === v)?.label ?? "";
                  set({ ...a, source: v, sourceLabel: label, title: a.title || label });
                }}
              />
            );
          case "copyright":
            return (
              <Choice
                label={t("admin.wizard.deed_form.copyright")}
                value={copyrightRoute(a.source) ?? ""}
                options={COPYRIGHT_CHOICES}
                onChange={(v) => {
                  const source = v === "keep" ? COPYRIGHT_ROUTES.keep : COPYRIGHT_ROUTES.transfer;
                  const label = options.find((o) => o.id === source)?.label ?? "";
                  // A name that was only the old starter's follows the new one.
                  const title = a.title === "" || a.title === a.sourceLabel ? label : a.title;
                  set({ ...a, source, sourceLabel: label, title });
                }}
              />
            );
          case "name":
            return (
              <TextInput
                label={t("admin.wizard.deed_form.name")}
                value={a.title}
                onChange={(v) => {
                  set({ ...a, title: v });
                }}
                maxLength={200}
                isRequired
              />
            );
          case "organization":
            return (
              <p>
                {organization === ""
                  ? t("admin.wizard.deed_form.no_organization")
                  : t("admin.wizard.deed_form.organization_is", { name: organization })}
              </p>
            );
          case "restrictions":
            return (
              <Choice
                label={t("admin.wizard.deed_form.restrictions")}
                value={a.restrictions}
                options={CHOICES}
                onChange={(v) => {
                  set({ ...a, restrictions: v });
                }}
              />
            );
          case "disposal":
            return (
              <Choice
                label={t("admin.wizard.deed_form.disposal")}
                value={a.disposal}
                options={CHOICES}
                onChange={(v) => {
                  set({ ...a, disposal: v });
                }}
              />
            );
          default:
            return <Preview answers={a} organization={organization} />;
        }
      }}
      answerText={(step, a) => {
        switch (step.key) {
          case "start":
            return copyBody(a.source) === undefined ? "" : a.sourceLabel || a.source;
          case "copyright":
            return COPYRIGHT_CHOICES.find((c) => c.id === copyrightRoute(a.source))?.label ?? "";
          case "name":
            return a.title.trim();
          case "organization":
            return organization;
          case "restrictions":
            return a.restrictions === "leave out" ? "Left out" : "Included";
          case "disposal":
            return a.disposal === "leave out" ? "Left out" : "Included";
          default:
            return "Saved as a draft; approved by the person who approves deed wording";
        }
      }}
      fullForm={() => {
        void navigate("/deed-templates");
      }}
      save={async (a, notSure) => {
        const body = copyBody(a.source);
        if (body === undefined) throw new Error("Choose which form to start from.");
        const made = await api<{ template: DeedTemplateView }>("/api/deed-templates", { body });
        const shaped = shapeDeedTemplate(made.template.template, a, notSure);
        const href = `/deed-templates/${made.template.id}`;
        try {
          await api<{ template: DeedTemplateView }>(
            `/api/deed-templates/${encodeURIComponent(made.template.id)}`,
            { method: "PUT", body: { template: shaped }, ifMatch: made.template.version },
          );
        } catch (error) {
          // The copy exists; saying so (and why the changes didn't save) beats saving it twice.
          return {
            title: made.template.title,
            href,
            madeWhat: `a draft copy. Your changes weren't saved (${problemText(error)}): make them on its page`,
          };
        }
        return { title: shaped.title, href };
      }}
      madeWhat="a draft deed of gift form, waiting for approval"
      saveLabel="Save the form for approval"
    />
  );
}
