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
 * checks and the person's rights apply. The order follows Spectrum 5.1's
 * object entry and acquisition procedures (a reference only).
 *
 * S-475 added what T-182 left: photos of a gift taken on the phone (or
 * chosen) and attached to the new accession through its files route (they
 * wait in the browser until the save: an unfinished wizard keeps only their
 * names); the intake's printable receipt from the done screen; and, for a
 * gift whose deed is still to be signed, a way straight into "Get a deed of
 * gift signed" (T-183) with the new accession already chosen.
 */
import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { api, uploadFile } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { accessionFilesPath, useIdentifierTypes } from "../accessions/queries";
import type { AccessionView } from "../accessions/model";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { DayInput } from "./AddLoan";
import { ReceiptLink } from "./ObjectMovement";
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
  /**
   * The names of the photos chosen, one a line, so a wizard picked up later
   * can say which to choose again: the photos themselves aren't kept.
   */
  readonly photoNames: string;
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
  photoNames: "",
});

export const KIND_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "gift",
    get label() {
      return t("admin.wizard.add_donation.a_gift_to_the_collection");
    },
  },
  {
    id: "study",
    get label() {
      return t("admin.wizard.add_donation.a_loan_for_study_it_goes");
    },
  },
  {
    id: "undecided",
    get label() {
      return t("admin.wizard.add_donation.not_decided_yet");
    },
  },
];

export const DONATION_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "donor",
    get question() {
      return t("admin.wizard.add_donation.who_brought_it");
    },
    get why() {
      return t("admin.wizard.add_donation.the_donor_is_a_person_or");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "things",
    get question() {
      return t("admin.wizard.add_donation.what_did_they_bring");
    },
    get why() {
      return t("admin.wizard.add_donation.a_line_for_each_thing_or");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "kind",
    get question() {
      return t("admin.wizard.add_donation.is_it_a_gift_a_loan");
    },
    get why() {
      return t("admin.wizard.add_donation.a_gift_becomes_an_accession_a");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.add_donation.spectrum_5_1_object_entry_and");
    },
  },
  {
    key: "photos",
    get question() {
      return t("admin.wizard.add_donation.any_photos_of_it");
    },
    get why() {
      return t("admin.wizard.add_donation.take_them_on_this_phone_or");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "when",
    get question() {
      return t("admin.wizard.add_donation.when_did_it_arrive");
    },
    get why() {
      return t("admin.wizard.add_donation.the_day_it_came_is_the");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "restrictions",
    get question() {
      return t("admin.wizard.add_donation.did_the_donor_ask_for_any");
    },
    get why() {
      return t("admin.wizard.add_donation.closed_for_a_time_no_photography");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "number",
    get question() {
      return t("admin.wizard.add_donation.what_is_its_number");
    },
    get why() {
      return t("admin.wizard.add_donation.your_own_number_like_2026_014");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "deed",
    get question() {
      return t("admin.wizard.add_donation.does_a_deed_of_gift_still");
    },
    get why() {
      return t("admin.wizard.add_donation.a_gift_without_a_signed_deed");
    },
    required: false,
    allowNotSure: true,
  },
]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The steps for the answers so far: photos are asked only of a gift (an intake has no files). */
export function donationSteps(a: Pick<DonationAnswers, "kind">): readonly WizardStep[] {
  return a.kind === "gift" ? DONATION_STEPS : DONATION_STEPS.filter((s) => s.key !== "photos");
}

/** Where "Get a deed of gift signed" opens with this accession already chosen. */
export function deedWizardPath(siteId: string, accessionId: string, number: string): string {
  const query = new URLSearchParams({ accession: accessionId, number });
  return `/sites/${siteId}/wizards/deed-of-gift?${query.toString()}`;
}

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
    study
      ? t("admin.wizard.add_donation.a_loan_for_study")
      : t("admin.wizard.add_donation.offered_not_yet_decided"),
    !notSure.includes("restrictions") && a.restrictions.trim() !== ""
      ? t("admin.wizard.add_donation.asked_by_the_donor_restrictions", {
          restrictions: a.restrictions.trim(),
        })
      : "",
    !study && DAY.test(a.byOn)
      ? t("admin.wizard.add_donation.decide_by_by_on", { byOn: a.byOn })
      : "",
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
        return t("admin.wizard.add_donation.received_on_what_by_by_on", {
          receivedOn: a.receivedOn,
          what:
            a.kind === "study"
              ? t("admin.wizard.add_donation.goes_back")
              : t("admin.wizard.add_donation.decide"),
          byOn: a.byOn,
        });
      }
      return a.receivedOn;
    case "restrictions":
      return a.restrictions.trim();
    case "number":
      return a.number.trim();
    case "deed":
      return a.kind !== "gift"
        ? ""
        : a.deed === "no"
          ? t("admin.wizard.add_donation.none_needed")
          : t("admin.wizard.add_donation.to_be_signed");
    case "photos": {
      const n = a.photoNames.split("\n").filter((x) => x !== "").length;
      return n === 0 ? "" : t("admin.wizard.add_donation.n_photos", { n });
    }
    default:
      return "";
  }
}

/** The photo step: take photos with the phone's camera, or choose them. */
function PhotosStep(props: {
  readonly answers: DonationAnswers;
  readonly set: (a: DonationAnswers) => void;
  readonly photos: readonly File[];
  readonly setPhotos: (photos: readonly File[]) => void;
}) {
  const { answers: a, photos } = props;
  const keep = (next: readonly File[]) => {
    props.setPhotos(next);
    props.set({ ...a, photoNames: next.map((f) => f.name.replaceAll("\n", " ")).join("\n") });
  };
  const choose = (list: FileList | null) => {
    if (list === null) return;
    keep([...photos, ...[...list].filter((f) => f.size > 0)].slice(0, 50));
  };
  const earlier = a.photoNames.split("\n").filter((x) => x !== "");
  return (
    <div className={styles.parts}>
      {photos.length === 0 && earlier.length > 0 ? (
        <Note tone="amber">
          {t("admin.wizard.donation.photos_lost", {
            count: earlier.length,
            names: earlier.slice(0, 5).join(", "),
          })}
        </Note>
      ) : null}
      <div className={styles.actions}>
        <FileTrigger acceptedFileTypes={["image/*"]} defaultCamera="environment" onSelect={choose}>
          <Button variant="secondary">{t("admin.wizard.donation.take_photo")}</Button>
        </FileTrigger>
        <FileTrigger acceptedFileTypes={["image/*"]} allowsMultiple onSelect={choose}>
          <Button variant="secondary">{t("admin.wizard.donation.choose_photos")}</Button>
        </FileTrigger>
      </div>
      {photos.length === 0 ? null : (
        <ul aria-label={t("admin.wizard.donation.photos")}>
          {photos.map((f, i) => (
            <li key={`${String(i)}-${f.name}`}>
              {f.name}{" "}
              <Button
                variant="link"
                aria-label={t("wizard.add_item.remove_file", { name: f.name })}
                onPress={() => {
                  keep(photos.filter((_, j) => j !== i));
                }}
              >
                {t("wizard.term.remove_button")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** What the done screen offers after a gift: the deed wizard, and any photos that didn't go. */
function GiftAfter(props: {
  readonly deedHref: string | undefined;
  readonly failed: readonly string[];
}) {
  return (
    <>
      {props.failed.length === 0 ? null : (
        <Note tone="amber">
          {t("admin.wizard.donation.photos_failed", {
            count: props.failed.length,
            names: props.failed.slice(0, 5).join(", "),
          })}
        </Note>
      )}
      {props.deedHref === undefined ? null : (
        <p>
          <TextLink href={props.deedHref}>{t("admin.wizard.donation.deed_now")}</TextLink>
        </p>
      )}
    </>
  );
}

export function AddDonation(props: { readonly siteId: string; readonly draftId?: string | null }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const me = useMe();
  // Photos can't be kept with an unfinished wizard: they wait here until the save.
  const [photos, setPhotos] = useState<readonly File[]>([]);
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
      stepsFor={donationSteps}
      initial={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeDonation}
      encode={(a) => ({ ...a, things: a.things.map((x) => ({ ...x })) })}
      label={(a) =>
        a.donorLabel || a.number.trim() || t("admin.wizard.add_donation.a_new_donation")
      }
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
                  verb={t("admin.wizard.add_donation.choose")}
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
          case "photos":
            return <PhotosStep answers={a} set={set} photos={photos} setPhotos={setPhotos} />;
          case "restrictions":
            return (
              <TextInput
                label={t("admin.wizard.donation.restrictions")}
                value={a.restrictions}
                multiline
                // An intake keeps it in its notes, with a few words of its own.
                maxLength={a.kind === "gift" ? 4000 : 1800}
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
                  { id: "yes", label: t("admin.wizard.add_donation.yes_a_deed_is_to_be") },
                  { id: "no", label: t("admin.wizard.add_donation.no_deed_is_needed") },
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
              title: t("admin.wizard.add_donation.accession_number", {
                number: v.accession.number.value,
              }),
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
            title: t("admin.wizard.add_donation.intake_number", { number: v.intake.number }),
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
          // The accession is saved; a photo that fails now is said so, never
          // retried by saving the accession again (it would be a second one).
          const failed: string[] = [];
          if (!notSure.includes("photos")) {
            for (const photo of photos) {
              try {
                await uploadFile(accessionFilesPath(saved.accession.id), photo, {});
              } catch {
                failed.push(photo.name);
              }
            }
          }
          // They were this donation's: "Start another" begins with none (S-1800).
          setPhotos([]);
          return {
            title: t("admin.wizard.add_donation.accession_number_2", {
              number: saved.accession.number.value,
            }),
            href: `/accessions/${saved.accession.id}`,
            madeWhat: unsigned
              ? t("admin.wizard.add_donation.an_accession_its_deed_of_gift")
              : t("admin.wizard.add_donation.an_accession"),
            after: (
              <GiftAfter
                failed={failed}
                deedHref={
                  unsigned
                    ? deedWizardPath(siteId, saved.accession.id, saved.accession.number.value)
                    : undefined
                }
              />
            ),
          };
        }
        const saved = await api<{ intake: { id: string; number: string } }>("/api/intakes", {
          method: "POST",
          body: { intake: intakeBody(a, notSure, siteId) },
        });
        setPhotos([]);
        return {
          title: t("admin.wizard.add_donation.intake_number_2", { number: saved.intake.number }),
          href: `/intakes/${saved.intake.id}`,
          madeWhat: t("admin.wizard.add_donation.an_intake_with_a_receipt_to"),
          after: <ReceiptLink href={`/intakes/${saved.intake.id}/receipt`} />,
        };
      }}
      madeWhat={t("admin.wizard.add_donation.an_accession")}
      saveLabel={t("admin.wizard.add_donation.log_the_donation")}
    />
  );
}
