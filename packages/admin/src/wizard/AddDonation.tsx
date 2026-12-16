/**
 * "Log a donation" (T-182): from "someone brought us something" to a
 * recorded accession. Who gave it (a person or organization in the catalog;
 * a new one is added with "Add a person", which checks for duplicates), what
 * it is (a few lines), whether it is a gift, a loan for study or still
 * undecided, when, what the donor asked for, the number, and whether a deed
 * of gift is still to be signed.
 *
 * A gift is saved as an accession (`POST /api/accessions`, deed status
 * "missing" or "not needed"). A loan for study or an undecided offer starts
 * an intake (`POST /api/intakes`, T-168) with the day it came, the date it
 * goes back or is decided by, and a note, and the receipt is on the
 * intake's own page. Both go through the ordinary routes, so the server's
 * checks and the person's rights apply. Handing the accession on to the deed
 * (T-183) waits for the online deed form (T-067): until then the accession's
 * own page has the deed. The order follows Spectrum 5.1's object entry and
 * acquisition procedures (a reference only).
 */
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { api } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { useIdentifierTypes } from "../accessions/queries";
import type { AccessionView } from "../accessions/model";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { DayInput } from "./AddLoan";
import { Wizard, type PossibleDuplicate } from "./Wizard";
import type { WizardStep } from "./model";

export const ADD_DONATION = "add-donation";

export interface DonationThing {
  readonly description: string;
  readonly count: string;
}

export interface DonationAnswers {
  readonly donorId: string;
  readonly donorLabel: string;
  readonly things: readonly DonationThing[];
  /** gift, study (a loan for study) or undecided. */
  readonly kind: string;
  readonly receivedOn: string;
  /** For a loan for study: when it goes back; undecided: decide by. */
  readonly byOn: string;
  readonly restrictions: string;
  readonly number: string;
  /** "yes" when a deed of gift is still to be signed. */
  readonly deed: string;
}

const EMPTY: DonationAnswers = Object.freeze({
  donorId: "",
  donorLabel: "",
  things: [{ description: "", count: "1" }],
  kind: "",
  receivedOn: "",
  byOn: "",
  restrictions: "",
  number: "",
  deed: "yes",
});

export const KIND_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  { id: "gift", label: "A gift to the collection" },
  { id: "study", label: "A loan for study (it goes back)" },
  { id: "undecided", label: "Not decided yet" },
];

export const DONATION_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "donor",
    question: "Who brought it?",
    why: "The donor is a person or organization already in the catalog; add them with Add a person first if they aren't.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "things",
    question: "What did they bring?",
    why: "A line for each thing or group, such as 2 tin lanterns or a box of letters. Photos can be added on the record afterwards.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "kind",
    question: "Is it a gift, a loan for study, or not decided?",
    why: "A gift becomes an accession. A loan for study and an offer you haven't decided on start an intake with a receipt, so the owner has paper either way.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 object entry and acquisition",
  },
  {
    key: "when",
    question: "When did it arrive?",
    why: "The day it came is the start of its history. For something to go back or still undecided, the day it must go back or be decided by is what the reminders use.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "restrictions",
    question: "Did the donor ask for any restrictions?",
    why: "Closed for a time, no photography, family only: written down now it can be kept to later.",
    required: false,
    allowNotSure: true,
  },
  {
    key: "number",
    question: "What is its number?",
    why: "Your own number, like 2026.014 for an accession or 2026-E-3 for an intake; no two share one.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "deed",
    question: "Does a deed of gift still need signing?",
    why: "A gift without a signed deed holds its records back from the public until one is signed or you say none is needed.",
    required: false,
    allowNotSure: true,
  },
]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeDonation(raw: unknown): DonationAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY };
  for (const k of Object.keys(EMPTY) as (keyof DonationAnswers)[]) {
    if (k === "things" || a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 5000);
  }
  if (a.things !== undefined) {
    if (!Array.isArray(a.things)) return undefined;
    const things: DonationThing[] = [];
    for (const x of a.things as unknown[]) {
      if (typeof x !== "object" || x === null) return undefined;
      const { description, count } = x as Record<string, unknown>;
      if (typeof description !== "string" || (count !== undefined && typeof count !== "string")) {
        return undefined;
      }
      things.push({ description: description.slice(0, 200), count: (count ?? "1").slice(0, 6) });
    }
    out.things = things.slice(0, 200);
  }
  return out as unknown as DonationAnswers;
}

/** The things that were described, with a count of at least 1. */
export function namedThings(a: DonationAnswers): readonly { description: string; count: number }[] {
  return a.things
    .filter((x) => x.description.trim() !== "")
    .map((x) => {
      const n = Number.parseInt(x.count, 10);
      return { description: x.description.trim(), count: Number.isInteger(n) && n > 0 ? n : 1 };
    });
}

/** What the accession's "materials" says: one line a thing. */
export function materialsText(a: DonationAnswers): string {
  return namedThings(a)
    .map((x) => (x.count > 1 ? `${String(x.count)} × ${x.description}` : x.description))
    .join("\n");
}

/** The accession of a gift, as `POST /api/accessions` takes it. */
export function accessionBody(
  a: DonationAnswers,
  notSure: readonly string[],
  numberType: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    number: { type: numberType, value: a.number.trim() },
    sourceAgent: { recordId: a.donorId, label: a.donorLabel },
    receivedOn: a.receivedOn,
    method: "gift",
    materials: materialsText(a),
    // Not sure whether a deed is needed: the safe answer is that one is.
    deedStatus: a.deed === "no" && !notSure.includes("deed") ? "not_needed" : "missing",
    records: [],
  };
  if (!notSure.includes("restrictions") && a.restrictions.trim() !== "") {
    out.restrictions = a.restrictions.trim();
  }
  return out;
}

/** The intake of a loan for study or an undecided offer, as `POST /api/intakes` takes it. */
export function intakeBody(
  a: DonationAnswers,
  notSure: readonly string[],
  siteId: string,
): Record<string, unknown> {
  const study = a.kind === "study";
  const notes = [
    study ? "A loan for study." : "Offered; not yet decided.",
    !notSure.includes("restrictions") && a.restrictions.trim() !== ""
      ? `Asked by the donor: ${a.restrictions.trim()}`
      : "",
    !study && DAY.test(a.byOn) ? `Decide by ${a.byOn}.` : "",
  ]
    .filter((s) => s !== "")
    .join(" ");
  const out: Record<string, unknown> = {
    siteId,
    number: a.number.trim(),
    status: "open",
    enteredOn: a.receivedOn,
    reason: study ? "deposit" : "offered_as_gift",
    method: "in_person",
    owner: { recordId: a.donorId, name: a.donorLabel },
    objects: namedThings(a).map((x) => ({ description: x.description, count: x.count })),
    notes,
  };
  if (DAY.test(a.byOn)) out.returnBy = a.byOn;
  return out;
}

/** What a step's answer reads as in the review, "" when unanswered. */
export function donationAnswerText(step: WizardStep, a: DonationAnswers): string {
  switch (step.key) {
    case "donor":
      return a.donorId === "" ? "" : a.donorLabel || a.donorId;
    case "things":
      return materialsText(a).replaceAll("\n", "; ");
    case "kind":
      return KIND_CHOICES.find((k) => k.id === a.kind)?.label ?? "";
    case "when":
      if (!DAY.test(a.receivedOn)) return "";
      if (a.kind !== "gift" && DAY.test(a.byOn)) {
        return `${a.receivedOn}; ${a.kind === "study" ? "goes back" : "decide"} by ${a.byOn}`;
      }
      return a.receivedOn;
    case "restrictions":
      return a.restrictions.trim();
    case "number":
      return a.number.trim();
    case "deed":
      return a.kind !== "gift" ? "" : a.deed === "no" ? "None needed" : "To be signed";
    default:
      return "";
  }
}

export function AddDonation(props: { readonly siteId: string; readonly draftId?: string | null }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const me = useMe();
  const types = useIdentifierTypes();
  if (me.isPending || types.isPending) return <p role="status">{t("common.loading")}</p>;
  const staffTypes = (types.data ?? []).filter((x) => x.public !== true);
  const numberType = staffTypes.some((x) => x.key === "accession_number")
    ? "accession_number"
    : (staffTypes[0]?.key ?? "accession_number");
  if (me.data?.organizationId === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.donation.title")}</h1>
        <Note tone="blue">{t("admin.wizard.donation.no_rights")}</Note>
      </>
    );
  }
  return (
    <Wizard<DonationAnswers>
      siteId={siteId}
      wizard={ADD_DONATION}
      title={t("admin.wizard.donation.title")}
      lead={t("admin.wizard.donation.lead")}
      steps={DONATION_STEPS}
      initial={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeDonation}
      encode={(a) => ({ ...a, things: a.things.map((x) => ({ ...x })) })}
      label={(a) => a.donorLabel || a.number.trim() || "A new donation"}
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "donor":
            return (
              <>
                {a.donorId === "" ? null : (
                  <p>
                    {t("admin.wizard.donation.chosen")} <strong>{a.donorLabel || a.donorId}</strong>
                  </p>
                )}
                <CatalogPicker
                  label={t("admin.wizard.donation.find_donor")}
                  want="agent"
                  verb="Choose"
                  onChoose={(hit) => {
                    set({ ...a, donorId: hit.recordId, donorLabel: hit.title });
                  }}
                />
                <p>
                  <TextLink href={`/sites/${siteId}/wizards/add-person`}>
                    {t("admin.wizard.donation.new_donor")}
                  </TextLink>
                </p>
              </>
            );
          case "things":
            return (
              <>
                {a.things.map((x, i) => (
                  <div key={i}>
                    <TextInput
                      label={t("admin.wizard.donation.thing", { n: String(i + 1) })}
                      value={x.description}
                      maxLength={200}
                      onChange={(v) => {
                        set({
                          ...a,
                          things: a.things.map((y, j) => (j === i ? { ...y, description: v } : y)),
                        });
                      }}
                    />
                    <TextInput
                      label={t("admin.wizard.donation.how_many", { n: String(i + 1) })}
                      value={x.count}
                      maxLength={6}
                      onChange={(v) => {
                        set({
                          ...a,
                          things: a.things.map((y, j) => (j === i ? { ...y, count: v } : y)),
                        });
                      }}
                    />
                    {a.things.length > 1 ? (
                      <Button
                        variant="link"
                        onPress={() => {
                          set({ ...a, things: a.things.filter((_, j) => j !== i) });
                        }}
                      >
                        {t("admin.wizard.donation.remove_line", { n: String(i + 1) })}
                      </Button>
                    ) : null}
                  </div>
                ))}
                <Button
                  variant="secondary"
                  onPress={() => {
                    set({ ...a, things: [...a.things, { description: "", count: "1" }] });
                  }}
                >
                  {t("admin.wizard.donation.add_line")}
                </Button>
              </>
            );
          case "kind":
            return (
              <Choice
                label={t("admin.wizard.donation.kind")}
                value={a.kind}
                options={KIND_CHOICES}
                onChange={(v) => {
                  set({ ...a, kind: v });
                }}
              />
            );
          case "when":
            return (
              <>
                <DayInput
                  label={t("admin.wizard.donation.arrived")}
                  value={a.receivedOn}
                  onChange={(v) => {
                    set({ ...a, receivedOn: v });
                  }}
                />
                {a.kind === "gift" ? null : (
                  <DayInput
                    label={
                      a.kind === "study"
                        ? t("admin.wizard.donation.goes_back")
                        : t("admin.wizard.donation.decide_by")
                    }
                    value={a.byOn}
                    onChange={(v) => {
                      set({ ...a, byOn: v });
                    }}
                  />
                )}
              </>
            );
          case "restrictions":
            return (
              <TextInput
                label={t("admin.wizard.donation.restrictions")}
                value={a.restrictions}
                multiline
                onChange={(v) => {
                  set({ ...a, restrictions: v });
                }}
              />
            );
          case "number":
            return (
              <TextInput
                label={t("admin.wizard.donation.number")}
                value={a.number}
                maxLength={100}
                isRequired
                onChange={(v) => {
                  set({ ...a, number: v });
                }}
              />
            );
          default:
            return a.kind === "gift" ? (
              <Choice
                label={t("admin.wizard.donation.deed")}
                value={a.deed}
                options={[
                  { id: "yes", label: "Yes, a deed is to be signed" },
                  { id: "no", label: "No deed is needed" },
                ]}
                onChange={(v) => {
                  set({ ...a, deed: v });
                }}
              />
            ) : (
              <p>{t("admin.wizard.donation.no_deed_yet")}</p>
            );
        }
      }}
      answerText={(step, a) => {
        if (step.key === "when" && a.kind === "study" && !DAY.test(a.byOn)) return "";
        return donationAnswerText(step, a);
      }}
      checkDuplicates={async (a) => {
        const number = a.number.trim().toLowerCase();
        if (number === "") return [];
        if (a.kind === "gift") {
          const reply = await api<{ accessions: readonly AccessionView[] }>("/api/accessions");
          return reply.accessions
            .filter((v) => v.accession.number.value.trim().toLowerCase() === number)
            .map((v): PossibleDuplicate => ({
              id: v.accession.id,
              title: `Accession ${v.accession.number.value}`,
              href: `/accessions/${v.accession.id}`,
            }));
        }
        const reply = await api<{ intakes: readonly { intake: { id: string; number: string } }[] }>(
          "/api/intakes",
        );
        return reply.intakes
          .filter((v) => v.intake.number.trim().toLowerCase() === number)
          .map((v): PossibleDuplicate => ({
            id: v.intake.id,
            title: `Intake ${v.intake.number}`,
            href: `/intakes/${v.intake.id}`,
          }));
      }}
      fullForm={() => {
        void navigate("/accessions/new");
      }}
      save={async (a, notSure) => {
        if (a.kind === "gift") {
          const saved = await api<AccessionView>("/api/accessions", {
            method: "POST",
            body: { accession: accessionBody(a, notSure, numberType) },
          });
          const unsigned = saved.accession.deedStatus === "missing";
          return {
            title: `accession ${saved.accession.number.value}`,
            href: `/accessions/${saved.accession.id}`,
            madeWhat: unsigned
              ? "an accession. Its deed of gift is still to be signed: open it to send or record the deed"
              : "an accession",
          };
        }
        const saved = await api<{ intake: { id: string; number: string } }>("/api/intakes", {
          method: "POST",
          body: { intake: intakeBody(a, notSure, siteId) },
        });
        return {
          title: `intake ${saved.intake.number}`,
          href: `/intakes/${saved.intake.id}`,
          madeWhat: "an intake with a receipt to give the owner",
        };
      }}
      madeWhat="an accession"
      saveLabel="Log the donation"
    />
  );
}
