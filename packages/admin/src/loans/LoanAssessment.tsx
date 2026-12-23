/**
 * A loan out's venue and the assessment of its request (S-634, Spectrum's
 * loans out), on the loan's own page for people who may change it: where it
 * will be shown, as a place record, and what was found out about the
 * borrower, the venue and its facilities before saying yes. Under them, what
 * its items are already booked for on the loan's days. Each change is the
 * loan saved again from the version read, so the server's checks apply.
 */
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { dayText } from "../accessions/model";
import { ApiError, serverWords } from "../api";
import { BookedNoteLazy } from "../bookings/lazy";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { DayInput, todayText } from "../wizard/AddLoan";
import { t } from "../i18n";
import { loanForSave, type LoanDetail } from "./model";
import { LOANS_KEY, loanHistoryKey, loanKey, saveLoan, useRecordTitles } from "./queries";

const TEXTS = ["borrower", "venue", "facilities"] as const;

export interface AssessmentForm {
  readonly venueId: string;
  readonly venueTitle: string;
  readonly assessedBy: string;
  readonly assessedOn: string;
  readonly borrower: string;
  readonly venue: string;
  readonly facilities: string;
}

/**
 * The fields the form changes on the loan. Nothing found means no assessment
 * at all: who and when alone say nothing.
 */
export function assessmentFields(form: AssessmentForm): Record<string, unknown> {
  const found = Object.fromEntries(
    TEXTS.map((key) => [key, form[key].trim()] as const).filter(([, v]) => v !== ""),
  );
  return {
    venueId: form.venueId === "" ? undefined : form.venueId,
    assessment:
      Object.keys(found).length === 0
        ? undefined
        : { assessedBy: form.assessedBy.trim(), assessedOn: form.assessedOn, ...found },
  };
}

export function LoanAssessment(props: { readonly detail: LoanDetail }) {
  const { loan, version, state } = props.detail;
  const queries = useQueryClient();
  const made = loan.assessment;
  const titles = useRecordTitles([
    ...loan.items.map((i) => i.recordId),
    ...(loan.venueId === undefined ? [] : [loan.venueId]),
  ]);
  const [form, setForm] = useState<AssessmentForm | null>(null);
  const set = (patch: Partial<AssessmentForm>) => {
    setForm((now) => (now === null ? now : { ...now, ...patch }));
  };
  const save = useMutation({
    mutationFn: (fields: Record<string, unknown>) =>
      saveLoan(loan.id, { ...loanForSave(loan, loan.items), ...fields }, version),
    onSuccess: async () => {
      setForm(null);
      await Promise.all(
        [loanKey(loan.id), loanHistoryKey(loan.id), LOANS_KEY].map((queryKey) =>
          queries.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
  if (loan.direction !== "out") return null;
  const unseen = t("admin.loans.assess.unseen");
  const open = loan.status === "requested" || loan.status === "agreed";
  const found = form !== null && TEXTS.some((key) => form[key].trim() !== "");
  const ready =
    form !== null && (!found || (form.assessedBy.trim() !== "" && form.assessedOn !== ""));
  return (
    <section className={styles.panel} aria-labelledby="loan-assessment">
      <h2 id="loan-assessment" className={styles.sectionTitle}>
        {t("admin.loans.assess.title")}
      </h2>
      {open && loan.endOn >= todayText() ? (
        <BookedNoteLazy
          recordIds={state.items.filter((i) => i.settledBy === null).map((i) => i.recordId)}
          from={loan.beginOn}
          to={loan.endOn}
          except={{ kind: "loan", id: loan.id }}
          nameOf={(id) => titles.get(id) ?? unseen}
        />
      ) : null}
      {save.error === null ? null : (
        <Note tone="amber" alert>
          {save.error instanceof ApiError && save.error.status === 412
            ? t("admin.loans.steps.stale")
            : serverWords(save.error)}
        </Note>
      )}
      {form === null ? (
        <>
          {loan.venueId === undefined && made === undefined ? (
            <p className={styles.meta}>{t("admin.loans.assess.none")}</p>
          ) : (
            <dl>
              {(
                [
                  [
                    t("admin.loans.assess.venue_place"),
                    loan.venueId === undefined ? undefined : (titles.get(loan.venueId) ?? unseen),
                  ],
                  [t("admin.loans.assess.borrower"), made?.borrower],
                  [t("admin.loans.assess.venue"), made?.venue],
                  [t("admin.loans.assess.facilities"), made?.facilities],
                  [
                    t("admin.loans.assess.by"),
                    made === undefined
                      ? undefined
                      : `${made.assessedBy}, ${dayText(made.assessedOn)}`,
                  ],
                ] as const
              ).map(([label, value]) =>
                value === undefined ? null : (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ),
              )}
            </dl>
          )}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                setForm({
                  venueId: loan.venueId ?? "",
                  venueTitle:
                    loan.venueId === undefined ? "" : (titles.get(loan.venueId) ?? unseen),
                  assessedBy: made?.assessedBy ?? "",
                  assessedOn: made?.assessedOn ?? todayText(),
                  borrower: made?.borrower ?? "",
                  venue: made?.venue ?? "",
                  facilities: made?.facilities ?? "",
                });
              }}
            >
              {made === undefined ? t("admin.loans.assess.start") : t("admin.loans.assess.change")}
            </Button>
          </div>
        </>
      ) : (
        <>
          {form.venueId === "" ? null : (
            <p>
              {t("admin.loans.assess.venue_place")}: <strong>{form.venueTitle}</strong>{" "}
              <Button
                variant="link"
                onPress={() => {
                  set({ venueId: "", venueTitle: "" });
                }}
              >
                {t("admin.loans.assess.take_off")}
              </Button>
            </p>
          )}
          <CatalogPicker
            label={t("admin.loans.assess.find_place")}
            want="record"
            kinds={["place"]}
            verb="Choose"
            onChoose={(hit) => {
              set({ venueId: hit.recordId, venueTitle: hit.title });
            }}
          />
          {TEXTS.map((key) => (
            <TextInput
              key={key}
              label={t(`admin.loans.assess.${key}`)}
              help={t(`admin.loans.assess.${key}_help`)}
              value={form[key]}
              multiline
              maxLength={2000}
              onChange={(v) => {
                set({ [key]: v });
              }}
            />
          ))}
          <TextInput
            label={t("admin.loans.assess.by")}
            value={form.assessedBy}
            maxLength={200}
            onChange={(assessedBy) => {
              set({ assessedBy });
            }}
          />
          <DayInput
            label={t("admin.loans.assess.on")}
            value={form.assessedOn}
            onChange={(assessedOn) => {
              set({ assessedOn });
            }}
          />
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={save.isPending || !ready}
              onPress={() => {
                save.mutate(assessmentFields(form));
              }}
            >
              {t("admin.loans.assess.save")}
            </Button>
            <Button
              variant="link"
              onPress={() => {
                setForm(null);
              }}
            >
              {t("admin.loans.loan_screen.cancel")}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
