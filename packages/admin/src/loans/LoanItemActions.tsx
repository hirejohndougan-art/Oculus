/**
 * What can be done with one item, from its row on the loan's page
 * (T-076b2b), for people who may change the loan. Its next move opens the
 * loan's own move wizard (S-472, S-474) with only this item ticked, so the
 * place, the day and the condition check are asked once, in one screen. A
 * borrowed item that stays for good is marked kept by the accession that
 * names it, chosen from those the server lists for people with Donor
 * relations; without one, the accession is logged first.
 */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { dayText } from "../accessions/model";
import { useAccessionPages } from "../accessions/queries";
import { ApiError, problemText, serverWords } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice } from "../records/controls";
import styles from "../records/Records.module.css";
import { movableItems, type LoanStage } from "../wizard/loanMoveRules";
import { wizardEntry } from "../wizard/registry";
import { t } from "../i18n";
import { loanForSave, type LoanBody, type LoanDetail, type LoanItemState } from "./model";
import { focusFirst, useReturnFocus } from "./focus";
import type { LoanItem, OnSaid } from "./model";
import { saveLoan, useKeepChoices, useRefreshLoans } from "./queries";

const WIZARDS: Readonly<Record<LoanStage, string>> = {
  send: "loan-send",
  receive: "loan-receive",
  return: "loan-return",
};

/** The one move this item can make next, or undefined when there is none. */
export function nextStage(detail: LoanDetail, recordId: string): LoanStage | undefined {
  return (["send", "receive", "return"] as const).find((stage) =>
    movableItems(detail, stage).some((i) => i.recordId === recordId),
  );
}

/** The loan's items with `recordId` kept by `accessionId`. */
export function keptBy(loan: LoanBody, recordId: string, accessionId: string): readonly LoanItem[] {
  return loan.items.map((i) =>
    i.recordId === recordId ? { ...i, keptByAccessionId: accessionId } : i,
  );
}

function KeepForm(props: {
  readonly detail: LoanDetail;
  readonly recordId: string;
  readonly name: string;
  readonly onSaid: OnSaid;
  readonly onClose: () => void;
}) {
  const { detail, recordId, name } = props;
  const { loan, version } = detail;
  const read = useKeepChoices(loan.id, recordId, true);
  const refresh = useRefreshLoans();
  const [picked, setPicked] = useState("");
  const save = useMutation({
    mutationFn: () => saveLoan(loan.id, loanForSave(loan, keptBy(loan, recordId, picked)), version),
    onSuccess: async () => {
      await refresh(loan.id);
      props.onClose();
      props.onSaid(loan.id, t("admin.loans.said.kept", { name }));
    },
  });
  const choices = read.data?.accessions ?? [];
  return (
    <fieldset className={styles.fieldset}>
      <legend tabIndex={-1} ref={focusFirst}>
        {t("admin.loans.item.keep_legend", { name })}
      </legend>
      {read.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(read.error)}
        </Note>
      )}
      {save.error === null ? null : (
        <Note tone="amber" alert>
          {save.error instanceof ApiError && save.error.status === 412
            ? t("admin.loans.steps.stale")
            : serverWords(save.error)}
        </Note>
      )}
      {read.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : read.data === undefined ? null : choices.length === 0 ? (
        <p>
          {t("admin.loans.item.keep_none")}{" "}
          <TextLink href="/accessions">{t("admin.loans.item.keep_log")}</TextLink>
        </p>
      ) : (
        <Choice
          label={t("admin.loans.item.keep_by")}
          help={t("admin.loans.item.keep_help")}
          value={picked}
          options={choices.map((c) => ({
            id: c.accessionId,
            label: t("admin.loans.item.keep_choice", {
              number: c.number,
              day: dayText(c.receivedOn),
            }),
          }))}
          onChange={setPicked}
        />
      )}
      <div className={styles.actions}>
        {choices.length === 0 ? null : (
          <Button
            variant="secondary"
            isDisabled={picked === "" || save.isPending}
            onPress={() => {
              save.mutate();
            }}
          >
            {t("admin.loans.item.keep_save", { name })}
          </Button>
        )}
        <Button variant="link" onPress={props.onClose}>
          {t("admin.loans.loan_screen.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

export function LoanItemActions(props: {
  readonly detail: LoanDetail;
  readonly item: LoanItemState;
  readonly name: string;
  readonly onSaid: OnSaid;
}) {
  const { detail, item, name } = props;
  const me = useMe();
  // The server lists accessions only for people with Donor relations (T-073b).
  const donorRelations = useAccessionPages().data !== undefined;
  const [keeping, setKeeping] = useState(false);
  const keepId = `keep-${item.recordId}`;
  useReturnFocus(keeping, keepId);
  const stage = nextStage(detail, item.recordId);
  const siteId = me.data?.sites[0]?.siteId;
  const path =
    stage === undefined || siteId === undefined
      ? undefined
      : wizardEntry(WIZARDS[stage])?.path(siteId);
  const mayKeep =
    donorRelations &&
    detail.loan.direction === "in" &&
    detail.loan.status === "agreed" &&
    item.out &&
    item.settledBy === null;
  return (
    <>
      {stage === undefined || path === undefined ? null : (
        <div className={styles.tapLinks}>
          <TextLink
            href={`${path}?loan=${encodeURIComponent(detail.loan.id)}&item=${encodeURIComponent(item.recordId)}`}
          >
            {t(`admin.loans.item.move_${stage}`, { name })}
          </TextLink>
        </div>
      )}
      {!mayKeep ? null : keeping ? (
        <KeepForm
          detail={detail}
          recordId={item.recordId}
          name={name}
          onSaid={props.onSaid}
          onClose={() => {
            setKeeping(false);
          }}
        />
      ) : (
        <div>
          <Button
            id={keepId}
            variant="link"
            onPress={() => {
              setKeeping(true);
            }}
          >
            {t("admin.loans.item.keep", { name })}
          </Button>
        </div>
      )}
    </>
  );
}
