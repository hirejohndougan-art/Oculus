/**
 * A loan's papers (S-472): its agreement, filled in from the organization's
 * own wording and printed to sign; the wording itself; and the receipt for
 * what left and what came back, with each item's condition both ways. All
 * three print from the browser's print window (or save as a PDF there), as
 * the intake and exit receipts do. The server decides who may read them: the
 * agreement and the receipt name the borrower or lender (D-196).
 */
import { CardTable } from "../components/CardTable";
import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, api, serverWords } from "../api";
import { dayText } from "../accessions/model";
import print from "../accessions/Printouts.module.css";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { useMe } from "../frame/useMe";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { checkForLoan, conditionLabel, type SavedCheck } from "../wizard/loanMoveRules";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { Said } from "./focus";
import type { AgreementWordings, FilledAgreement } from "./model";
import { useLoan } from "./queries";

const enc = encodeURIComponent;
const WORDINGS_KEY = ["loan-agreement-wordings"] as const;

function usePaper(loanId: string) {
  return useQuery({
    queryKey: ["loan-paper", loanId],
    queryFn: () => api<FilledAgreement>(`/api/loans/${enc(loanId)}/agreement`),
  });
}

function failure(error: unknown) {
  return (
    <Note tone="amber" alert>
      {error instanceof ApiError && error.status === 403
        ? t("admin.loans.papers.not_permitted")
        : serverWords(error)}
    </Note>
  );
}

function PrintBar(props: { readonly loanId: string; readonly label: string }) {
  return (
    <div className={print.screenOnly}>
      <div className={styles.tapLinks}>
        <BackLink href={`/loans/${props.loanId}`}>{t("admin.loans.papers.back_to_loan")}</BackLink>
      </div>
      <div className={styles.actions}>
        <Button
          variant="primary"
          onPress={() => {
            window.print();
          }}
        >
          {props.label}
        </Button>
      </div>
    </div>
  );
}

function Signatures(props: { readonly names: readonly string[] }) {
  return (
    <>
      {props.names.map((name) => (
        <p key={name} className={print.signature}>
          {t("admin.loans.papers.signed_for", { name })}
        </p>
      ))}
    </>
  );
}

/** `/loans/:loanId/agreement`: the loan's agreement, to print and sign. */
export function LoanAgreement() {
  const { loanId = "" } = useParams();
  const paper = usePaper(loanId);
  if (paper.data === undefined) {
    return paper.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <>
        <BackLink href={`/loans/${loanId}`}>{t("admin.loans.papers.back_to_loan")}</BackLink>
        <h1 className={frame.pageTitle}>{t("admin.loans.papers.agreement")}</h1>
        {failure(paper.error)}
      </>
    );
  }
  const p = paper.data;
  return (
    <>
      <PrintBar loanId={loanId} label={t("admin.loans.papers.print_agreement")} />
      <p className={print.screenOnly}>
        {p.wordingVersion === 0
          ? t("admin.loans.papers.uses_starter")
          : t("admin.loans.papers.uses_own", { version: p.wordingVersion })}{" "}
        <TextLink href="/loans/agreement-wording">{t("admin.loans.papers.see_wording")}</TextLink>
      </p>
      <div className={print.sheet}>
        <h1 className={print.sheetTitle}>
          {p.direction === "out"
            ? t("admin.loans.papers.agreement_out")
            : t("admin.loans.papers.agreement_in")}
        </h1>
        <p className={print.sheetMeta}>
          {t("admin.loans.papers.sheet_meta", { name: p.organizationName, number: p.number })}
        </p>
        <div className={print.letter}>
          {p.paragraphs.map((text, i) => (
            <p key={i} className={print.lines}>
              {text}
            </p>
          ))}
        </div>
        <div
          className={print.scroll}
          role="region"
          aria-label={t("admin.loans.papers.items_lent")}
          tabIndex={0}
        >
          <CardTable className={print.register}>
            <caption>{t("admin.loans.papers.items_lent")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.loans.papers.number")}</th>
                <th scope="col">{t("admin.loans.papers.item")}</th>
                {p.direction === "in" ? (
                  <th scope="col">{t("admin.loans.papers.lender_number")}</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {p.items.map((item, i) => (
                <tr key={item.recordId}>
                  <td>{String(i + 1)}</td>
                  <td>{item.title}</td>
                  {p.direction === "in" ? <td>{item.lenderNumber ?? ""}</td> : null}
                </tr>
              ))}
            </tbody>
          </CardTable>
        </div>
        <Signatures names={[p.organizationName, p.otherParty]} />
      </div>
    </>
  );
}

/** Each item's checks made for this loan: before, and when it went back. */
function useLoanChecks(loanId: string, recordIds: readonly string[]) {
  const reads = useQueries({
    queries: recordIds.map((id) => ({
      queryKey: ["condition-checks", id] as const,
      queryFn: () =>
        api<{ checks: readonly SavedCheck[] }>(`/api/records/${enc(id)}/condition-checks`),
    })),
  });
  const text = (check: SavedCheck | undefined): string =>
    check === undefined
      ? ""
      : `${conditionLabel(check.condition)}${check.note === undefined ? "" : `. ${check.note}`} (${check.checkedBy}, ${dayText(check.checkedOn)})`;
  return {
    pending: reads.some((r) => r.isPending),
    failed: reads.some((r) => r.error !== null),
    of: (i: number) => {
      const checks = reads[i]?.data?.checks ?? [];
      return {
        before: text(checkForLoan(checks, loanId, ["loan_out", "loan_in"])),
        after: text(checkForLoan(checks, loanId, ["loan_return"])),
      };
    },
  };
}

/** `/loans/:loanId/receipt`: what left, what came back, and its condition both ways. */
export function LoanReceipt() {
  const { loanId = "" } = useParams();
  const loan = useLoan(loanId);
  const paper = usePaper(loanId);
  // Only what the receipt lists: what moved on this loan, or was here before it.
  const items = (loan.data?.state.items ?? []).filter(
    (item) => item.started !== null || item.ended !== null,
  );
  const checks = useLoanChecks(
    loanId,
    items.map((i) => i.recordId),
  );
  const error = paper.error ?? loan.error;
  if (paper.data === undefined || loan.data === undefined) {
    return error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <>
        <BackLink href={`/loans/${loanId}`}>{t("admin.loans.papers.back_to_loan")}</BackLink>
        <h1 className={frame.pageTitle}>{t("admin.loans.papers.receipt")}</h1>
        {failure(error)}
      </>
    );
  }
  // Never offered to print with its conditions still blank (S-1806).
  if (checks.pending) return <p role="status">{t("common.loading")}</p>;
  const p = paper.data;
  const titles = new Map(
    p.items.map((i) => [
      i.recordId,
      i.lenderNumber === undefined ? i.title : `${i.title} (${i.lenderNumber})`,
    ]),
  );
  const moved = items.map((item, i) => ({ item, checks: checks.of(i) }));
  return (
    <>
      <PrintBar loanId={loanId} label={t("admin.loans.papers.print_receipt")} />
      {checks.failed ? (
        <div className={print.screenOnly}>
          <Note tone="amber">{t("admin.loans.papers.checks_unread")}</Note>
        </div>
      ) : null}
      <div className={print.sheet}>
        <h1 className={print.sheetTitle}>
          {p.direction === "out"
            ? t("admin.loans.papers.receipt_out")
            : t("admin.loans.papers.receipt_in")}
        </h1>
        <p className={print.sheetMeta}>
          {t("admin.loans.papers.receipt_meta", {
            name: p.organizationName,
            number: p.number,
            who:
              p.direction === "out"
                ? t("admin.loans.papers.borrower")
                : t("admin.loans.papers.lender"),
            other: p.otherParty,
            day: dayText(loan.data.loan.endOn),
          })}
        </p>
        {moved.length === 0 ? (
          <p>{t("admin.loans.papers.nothing_moved")}</p>
        ) : (
          <div
            className={print.scroll}
            role="region"
            aria-label={t("admin.loans.papers.items_moved")}
            tabIndex={0}
          >
            <CardTable className={print.register}>
              <caption>{t("admin.loans.papers.items_moved")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.loans.papers.item")}</th>
                  <th scope="col">
                    {p.direction === "out"
                      ? t("admin.loans.papers.left")
                      : t("admin.loans.papers.arrived")}
                  </th>
                  <th scope="col">{t("admin.loans.papers.condition_then")}</th>
                  <th scope="col">{t("admin.loans.papers.went_back")}</th>
                  <th scope="col">{t("admin.loans.papers.condition_back")}</th>
                </tr>
              </thead>
              <tbody>
                {moved.map(({ item, checks: c }) => (
                  <tr key={item.recordId}>
                    <td>{titles.get(item.recordId) ?? ""}</td>
                    <td>
                      {item.continues === null
                        ? dayText(item.started?.movedOn)
                        : t("admin.loans.papers.earlier_loan")}
                    </td>
                    <td>{c.before}</td>
                    <td>{dayText(item.ended?.movedOn)}</td>
                    <td>{c.after}</td>
                  </tr>
                ))}
              </tbody>
            </CardTable>
          </div>
        )}
        <Signatures names={[p.organizationName, p.otherParty]} />
      </div>
    </>
  );
}

function WordingForm(props: {
  readonly wording: AgreementWordings["wordings"][number];
  readonly mayChange: boolean;
  /** Said once this wording was saved, until it is changed again. */
  readonly saved: boolean;
  readonly onSaved: (saved: boolean) => void;
}) {
  const { wording } = props;
  const queries = useQueryClient();
  const [body, setBody] = useState(wording.body);
  const title =
    wording.direction === "out"
      ? t("admin.loans.papers.wording_out")
      : t("admin.loans.papers.wording_in");
  const save = useMutation({
    mutationFn: () =>
      api(`/api/loan-agreement-wordings/${wording.direction}`, {
        method: "PUT",
        body: { body },
        ...(wording.version === 0 ? { ifNoneMatch: true } : { ifMatch: wording.version }),
      }),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: WORDINGS_KEY });
      await queries.invalidateQueries({ queryKey: ["loan-paper"] });
      // Said by the screen: this form is drawn again for the new version (S-1806).
      props.onSaved(true);
    },
  });
  return (
    <section className={styles.panel} aria-label={title}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      <p className={styles.meta}>
        {wording.version === 0
          ? t("admin.loans.papers.starter_in_use")
          : t("admin.loans.papers.version", {
              version: wording.version,
              name: wording.savedBy ?? "",
              day: wording.savedAt === undefined ? "" : dayText(localDayOf(wording.savedAt)),
            })}
      </p>
      {save.error === null ? null : save.error instanceof ApiError &&
        save.error.code === "version_conflict" ? (
        <Note tone="amber" alert>
          {t("admin.loans.papers.wording_stale")}
        </Note>
      ) : (
        failure(save.error)
      )}
      <Said>{props.saved ? t("admin.loans.papers.wording_saved") : ""}</Said>
      <TextInput
        label={t("admin.loans.papers.wording_label", { title })}
        value={body}
        multiline
        maxLength={20_000}
        isReadOnly={!props.mayChange}
        onChange={(words) => {
          setBody(words);
          props.onSaved(false);
        }}
      />
      {props.mayChange ? (
        <div className={styles.actions}>
          <Button
            variant="primary"
            isDisabled={save.isPending || body.trim() === "" || body.trim() === wording.body}
            onPress={() => {
              save.mutate();
            }}
          >
            {t("admin.loans.papers.save_wording", { title })}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

/** `/loans/agreement-wording`: the organization's own wording for loans out and loans in. */
export function AgreementWording() {
  const me = useMe();
  const [saved, setSaved] = useState<string>();
  const read = useQuery({
    queryKey: WORDINGS_KEY,
    queryFn: () => api<AgreementWordings>("/api/loan-agreement-wordings"),
  });
  return (
    <>
      <BackLink href="/loans">{t("admin.loans.loan_screen.back_to_the_loan_book")}</BackLink>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.loans.papers.wording")}</h1>
          <p className={frame.lead}>
            {t("admin.loans.papers.wording_lead", {
              name: me.data?.organizationName ?? "",
            })}
          </p>
        </div>
      </div>
      {read.data === undefined ? (
        read.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          failure(read.error)
        )
      ) : (
        <>
          <Note tone="blue">{t("admin.loans.papers.not_legal_advice")}</Note>
          {read.data.mayChange ? null : (
            <p className={styles.meta}>{t("admin.loans.papers.may_not_change")}</p>
          )}
          <h2 className={styles.sectionTitle}>{t("admin.loans.papers.blanks")}</h2>
          <ul>
            {read.data.blanks.map((b) => (
              <li key={b.key}>
                <code>{`{{${b.key}}}`}</code> {b.means}
              </li>
            ))}
          </ul>
          {read.data.wordings.map((w) => (
            <WordingForm
              key={`${w.direction}-${String(w.version)}`}
              wording={w}
              mayChange={read.data.mayChange}
              saved={saved === w.direction}
              onSaved={(is) => {
                setSaved((now) => (is ? w.direction : now === w.direction ? undefined : now));
              }}
            />
          ))}
        </>
      )}
    </>
  );
}
