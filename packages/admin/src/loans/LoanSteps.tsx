/**
 * What to do next with a loan (S-472), on its own page for people who may
 * change it: print the agreement and record that it was signed, send the
 * items out, record their return, print the receipt, renew a loan in for
 * what is still here (T-076b2b), and close the loan once everything is
 * settled. Each change is the loan saved again from the
 * version read, so the server's checks apply (a loan can't be agreed with a
 * bad date, or closed while something is out).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, serverWords } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { DayInput, todayText } from "../wizard/AddLoan";
import { movableItems } from "../wizard/loanMoveRules";
import { wizardEntry } from "../wizard/registry";
import { t } from "../i18n";
import { loanForSave } from "./model";
import type { LoanDetail } from "./model";
import { LoanRenewal } from "./LoanRenewal";
import { LOANS_KEY, OVERDUE_KEY, loanHistoryKey, loanKey, saveLoan } from "./queries";

export function LoanSteps(props: { readonly detail: LoanDetail }) {
  const { loan, state, version } = props.detail;
  const me = useMe();
  const queries = useQueryClient();
  const [signing, setSigning] = useState(false);
  const [signedOn, setSignedOn] = useState(todayText);
  const [authorisedBy, setAuthorisedBy] = useState(loan.authorisedBy ?? "");
  const siteId = me.data?.sites[0]?.siteId;
  const change = useMutation({
    mutationFn: (fields: Record<string, unknown>) =>
      saveLoan(loan.id, { ...loanForSave(loan, loan.items), ...fields }, version),
    onSuccess: async () => {
      setSigning(false);
      await Promise.all(
        [loanKey(loan.id), loanHistoryKey(loan.id), LOANS_KEY, OVERDUE_KEY].map((queryKey) =>
          queries.invalidateQueries({ queryKey }),
        ),
      );
    },
  });
  // The intakes its things came in on (S-474), for people with Donor relations.
  const read = useQuery({
    queryKey: ["movements", "intake", "loan", loan.id],
    queryFn: () =>
      api<{ intakes: readonly { intake: { id: string; number: string; loanId?: string } }[] }>(
        "/api/intakes",
      ),
    enabled: loan.direction === "in",
    retry: false,
  });
  const intakes = (read.data?.intakes ?? []).filter((v) => v.intake.loanId === loan.id);
  const wizard = (key: string) =>
    siteId === undefined
      ? undefined
      : `${wizardEntry(key)?.path(siteId) ?? "/loans"}?loan=${encodeURIComponent(loan.id)}`;
  const send = movableItems(props.detail, "send").length > 0 ? wizard("loan-send") : undefined;
  const receive =
    movableItems(props.detail, "receive").length > 0 ? wizard("loan-receive") : undefined;
  const back = movableItems(props.detail, "return").length > 0 ? wizard("loan-return") : undefined;
  const moved = state.items.some((i) => i.started !== null);
  const [renewing, setRenewing] = useState(false);
  const renewable =
    loan.direction === "in" &&
    loan.status === "agreed" &&
    state.items.some((i) => i.out && i.settledBy === null);
  const over = loan.status === "agreed" && state.unsettled.length === 0;
  return (
    <section className={styles.panel} aria-labelledby="loan-steps">
      <h2 id="loan-steps" className={styles.sectionTitle}>
        {t("admin.loans.steps.title")}
      </h2>
      {change.error === null ? null : (
        <Note tone="amber" alert>
          {change.error instanceof ApiError && change.error.status === 412
            ? t("admin.loans.steps.stale")
            : serverWords(change.error)}
        </Note>
      )}
      <ul>
        <li>
          <TextLink href={`/loans/${loan.id}/agreement`}>
            {t("admin.loans.steps.agreement")}
          </TextLink>
        </li>
        {send === undefined ? null : (
          <li>
            <TextLink href={send}>{t("admin.loans.steps.send")}</TextLink>
          </li>
        )}
        {receive === undefined ? null : (
          <li>
            <TextLink href={receive}>{t("admin.loans.steps.receive")}</TextLink>
          </li>
        )}
        {intakes.map((v) => (
          <li key={v.intake.id}>
            <TextLink href={`/intakes/${v.intake.id}`}>
              {t("admin.loans.steps.intake", { number: v.intake.number })}
            </TextLink>
          </li>
        ))}
        {back === undefined ? null : (
          <li>
            <TextLink href={back}>{t("admin.loans.steps.back")}</TextLink>
          </li>
        )}
        {moved ? (
          <li>
            <TextLink href={`/loans/${loan.id}/receipt`}>{t("admin.loans.steps.receipt")}</TextLink>
          </li>
        ) : null}
      </ul>
      {loan.status !== "requested" ? null : signing ? (
        <>
          <DayInput
            label={t("admin.loans.steps.signed_on")}
            value={signedOn}
            onChange={setSignedOn}
          />
          <TextInput
            label={t("admin.loans.steps.authorised_by")}
            help={t("admin.loans.steps.authorised_help")}
            value={authorisedBy}
            maxLength={200}
            onChange={setAuthorisedBy}
          />
          <div className={styles.actions}>
            <Button
              variant="primary"
              isDisabled={change.isPending || signedOn === ""}
              onPress={() => {
                const who = authorisedBy.trim();
                change.mutate({
                  status: "agreed",
                  statusOn: signedOn,
                  authorisedBy: who === "" ? undefined : who,
                  // A new authoriser said yes on the day it was signed; an earlier day is kept.
                  authorisedOn:
                    who === ""
                      ? undefined
                      : who === loan.authorisedBy
                        ? (loan.authorisedOn ?? signedOn)
                        : signedOn,
                });
              }}
            >
              {t("admin.loans.steps.save_signed")}
            </Button>
            <Button
              variant="link"
              onPress={() => {
                setSigning(false);
              }}
            >
              {t("admin.loans.loan_screen.cancel")}
            </Button>
          </div>
        </>
      ) : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setSigning(true);
            }}
          >
            {t("admin.loans.steps.signed")}
          </Button>
        </div>
      )}
      {!renewable ? null : renewing ? (
        <LoanRenewal
          detail={props.detail}
          onClose={() => {
            setRenewing(false);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setRenewing(true);
            }}
          >
            {t("admin.loans.renew.title")}
          </Button>
        </div>
      )}
      {over ? (
        <>
          <p className={styles.meta}>{t("admin.loans.steps.close_lead")}</p>
          <div className={styles.actions}>
            <Button
              variant="secondary"
              isDisabled={change.isPending}
              onPress={() => {
                change.mutate({ status: "closed", statusOn: todayText() });
              }}
            >
              {t("admin.loans.steps.close")}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
