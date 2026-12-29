/**
 * Signed deed forms (T-067f3, on T-067f2's routes, D-157): the forms donors
 * signed online, waiting for review first; one form's answers and proof;
 * reviewing it once with the accession it belongs to (its signed PDF is then
 * filed on that accession) or rejecting it; and the PDF to download. The
 * server decides who may see them (`donors.view`) and review them
 * (`donors.edit`). Everything a donor typed is shown as text only.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import records from "../records/Records.module.css";
import { useAccessionRows } from "./AccessionList";
import { useAccession } from "./queries";
import { Loading, Refused } from "./Refusal";
import {
  STATE_LABELS,
  answeredSections,
  filingProblem,
  type Filing,
  type SubmissionState,
  type SubmissionSummary,
  type SubmissionView,
} from "./signed-forms";
import styles from "./Links.module.css";
import { t } from "../i18n";

export const SUBMISSIONS_KEY = ["deed-submissions"] as const;
const submissionKey = (id: string) => ["deed-submission", id] as const;

const pdfUrl = (id: string) => `/api/deed-submissions/${encodeURIComponent(id)}/pdf`;

/** "30 Nov 2026, 14:05" in the person's own time zone. */
function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function StatePill(props: { readonly state: SubmissionState }) {
  const tone =
    props.state === "reviewed"
      ? styles.pillGreen
      : props.state === "rejected"
        ? ""
        : styles.pillAmber;
  return <span className={`${styles.pill} ${tone}`}>{STATE_LABELS[props.state]}</span>;
}

export function SignedForms() {
  const list = useQuery({
    queryKey: SUBMISSIONS_KEY,
    queryFn: () => api<{ submissions: SubmissionSummary[] }>("/api/deed-submissions"),
  });
  if (list.error !== null)
    return <Refused title={t("admin.accessions.signed_forms.signed_forms")} error={list.error} />;
  if (list.data === undefined) return <Loading />;
  const all = list.data.submissions;
  const waiting = all.filter((s) => s.state === "waiting_review");
  const done = all.filter((s) => s.state !== "waiting_review");
  const table = (rows: readonly SubmissionSummary[], caption: string) => (
    <table className={styles.table}>
      <caption className={styles.muted}>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{t("admin.accessions.signed_forms.donor")}</th>
          <th scope="col">{t("admin.accessions.signed_forms.signed")}</th>
          <th scope="col">{t("admin.accessions.signed_forms.state")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id}>
            <td>
              <TextLink href={`/signed-forms/${s.id}`}>
                {s.donorName === ""
                  ? t("admin.accessions.signed_forms.no_name_given")
                  : s.donorName}
              </TextLink>
            </td>
            <td>{when(s.signedAt)}</td>
            <td>
              <StatePill state={s.state} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.accessions.signed_forms.signed_forms")}</h1>
          <p className={frame.lead}>
            {t("admin.accessions.signed_forms.deeds_of_gift_donors_signed")}
          </p>
        </div>
      </div>
      {waiting.length === 0 ? (
        <Note tone="green">{t("admin.accessions.signed_forms.no_signed_forms_are_waiting")}</Note>
      ) : (
        <>
          <Note tone="amber">
            {t("admin.accessions.signed_forms.n_signed_forms_are_waiting_for", {
              count: waiting.length,
            })}
          </Note>
          {table(waiting, t("admin.accessions.signed_forms.waiting_for_review"))}
        </>
      )}
      {done.length === 0
        ? null
        : table(done, t("admin.accessions.signed_forms.reviewed_or_rejected"))}
    </>
  );
}

/** Plain words for a review or filing refused by the server. */
function reviewProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "already_reviewed":
      return t("admin.accessions.signed_forms.someone_has_reviewed_this_form_already");
    case "not_permitted":
      return t("admin.accessions.signed_forms.reviewing_signed_forms_is_for_people");
    case "not_found":
      return t("admin.accessions.signed_forms.this_form_no_longer_exists_or");
    case "invalid":
      return t("admin.accessions.signed_forms.choose_one_of_the_organization_s");
    case "not_reviewed":
      return t("admin.accessions.signed_forms.only_a_form_reviewed_with_an");
    default:
      return filingProblem(error.code);
  }
}

function FilingNote(props: { readonly filing: Filing; readonly accessionId: string | null }) {
  if (props.filing.ok) {
    return (
      <Note tone="green">
        {props.filing.created
          ? t("admin.accessions.signed_forms.the_signed_pdf_is_now")
          : t("admin.accessions.signed_forms.the_signed_pdf_was_already")}
        {props.accessionId === null ? null : (
          <>
            {" "}
            <TextLink href={`/accessions/${props.accessionId}`}>
              {t("admin.accessions.signed_forms.open_the_accession")}
            </TextLink>
          </>
        )}
      </Note>
    );
  }
  return (
    <Note tone="amber" alert>
      {filingProblem(props.filing.code)}
    </Note>
  );
}

function Review(props: {
  readonly view: SubmissionView;
  readonly onDone: (view: SubmissionView) => void;
}) {
  const register = useAccessionRows();
  const queries = useQueryClient();
  // The accession its link was made for, until another is chosen (S-617).
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function review(body: Record<string, unknown>) {
    setBusy(true);
    setProblem(undefined);
    try {
      const reply = await api<{ submission: SubmissionView }>(
        `/api/deed-submissions/${encodeURIComponent(props.view.id)}/review`,
        { method: "POST", body },
      );
      props.onDone(reply.submission);
      await queries.invalidateQueries({ queryKey: SUBMISSIONS_KEY });
    } catch (error) {
      setProblem(reviewProblem(error));
    } finally {
      setBusy(false);
    }
  }

  const asked = props.view.linkAccessionId ?? "";
  // The accession the link was made for may be older than the ones listed so
  // far: it is read by itself, or the form couldn't be filed on it (S-1794).
  const linked = useAccession(asked === "" ? undefined : asked).data;
  const accessions =
    linked === undefined || register.rows.some((v) => v.accession.id === asked)
      ? register.rows
      : [linked, ...register.rows];
  const accessionId = chosen ?? (accessions.some((v) => v.accession.id === asked) ? asked : "");
  return (
    <section className={styles.panel} aria-labelledby="review-title">
      <h2 className={styles.panelTitle} id="review-title">
        {t("admin.accessions.signed_forms.review")}
      </h2>
      <p className={styles.help}>{t("admin.accessions.signed_forms.check_the_answers_and_the")}</p>
      <label className={styles.label}>
        {t("admin.accessions.signed_forms.accession")}
        <select
          className={styles.select}
          name="accessionId"
          value={accessionId}
          onChange={(event) => {
            setChosen(event.target.value);
          }}
        >
          <option value="">{t("admin.accessions.signed_forms.choose_an_accession")}</option>
          {accessions.map((v) => (
            <option key={v.accession.id} value={v.accession.id}>
              {`${v.accession.number.value}: ${v.accession.sourceAgent.label}`}
            </option>
          ))}
        </select>
      </label>
      {asked !== "" && accessionId === asked ? (
        <p className={styles.help}>{t("admin.accessions.signed_forms.from_its_link")}</p>
      ) : null}
      {register.pages.error === null ? null : (
        <span className={styles.help}>
          {t("admin.accessions.signed_forms.the_accessions_can_t_be")}
        </span>
      )}
      {register.more}
      <div className={styles.actions}>
        <Button
          isDisabled={busy || accessionId === ""}
          onPress={() => void review({ state: "reviewed", accessionId })}
        >
          {t("admin.accessions.signed_forms.mark_reviewed")}
        </Button>
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() => void review({ state: "rejected" })}
        >
          {t("admin.accessions.signed_forms.reject")}
        </Button>
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}

function FileAgain(props: { readonly id: string; readonly onFiled: (filing: Filing) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function file() {
    setBusy(true);
    setProblem(undefined);
    try {
      const reply = await api<{ filing: { fileId: string; created: boolean } }>(
        `/api/deed-submissions/${encodeURIComponent(props.id)}/file`,
        { method: "POST" },
      );
      props.onFiled({ ok: true, fileId: reply.filing.fileId, created: reply.filing.created });
    } catch (error) {
      setProblem(reviewProblem(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="secondary" isDisabled={busy} onPress={() => void file()}>
        {t("admin.accessions.signed_forms.file_the_pdf_on_the")}
      </Button>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </>
  );
}

export function SignedForm() {
  const { submissionId = "" } = useParams();
  const queries = useQueryClient();
  const read = useQuery({
    queryKey: submissionKey(submissionId),
    queryFn: () =>
      api<{ submission: SubmissionView }>(
        `/api/deed-submissions/${encodeURIComponent(submissionId)}`,
      ),
  });
  const [filing, setFiling] = useState<Filing>();
  if (read.error !== null)
    return <Refused title={t("admin.accessions.signed_forms.signed_form")} error={read.error} />;
  if (read.data === undefined) return <Loading />;
  const v = read.data.submission;
  const sections = answeredSections(v);
  const onDone = (next: SubmissionView) => {
    queries.setQueryData(submissionKey(submissionId), { submission: next });
    setFiling(next.filing);
  };
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>
            {v.donorName === ""
              ? t("admin.accessions.signed_forms.signed_form")
              : t("admin.accessions.signed_forms.signed_form_donor_name", {
                  donorName: v.donorName,
                })}
          </h1>
          <p className={frame.lead}>
            {v.template === null
              ? t("admin.accessions.signed_forms.a_deed_of_gift")
              : v.template.title}
            {`, ${t("admin.accessions.signed_forms.signed_signed_at", { signedAt: when(v.signedAt) })} `}
            <StatePill state={v.state} />
          </p>
        </div>
        <TextLink href="/signed-forms">
          {t("admin.accessions.signed_forms.all_signed_forms")}
        </TextLink>
      </div>
      {v.digestMatches ? (
        <a className={records.downloadLink} href={pdfUrl(v.id)} download>
          {t("admin.accessions.signed_forms.download_the_signed_pdf")}
        </a>
      ) : (
        <Note tone="amber" alert>
          {t("admin.accessions.signed_forms.this_record_no_longer_matches")}
        </Note>
      )}
      {filing === undefined ? null : <FilingNote filing={filing} accessionId={v.accessionId} />}
      {v.state === "waiting_review" ? <Review view={v} onDone={onDone} /> : null}
      {v.state === "reviewed" && v.accessionId !== null ? (
        <p>
          <TextLink href={`/accessions/${v.accessionId}`}>
            {t("admin.accessions.signed_forms.open_the_accession")}
          </TextLink>
          {filing?.ok === true ? null : (
            <>
              {" "}
              <FileAgain id={v.id} onFiled={setFiling} />
            </>
          )}
        </p>
      ) : null}
      {sections.map((s, n) => (
        <section key={n} className={styles.panel}>
          <h2 className={styles.panelTitle}>{s.title}</h2>
          <dl className={styles.list}>
            {s.rows.map((r, i) => (
              // By place: two questions of a form may read alike.
              <div key={i} className={styles.listItem}>
                <dt>{r.label}</dt>
                <dd className={styles.answer}>{r.answer === "" ? "—" : r.answer}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <section className={styles.panel} aria-labelledby="proof-title">
        <h2 className={styles.panelTitle} id="proof-title">
          {t("admin.accessions.signed_forms.proof_of_signing")}
        </h2>
        <dl className={styles.list}>
          <div className={styles.listItem}>
            <dt>{t("admin.accessions.signed_forms.agreed_to_sign_electronically")}</dt>
            <dd>{v.consentText}</dd>
          </div>
          <div className={styles.listItem}>
            <dt>{t("admin.accessions.signed_forms.received")}</dt>
            <dd>{when(v.signedAt)}</dd>
          </div>
          <div className={styles.listItem}>
            <dt>{t("admin.accessions.signed_forms.from_address")}</dt>
            <dd>{v.clientAddress ?? t("admin.accessions.signed_forms.not_recorded")}</dd>
          </div>
          <div className={styles.listItem}>
            <dt>{t("admin.accessions.signed_forms.browser")}</dt>
            <dd>{v.userAgent ?? t("admin.accessions.signed_forms.not_recorded")}</dd>
          </div>
          <div className={styles.listItem}>
            <dt>{t("admin.accessions.signed_forms.digest_sha_256")}</dt>
            <dd>
              <code>{v.digest}</code>{" "}
              {v.digestMatches
                ? t("admin.accessions.signed_forms.matches_the_record")
                : t("admin.accessions.signed_forms.doesn_t_match_the_record")}
            </dd>
          </div>
          <div className={styles.listItem}>
            <dt>{t("admin.accessions.signed_forms.form_version")}</dt>
            <dd>{String(v.templateVersion)}</dd>
          </div>
        </dl>
      </section>
    </>
  );
}
