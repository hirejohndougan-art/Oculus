/**
 * "Extend this loan" (T-076b3), under a loan out's next steps: a later end
 * date for the same loan. The server records another `loan_out` move for
 * each item away with the new date (`POST /api/loans/:id/extensions`), so
 * the move log and the loan never give two dates.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ApiError, serverWords } from "../api";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { dayText } from "../accessions/model";
import { DayInput, todayText } from "../wizard/AddLoan";
import { t } from "../i18n";
import { FormTitle } from "./focus";
import type { LoanDetail, OnSaid } from "./model";
import { extendLoan, useRefreshLoans } from "./queries";

export function LoanExtension(props: {
  readonly detail: LoanDetail;
  readonly onSaid: OnSaid;
  readonly onClose: () => void;
}) {
  const { loan, state, version } = props.detail;
  const refresh = useRefreshLoans();
  // An end date already moved without the move log: offered as it is, to record it there.
  const behind = state.items.some((i) => i.out && !i.dueMatchesLoan);
  const [endOn, setEndOn] = useState(behind ? loan.endOn : "");
  const [agreedOn, setAgreedOn] = useState(todayText);
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: () =>
      extendLoan(
        loan.id,
        { endOn, agreedOn, ...(note.trim() === "" ? {} : { note: note.trim() }) },
        version,
      ),
    onSuccess: async () => {
      await refresh(loan.id);
      props.onClose();
      props.onSaid(loan.id, t("admin.loans.said.extended", { day: dayText(endOn) }));
    },
  });
  return (
    <section className={styles.stack} aria-labelledby="loan-extension">
      <FormTitle id="loan-extension">{t("admin.loans.extend.title")}</FormTitle>
      <p className={styles.meta}>{t("admin.loans.extend.lead")}</p>
      {save.error === null ? null : (
        <Note tone="amber" alert>
          {save.error instanceof ApiError && save.error.status === 412
            ? t("admin.loans.steps.stale")
            : serverWords(save.error)}
        </Note>
      )}
      <DayInput label={t("admin.loans.extend.ends")} value={endOn} onChange={setEndOn} />
      <DayInput label={t("admin.loans.renew.agreed_on")} value={agreedOn} onChange={setAgreedOn} />
      <TextInput
        label={t("admin.loans.extend.note")}
        help={t("admin.loans.extend.note_help")}
        value={note}
        maxLength={2000}
        multiline
        onChange={setNote}
      />
      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={endOn === "" || agreedOn === "" || save.isPending}
          onPress={() => {
            save.mutate();
          }}
        >
          {t("admin.loans.extend.save")}
        </Button>
        <Button variant="link" onPress={props.onClose}>
          {t("admin.loans.loan_screen.cancel")}
        </Button>
      </div>
    </section>
  );
}
