/**
 * "Renew this loan" (T-076b2b; loans out, T-076b3), under a loan's next
 * steps: a new agreed loan with the same lender or borrower that continues
 * this one for the items still here, or still away. The server makes it from the loan as stored (`POST
 * /api/loans/:id/renewals`), so only what changes is asked; what the
 * agreement says is shown filled in, to change or empty.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { ApiError, serverWords } from "../api";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { DayInput, todayText } from "../wizard/AddLoan";
import { t } from "../i18n";
import { FormTitle } from "./focus";
import type { LoanBody, LoanDetail, OnSaid } from "./model";
import { renewLoan, useRecordTitles, useRefreshLoans } from "./queries";

export interface RenewalForm {
  readonly number: string;
  readonly beginOn: string;
  readonly endOn: string;
  readonly agreedOn: string;
  readonly authorisedBy: string;
  readonly amount: string;
  readonly currency: string;
  readonly insurance: string;
  readonly terms: string;
  readonly recordIds: readonly string[];
}

/** The day after `day`. */
export function dayAfterText(day: string): string {
  const next = new Date(`${day}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

/** What the form starts with: the new period follows the old one. */
export function renewalStart(loan: LoanBody, open: readonly string[], today: string): RenewalForm {
  return {
    number: "",
    beginOn: dayAfterText(loan.endOn),
    endOn: "",
    agreedOn: today,
    authorisedBy: "",
    amount: loan.valuation?.amount ?? "",
    currency: loan.valuation?.currency ?? "USD",
    insurance: loan.insurance ?? "",
    terms: loan.terms ?? "",
    recordIds: open,
  };
}

/** The renewal as the server takes it: an emptied text is dropped (null), not carried over. */
export function renewalBody(form: RenewalForm): Record<string, unknown> {
  const text = (value: string) => (value.trim() === "" ? null : value.trim());
  return {
    number: form.number.trim(),
    beginOn: form.beginOn,
    endOn: form.endOn,
    agreedOn: form.agreedOn,
    ...(form.authorisedBy.trim() === "" ? {} : { authorisedBy: form.authorisedBy.trim() }),
    valuation:
      form.amount.trim() === ""
        ? null
        : { amount: form.amount.trim(), currency: form.currency.trim().toUpperCase() },
    insurance: text(form.insurance),
    terms: text(form.terms),
    recordIds: form.recordIds,
  };
}

export function LoanRenewal(props: {
  readonly detail: LoanDetail;
  readonly onSaid: OnSaid;
  readonly onClose: () => void;
}) {
  const { loan, state, version } = props.detail;
  const open = state.items.filter((i) => i.out && i.settledBy === null).map((i) => i.recordId);
  const titles = useRecordTitles(open);
  const navigate = useNavigate();
  const refresh = useRefreshLoans();
  const [form, setForm] = useState(() => renewalStart(loan, open, todayText()));
  const set = (patch: Partial<RenewalForm>) => {
    setForm((now) => ({ ...now, ...patch }));
  };
  const save = useMutation({
    mutationFn: () => renewLoan(loan.id, renewalBody(form), version),
    onSuccess: async (made) => {
      await refresh(loan.id);
      props.onSaid(made.loan.id, t("admin.loans.said.renewed", { number: loan.number }));
      await navigate(`/loans/${made.loan.id}`);
    },
  });
  const ready =
    form.number.trim() !== "" &&
    form.beginOn !== "" &&
    form.endOn !== "" &&
    form.agreedOn !== "" &&
    form.recordIds.length > 0;
  return (
    <section className={styles.stack} aria-labelledby="loan-renewal">
      <FormTitle id="loan-renewal">{t("admin.loans.renew.title")}</FormTitle>
      <p className={styles.meta}>{t(`admin.loans.renew.lead_${loan.direction}`)}</p>
      {save.error === null ? null : (
        <Note tone="amber" alert>
          {save.error instanceof ApiError && save.error.status === 412
            ? t("admin.loans.steps.stale")
            : serverWords(save.error)}
        </Note>
      )}
      <fieldset className={styles.fieldset}>
        <legend>{t("admin.loans.renew.items")}</legend>
        {open.map((id) => (
          <div key={id}>
            <label>
              <input
                type="checkbox"
                checked={form.recordIds.includes(id)}
                onChange={(event) => {
                  const on = event.target.checked;
                  set({
                    recordIds: open.filter((o) => (o === id ? on : form.recordIds.includes(o))),
                  });
                }}
              />{" "}
              {titles.get(id) ?? t("admin.loans.loans.a_record_you_can_t")}
            </label>
          </div>
        ))}
      </fieldset>
      <TextInput
        label={t("admin.loans.renew.number")}
        help={t(`admin.loans.renew.number_help_${loan.direction}`, { number: loan.number })}
        value={form.number}
        maxLength={100}
        onChange={(number) => {
          set({ number });
        }}
      />
      <DayInput
        label={t("admin.loans.renew.begins")}
        value={form.beginOn}
        onChange={(beginOn) => {
          set({ beginOn });
        }}
      />
      <DayInput
        label={t("admin.loans.renew.ends")}
        value={form.endOn}
        onChange={(endOn) => {
          set({ endOn });
        }}
      />
      <DayInput
        label={t("admin.loans.renew.agreed_on")}
        value={form.agreedOn}
        onChange={(agreedOn) => {
          set({ agreedOn });
        }}
      />
      <TextInput
        label={t("admin.loans.steps.authorised_by")}
        help={t("admin.loans.steps.authorised_help")}
        value={form.authorisedBy}
        maxLength={200}
        onChange={(authorisedBy) => {
          set({ authorisedBy });
        }}
      />
      <TextInput
        label={t("admin.loans.renew.amount")}
        value={form.amount}
        maxLength={18}
        onChange={(amount) => {
          set({ amount });
        }}
      />
      <TextInput
        label={t("admin.loans.renew.currency")}
        value={form.currency}
        maxLength={3}
        onChange={(currency) => {
          set({ currency });
        }}
      />
      <TextInput
        label={t("admin.loans.renew.insurance")}
        value={form.insurance}
        maxLength={2000}
        multiline
        onChange={(insurance) => {
          set({ insurance });
        }}
      />
      <TextInput
        label={t("admin.loans.renew.terms")}
        value={form.terms}
        maxLength={2000}
        multiline
        onChange={(terms) => {
          set({ terms });
        }}
      />
      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={!ready || save.isPending}
          onPress={() => {
            save.mutate();
          }}
        >
          {t("admin.loans.renew.save")}
        </Button>
        <Button variant="link" onPress={props.onClose}>
          {t("admin.loans.loan_screen.cancel")}
        </Button>
      </div>
    </section>
  );
}
