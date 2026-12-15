/**
 * A site's Public submissions (T-088h3a, D-173): what visitors sent through
 * the contact, research request and donation offer forms on the site's
 * pages, for the site's managers and system managers (the server decides:
 * anyone else's list is 404, and the screen says so). Newest first, by
 * status (New, Read, Archived, or all), a page at a time with "Show more";
 * each one's answers shown as plain text under the form's own labels, and
 * marked read, archived or new again. Visitors' personal data: shown here
 * and nowhere else. "Make a draft record" (DraftRecordForm.tsx, T-165b) is
 * built but not on the card yet, so the admin stays within its budget
 * (D-508, S-508).
 */
import { Suspense, lazy, useState } from "react";
import { useParams, useOutletContext } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { useMorePages } from "../shares/paging";
import { ShowMore } from "../shares/ShowMore";
import styles from "./Submissions.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import { t } from "../i18n";

// A research request made into reading-room requests (T-198f): its own chunk, loaded when opened.
const ResearchRequest = lazy(() => import("./ResearchRequest"));

export type SubmissionStatus = "new" | "read" | "archived";

export interface Submission {
  readonly id: string;
  readonly pageId: string;
  readonly kind: string;
  /** Absent when the stored answers no longer pass the server's check. */
  readonly answers?: Readonly<Record<string, string>>;
  readonly receivedAt: string;
  readonly status: SubmissionStatus;
  readonly statusChangedAt: string | null;
}

interface SubmissionPage {
  readonly submissions: readonly Submission[];
  readonly next: string | null;
}

const KIND_LABELS: Readonly<Record<string, string>> = {
  contact: "Contact form",
  research_request: "Research request",
  donation_offer: "Donation offer",
};

/** The forms' own fields (core's FORM_FIELDS), as staff read them. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  message: "Message",
  topic: "What they are researching",
  details: "What they would like to know or see",
  records: "Records or collections they already know of",
  items: "What they would like to offer",
  history: "How they came to have them",
};

/** The fields shown in the card's line under its title, not as paragraphs. */
const CONTACT_FIELDS = new Set(["name", "email", "phone"]);

const FILTERS: readonly { readonly status: SubmissionStatus | "all"; readonly label: string }[] = [
  { status: "new", label: "New" },
  { status: "read", label: "Read" },
  { status: "archived", label: "Archived" },
  { status: "all", label: "All" },
];

const LIMIT = 25;

function submissionsPath(siteId: string, status: SubmissionStatus | "all", before?: string) {
  const query = new URLSearchParams({ limit: String(LIMIT) });
  if (status !== "all") query.set("status", status);
  if (before !== undefined) query.set("before", before);
  return `/api/sites/${encodeURIComponent(siteId)}/submissions?${query.toString()}`;
}

export function submissionsKey(siteId: string, status: string) {
  return ["site", siteId, "submissions", status] as const;
}

/** "30 Nov 2026, 10:05": when it arrived, in the browser's own time. */
function whenText(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Sites › Public submissions. */
export function SiteSubmissions() {
  const { me } = useOutletContext<FrameContext>();
  const { siteId = "" } = useParams();
  const site = me.sites.find((s) => s.siteId === siteId);
  const [status, setStatus] = useState<SubmissionStatus | "all">("new");
  // What the last button did, said here: the card may leave the list.
  const [announced, setAnnounced] = useState<string>();
  const list = useQuery({
    queryKey: submissionsKey(siteId, status),
    queryFn: () => api<SubmissionPage>(submissionsPath(siteId, status)),
  });
  const first =
    list.data === undefined ? undefined : { shares: list.data.submissions, next: list.data.next };
  const pages = useMorePages(first, list.dataUpdatedAt, async (before) => {
    const page = await api<SubmissionPage>(submissionsPath(siteId, status, before));
    return { shares: page.submissions, next: page.next };
  });
  const heading = (
    <div>
      <h1 className={records.pageTitle}>
        Public submissions{site === undefined ? "" : `: ${site.siteName}`}
      </h1>
      <p className={records.lead}>
        What visitors sent through the forms on this site&apos;s pages. Their names, addresses and
        messages are personal: they are shown only here, to the site&apos;s managers.
      </p>
    </div>
  );
  if (list.error instanceof ApiError && list.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">
          Only this site&apos;s managers and system managers can read its submissions.
        </Note>
      </>
    );
  }
  return (
    <>
      {heading}
      <div role="group" aria-label="Which submissions">
        <ul className={styles.filters}>
          {FILTERS.map((f) => (
            <li key={f.status}>
              <button
                type="button"
                className={styles.filter}
                aria-pressed={status === f.status}
                onClick={() => {
                  setStatus(f.status);
                  setAnnounced(undefined);
                }}
              >
                {f.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div aria-live="polite">
        {announced === undefined ? null : <Note tone="green">{announced}</Note>}
      </div>
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">Loading…</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : pages.rows.length === 0 ? (
        <>
          <EmptyPicture icons={["mailbox", "envelope", "postcard"]} />
          <p className={records.meta}>
            {status === "new"
              ? "Nothing new. Submissions arrive here when visitors send a form."
              : "None here."}
          </p>
        </>
      ) : (
        <>
          <ul className={styles.list}>
            {pages.rows.map((s) => (
              <SubmissionCard key={s.id} siteId={siteId} submission={s} onDone={setAnnounced} />
            ))}
          </ul>
          <ShowMore pages={pages} what="submissions" />
        </>
      )}
    </>
  );
}

function SubmissionCard(props: {
  readonly siteId: string;
  readonly submission: Submission;
  readonly onDone: (text: string | undefined) => void;
}) {
  const { siteId, submission } = props;
  const queries = useQueryClient();
  const setDone = props.onDone;
  const mark = useMutation({
    mutationFn: (status: SubmissionStatus) =>
      api<{ submission: Submission }>(
        `/api/sites/${encodeURIComponent(siteId)}/submissions/${encodeURIComponent(submission.id)}/status`,
        { method: "PUT", body: { status } },
      ),
    onSuccess: async (reply) => {
      const words: Record<SubmissionStatus, string> = {
        new: "Marked as new.",
        read: "Marked as read.",
        archived: "Archived.",
      };
      setDone(
        `${KIND_LABELS[submission.kind] ?? "Form"} from ${submission.answers?.name ?? "a visitor"}: ${words[reply.submission.status]}`,
      );
      await queries.invalidateQueries({ queryKey: ["site", siteId, "submissions"] });
    },
  });
  const answers = submission.answers;
  const [toReadingRoom, setToReadingRoom] = useState(false);
  const title = KIND_LABELS[submission.kind] ?? "Form";
  const titleId = `submission-${submission.id}`;
  return (
    <li className={records.panel} aria-labelledby={titleId}>
      <h2 id={titleId} className={records.sectionTitle}>
        {title}
        {submission.status === "new" ? <span className={styles.newMark}> New</span> : null}
      </h2>
      <p className={records.meta}>Received {whenText(submission.receivedAt)}</p>
      {answers === undefined ? (
        <Note tone="amber">
          This submission can&apos;t be shown: what was stored no longer passes the check.
        </Note>
      ) : (
        <dl className={styles.answers}>
          {["name", "email", "phone"].map((key) =>
            answers[key] === undefined ? null : (
              <div key={key} className={styles.answer}>
                <dt>{key === "name" ? "Name" : key === "email" ? "Email" : "Phone"}</dt>
                <dd>{answers[key]}</dd>
              </div>
            ),
          )}
          {Object.entries(answers)
            .filter(([key]) => !CONTACT_FIELDS.has(key))
            .map(([key, value]) => (
              <div key={key} className={styles.answer}>
                <dt>{FIELD_LABELS[key] ?? key}</dt>
                <dd className={styles.text}>{value}</dd>
              </div>
            ))}
        </dl>
      )}
      <div className={settings.row}>
        {submission.status !== "read" ? (
          <Button
            variant="secondary"
            isDisabled={mark.isPending}
            onPress={() => {
              setDone(undefined);
              mark.mutate("read");
            }}
          >
            Mark as read
          </Button>
        ) : null}
        {submission.status !== "archived" ? (
          <Button
            variant="secondary"
            isDisabled={mark.isPending}
            onPress={() => {
              setDone(undefined);
              mark.mutate("archived");
            }}
          >
            Archive
          </Button>
        ) : null}
        {submission.status !== "new" ? (
          <Button
            variant="secondary"
            isDisabled={mark.isPending}
            onPress={() => {
              setDone(undefined);
              mark.mutate("new");
            }}
          >
            Mark as new
          </Button>
        ) : null}
        {submission.kind === "research_request" && answers !== undefined && !toReadingRoom ? (
          <Button
            variant="secondary"
            onPress={() => {
              setDone(undefined);
              setToReadingRoom(true);
            }}
          >
            {t("research_request.open")}
          </Button>
        ) : null}
      </div>
      <Problems error={mark.error} />
      {toReadingRoom && answers !== undefined ? (
        <Suspense fallback={null}>
          <ResearchRequest
            siteId={siteId}
            submissionId={submission.id}
            receivedAt={submission.receivedAt}
            answers={answers}
            onDone={(text) => {
              setToReadingRoom(false);
              setDone(text);
            }}
          />
        </Suspense>
      ) : null}
    </li>
  );
}
