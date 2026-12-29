/**
 * "Due back soon" (S-472): agreed loans with something still owed, ending in
 * the days chosen or already past their end, and a button that emails the
 * staff who may change them. The email names each loan's number, its end
 * day and how many items are owed, never who lent or borrowed. A loan is
 * reminded at most once a week.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, serverWords } from "../api";
import { dayText } from "../accessions/model";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { Heading, Tabs, failure } from "./Loans";
import { directionText, type LoanDue } from "./model";

const DAYS = [
  {
    id: "14",
    get label() {
      return t("admin.loans.due_loans.days", { count: 14 });
    },
  },
  {
    id: "30",
    get label() {
      return t("admin.loans.due_loans.days", { count: 30 });
    },
  },
  {
    id: "60",
    get label() {
      return t("admin.loans.due_loans.days", { count: 60 });
    },
  },
  {
    id: "90",
    get label() {
      return t("admin.loans.due_loans.days", { count: 90 });
    },
  },
  {
    id: "366",
    get label() {
      return t("admin.loans.due_loans.a_year");
    },
  },
];

const WHY: Readonly<Record<string, string>> = {
  get not_found() {
    return t("admin.loans.due_loans.you_can_t_change_it");
  },
  get not_due() {
    return t("admin.loans.due_loans.nothing_is_owed_on_it_any");
  },
  get recently_reminded() {
    return t("admin.loans.due_loans.a_reminder_went_out_in_the");
  },
  get no_recipient() {
    return t("admin.loans.due_loans.no_one_with_an_email_address");
  },
  get not_sent() {
    return t("admin.loans.due_loans.the_email_couldn_t_be_queued");
  },
};

/** The most loans one sending reminds about (the server's own limit). */
const AT_ONCE = 100;

interface Reminded {
  readonly sent: number;
  readonly reminded: number;
  readonly skipped: readonly { readonly loanId: string; readonly why: string }[];
}

export function DueLoans() {
  const [days, setDays] = useState("30");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState("");
  const queries = useQueryClient();
  const due = useQuery({
    queryKey: ["loans", "due", days],
    queryFn: () =>
      api<{ loans: readonly LoanDue[]; canRemind: boolean }>(`/api/loans/due?withinDays=${days}`),
  });
  const loans = due.data?.loans ?? [];
  const chosen = loans.filter((l) => picked.has(l.loanId));
  const remind = useMutation({
    mutationFn: (sent: readonly LoanDue[]) =>
      api<Reminded>("/api/loan-reminders", {
        body: {
          loanIds: sent.map((l) => l.loanId),
          ...(note.trim() === "" ? {} : { note: note.trim() }),
        },
      }),
    onSuccess: async (_reply, sent) => {
      // Those past the first hundred stay ticked for the next sending (S-1807).
      const done = new Set(sent.map((l) => l.loanId));
      setPicked((now) => new Set([...now].filter((id) => !done.has(id))));
      setNote("");
      await queries.invalidateQueries({ queryKey: ["loans", "due"] });
    },
  });
  // From what was sent: a loan that is no longer owed has left the list by now (S-1807).
  const numberOf = (id: string) =>
    [...(remind.variables ?? []), ...loans].find((l) => l.loanId === id)?.number ?? id;
  return (
    <>
      <Heading title={t("admin.loans.due.title")} lead={t("admin.loans.due.lead")} />
      <Tabs />
      {due.error === null ? null : failure(due.error)}
      <Choice
        label={t("admin.loans.due.within")}
        value={days}
        options={DAYS}
        onChange={(v) => {
          setDays(v);
          setPicked(new Set());
        }}
      />
      {remind.error === null ? null : (
        <Note tone="amber" alert>
          {serverWords(remind.error)}
        </Note>
      )}
      {remind.data === undefined ? null : (
        <div role="status">
          <Note tone={remind.data.reminded === 0 ? "amber" : "green"}>
            {remind.data.reminded === 0
              ? t("admin.loans.due.none_sent")
              : t("admin.loans.due.sent", {
                  loans: remind.data.reminded,
                  people: remind.data.sent,
                })}
          </Note>
          {remind.data.skipped.length === 0 ? null : (
            <ul aria-label={t("admin.loans.due.left_out")}>
              {remind.data.skipped.map((s) => (
                <li key={s.loanId}>{`${numberOf(s.loanId)}: ${WHY[s.why] ?? s.why}`}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {due.data === undefined ? (
        due.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : null
      ) : loans.length === 0 ? (
        <p className={styles.empty}>{t("admin.loans.due.empty")}</p>
      ) : (
        <>
          <div className={styles.tableWrap}>
            <table className={`${styles.table} ${styles.cardTable}`}>
              <caption>{t("admin.loans.due.caption")}</caption>
              <thead>
                <tr>
                  {due.data.canRemind ? (
                    <th scope="col">{t("admin.loans.due.remind_column")}</th>
                  ) : null}
                  <th scope="col">{t("admin.loans.loans.loan")}</th>
                  <th scope="col">{t("admin.loans.loans.due")}</th>
                  <th scope="col">{t("admin.loans.due.owed")}</th>
                  <th scope="col">{t("admin.loans.due.reminded")}</th>
                </tr>
              </thead>
              <tbody>
                {loans.map((l) => (
                  <tr key={l.loanId}>
                    {due.data.canRemind ? (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={t("admin.loans.due_loans.remind_staff_about_number", {
                            number: l.number,
                          })}
                          checked={picked.has(l.loanId)}
                          onChange={(event) => {
                            const next = new Set(picked);
                            if (event.target.checked) next.add(l.loanId);
                            else next.delete(l.loanId);
                            setPicked(next);
                          }}
                        />
                      </td>
                    ) : null}
                    <td>
                      <TextLink href={`/loans/${l.loanId}`}>{l.number}</TextLink>
                      <div className={styles.meta}>{directionText(l.direction)}</div>
                    </td>
                    <td>
                      {dayText(l.endOn)}
                      {l.overdue ? (
                        <div className={styles.meta}>{t("admin.loans.due.overdue")}</div>
                      ) : null}
                    </td>
                    <td>{t("admin.loans.due_loans.n_items", { owed: l.owed })}</td>
                    <td>
                      {l.remindedAt === undefined
                        ? t("admin.loans.due.never")
                        : dayText(localDayOf(l.remindedAt))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {due.data.canRemind ? (
            <section className={styles.panel} aria-label={t("admin.loans.due.remind_title")}>
              <h2 className={styles.sectionTitle}>{t("admin.loans.due.remind_title")}</h2>
              <p className={styles.meta}>{t("admin.loans.due.remind_lead")}</p>
              <TextInput
                label={t("admin.loans.due.note")}
                value={note}
                maxLength={2000}
                multiline
                onChange={setNote}
              />
              <div className={styles.actions}>
                <Button
                  variant="primary"
                  isDisabled={chosen.length === 0 || remind.isPending}
                  onPress={() => {
                    remind.mutate(chosen.slice(0, AT_ONCE));
                  }}
                >
                  {t("admin.loans.due.send", { count: Math.min(chosen.length, AT_ONCE) })}
                </Button>
              </div>
              {chosen.length > AT_ONCE ? (
                <p className={styles.meta}>
                  {t("admin.loans.due.at_once", {
                    most: AT_ONCE,
                    rest: chosen.length - AT_ONCE,
                  })}
                </p>
              ) : null}
            </section>
          ) : (
            <p className={styles.meta}>{t("admin.loans.due.no_mail")}</p>
          )}
        </>
      )}
    </>
  );
}
