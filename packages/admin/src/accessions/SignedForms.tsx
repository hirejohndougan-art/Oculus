/**
 * Signed deed forms (T-067f3, on T-067f2's routes, D-157; under accessions/ beside Deeds and Donors): the forms donors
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
import { Refused } from "./Refused";
import {
  STATE_LABELS,
  answeredSections,
  filingProblem,
  type Filing,
  type SubmissionState,
  type SubmissionSummary,
  type SubmissionView,
} from "./signed-forms";
import styles from "./DonorForms.module.css";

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
  if (list.error !== null) return <Refused title="Signed forms" error={list.error} />;
  if (list.data === undefined) return <p role="status">Loading…</p>;
  const all = list.data.submissions;
  const waiting = all.filter((s) => s.state === "waiting_review");
  const done = all.filter((s) => s.state !== "waiting_review");
  const table = (rows: readonly SubmissionSummary[], caption: string) => (
    <table className={styles.table}>
      <caption className={styles.muted}>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Donor</th>
          <th scope="col">Signed</th>
          <th scope="col">State</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id}>
            <td>
              <TextLink href={`/signed-forms/${s.id}`}>
                {s.donorName === "" ? "(no name given)" : s.donorName}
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
          <h1 className={frame.pageTitle}>Signed forms</h1>
          <p className={frame.lead}>
            Deeds of gift donors signed online. Review each one with the accession it belongs to;
            its signed PDF is then kept with that accession.
          </p>
        </div>
      </div>
      {waiting.length === 0 ? (
        <Note tone="green">No signed forms are waiting for review.</Note>
      ) : (
        <>
          <Note tone="amber">
            {waiting.length === 1
              ? "1 signed form is waiting for review."
              : `${String(waiting.length)} signed forms are waiting for review.`}
          </Note>
          {table(waiting, "Waiting for review")}
        </>
      )}
      {done.length === 0 ? null : table(done, "Reviewed or rejected")}
    </>
  );
}

/** Plain words for a review or filing refused by the server. */
function reviewProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "already_reviewed":
      return "Someone has reviewed this form already. Reload it to see what they decided.";
    case "not_permitted":
      return "Reviewing signed forms is for people with the Donor relations role, and for managers.";
    case "not_found":
      return "This form no longer exists, or you can't see it.";
    case "invalid":
      return "Choose one of the organization's accessions.";
    case "not_reviewed":
      return "Only a form reviewed with an accession is filed on it.";
    default:
      return filingProblem(error.code);
  }
}

function FilingNote(props: { readonly filing: Filing; readonly accessionId: string | null }) {
  if (props.filing.ok) {
    return (
      <Note tone="green">
        {props.filing.created
          ? "The signed PDF is now kept with the accession."
          : "The signed PDF was already kept with the accession."}
        {props.accessionId === null ? null : (
          <>
            {" "}
            <TextLink href={`/accessions/${props.accessionId}`}>Open the accession</TextLink>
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
  // The accessions loaded so far (the register a page at a time, T-073b).
  const { pages, rows: accessions } = useAccessionRows();
  const queries = useQueryClient();
  const [accessionId, setAccessionId] = useState("");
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

  return (
    <section className={styles.panel} aria-labelledby="review-title">
      <h2 className={styles.panelTitle} id="review-title">
        Review
      </h2>
      <p className={styles.help}>
        Check the answers and the signature, then choose the accession these materials came in with.
        A review is final.
      </p>
      <label className={styles.label}>
        Accession
        <select
          className={styles.select}
          name="accessionId"
          value={accessionId}
          onChange={(event) => {
            setAccessionId(event.target.value);
          }}
        >
          <option value="">Choose an accession</option>
          {accessions.map((v) => (
            <option key={v.accession.id} value={v.accession.id}>
              {`${v.accession.number.value}: ${v.accession.sourceAgent.label}`}
            </option>
          ))}
        </select>
      </label>
      {pages.error === null ? null : (
        <span className={styles.help}>The accessions can&apos;t be listed right now.</span>
      )}
      <div className={styles.actions}>
        <Button
          isDisabled={busy || accessionId === ""}
          onPress={() => void review({ state: "reviewed", accessionId })}
        >
          Mark reviewed
        </Button>
        <Button
          variant="secondary"
          isDisabled={busy}
          onPress={() => void review({ state: "rejected" })}
        >
          Reject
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
        File the PDF on the accession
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
  if (read.error !== null) return <Refused title="Signed form" error={read.error} />;
  if (read.data === undefined) return <p role="status">Loading…</p>;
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
            {v.donorName === "" ? "Signed form" : `Signed form: ${v.donorName}`}
          </h1>
          <p className={frame.lead}>
            {v.template === null ? "A deed of gift" : v.template.title}
            {`, signed ${when(v.signedAt)}. `}
            <StatePill state={v.state} />
          </p>
        </div>
        <TextLink href="/signed-forms">All signed forms</TextLink>
      </div>
      {v.digestMatches ? (
        <a className={records.downloadLink} href={pdfUrl(v.id)} download>
          Download the signed PDF
        </a>
      ) : (
        <Note tone="amber" alert>
          This record no longer matches what the donor signed: it was changed after signing. No copy
          is made of it. Tell whoever runs the server.
        </Note>
      )}
      {filing === undefined ? null : <FilingNote filing={filing} accessionId={v.accessionId} />}
      {v.state === "waiting_review" ? <Review view={v} onDone={onDone} /> : null}
      {v.state === "reviewed" && v.accessionId !== null ? (
        <p>
          <TextLink href={`/accessions/${v.accessionId}`}>Open the accession</TextLink>
          {filing?.ok === true ? null : (
            <>
              {" "}
              <FileAgain id={v.id} onFiled={setFiling} />
            </>
          )}
        </p>
      ) : null}
      {sections.map((s) => (
        <section key={s.title} className={styles.panel}>
          <h2 className={styles.panelTitle}>{s.title}</h2>
          <dl className={styles.list}>
            {s.rows.map((r) => (
              <div key={r.label} className={styles.listItem}>
                <dt>{r.label}</dt>
                <dd className={styles.answer}>{r.answer === "" ? "—" : r.answer}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <section className={styles.panel} aria-labelledby="proof-title">
        <h2 className={styles.panelTitle} id="proof-title">
          Proof of signing
        </h2>
        <dl className={styles.list}>
          <div className={styles.listItem}>
            <dt>Agreed to sign electronically</dt>
            <dd>{v.consentText}</dd>
          </div>
          <div className={styles.listItem}>
            <dt>Received</dt>
            <dd>{when(v.signedAt)}</dd>
          </div>
          <div className={styles.listItem}>
            <dt>From address</dt>
            <dd>{v.clientAddress ?? "Not recorded"}</dd>
          </div>
          <div className={styles.listItem}>
            <dt>Browser</dt>
            <dd>{v.userAgent ?? "Not recorded"}</dd>
          </div>
          <div className={styles.listItem}>
            <dt>Digest (SHA-256)</dt>
            <dd>
              <code>{v.digest}</code>{" "}
              {v.digestMatches ? "Matches the record." : "Doesn't match the record."}
            </dd>
          </div>
          <div className={styles.listItem}>
            <dt>Form version</dt>
            <dd>{String(v.templateVersion)}</dd>
          </div>
        </dl>
      </section>
    </>
  );
}
