/**
 * A site's Public submissions (T-088h3a, D-173): what visitors sent through
 * the contact, research request and donation offer forms on the site's
 * pages, for the site's managers and system managers (the server decides:
 * anyone else's list is 404, and the screen says so). Newest first, by
 * status (New, Read, Archived, or all), a page at a time with "Show more";
 * each one's answers shown as plain text under the form's own labels, and
 * marked read, archived or new again. Visitors' personal data: shown here
 * and nowhere else. A draft record is made from one on its card
 * (DraftRecordForm.tsx, T-165b), loaded when shown, outside the admin's
 * first load (S-508 on S-546). A research request can be booked as a visit
 * in Use of collections (uses/BookVisit.tsx, S-616), loaded when opened.
 */
import { Suspense, useState } from "react";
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
import { lazyPart } from "../lazyScreen";

// A research request made into reading-room requests (T-198f): its own chunk, loaded when opened.
const ResearchRequest = lazyPart(() => import("./ResearchRequest"));

// A research request booked as a visit in Use of collections (S-616): its own chunk, loaded when opened.
const BookVisit = lazyPart(() => import("../uses/BookVisit"));

const DraftRecordForm = lazyPart(() =>
  import("./DraftRecordForm").then((m) => ({ default: m.DraftRecordForm })),
);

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
  /** Whether a record was made from it (in a list, S-1756). */
  readonly hasRecords?: boolean;
}

interface SubmissionPage {
  readonly submissions: readonly Submission[];
  readonly next: string | null;
}

const KIND_LABELS: Readonly<Record<string, string>> = {
  get contact() {
    return t("admin.submissions.submissions.contact_form");
  },
  get research_request() {
    return t("admin.submissions.submissions.research_request");
  },
  get donation_offer() {
    return t("admin.submissions.submissions.donation_offer");
  },
};

/** The forms' own fields (core's FORM_FIELDS), as staff read them. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  get message() {
    return t("admin.submissions.submissions.message");
  },
  get topic() {
    return t("admin.submissions.submissions.what_they_are_researching");
  },
  get details() {
    return t("admin.submissions.submissions.what_they_would_like_to_know");
  },
  get records() {
    return t("admin.submissions.submissions.records_or_collections_they_already_know");
  },
  get items() {
    return t("admin.submissions.submissions.what_they_would_like_to_offer");
  },
  get history() {
    return t("admin.submissions.submissions.how_they_came_to_have_them");
  },
};

/** The fields shown in the card's line under its title, not as paragraphs. */
const CONTACT_FIELDS = new Set(["name", "email", "phone"]);

const FILTERS: readonly { readonly status: SubmissionStatus | "all"; readonly label: string }[] = [
  {
    status: "new",
    get label() {
      return t("admin.submissions.submissions.new");
    },
  },
  {
    status: "read",
    get label() {
      return t("admin.submissions.submissions.read");
    },
  },
  {
    status: "archived",
    get label() {
      return t("admin.submissions.submissions.archived");
    },
  },
  {
    status: "all",
    get label() {
      return t("admin.submissions.submissions.all");
    },
  },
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
        {t("admin.submissions.submissions.public_submissions_what", {
          what: site === undefined ? "" : `: ${site.siteName}`,
        })}
      </h1>
      <p className={records.lead}>
        {t("admin.submissions.submissions.what_visitors_sent_through_the")}
      </p>
    </div>
  );
  if (list.error instanceof ApiError && list.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">{t("admin.submissions.submissions.only_this_site_s_managers")}</Note>
      </>
    );
  }
  return (
    <>
      {heading}
      <div role="group" aria-label={t("admin.submissions.submissions.which_submissions")}>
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
          <p role="status">{t("admin.submissions.submissions.loading")}</p>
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
              ? t("admin.submissions.submissions.nothing_new_submissions_arrive_here")
              : t("admin.submissions.submissions.none_here")}
          </p>
        </>
      ) : (
        <>
          <ul className={styles.list}>
            {pages.rows.map((s) => (
              <SubmissionCard key={s.id} siteId={siteId} submission={s} onDone={setAnnounced} />
            ))}
          </ul>
          <ShowMore pages={pages} what={t("admin.submissions.submissions.what")} />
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
        new: t("admin.submissions.submissions.marked_as_new"),
        read: t("admin.submissions.submissions.marked_as_read"),
        archived: t("admin.submissions.submissions.archived_2"),
      };
      setDone(
        t("admin.submissions.submissions.kind_from_answers_status", {
          kind: KIND_LABELS[submission.kind] ?? t("admin.submissions.submissions.form"),
          answers: submission.answers?.name ?? t("admin.submissions.submissions.a_visitor"),
          status: words[reply.submission.status],
        }),
      );
      await queries.invalidateQueries({ queryKey: ["site", siteId, "submissions"] });
    },
  });
  const answers = submission.answers;
  const [toReadingRoom, setToReadingRoom] = useState(false);
  const [booking, setBooking] = useState(false);
  const title = KIND_LABELS[submission.kind] ?? t("admin.submissions.submissions.form");
  const titleId = `submission-${submission.id}`;
  return (
    <li className={records.panel} aria-labelledby={titleId}>
      <h2 id={titleId} className={records.sectionTitle}>
        {title}
        {submission.status === "new" ? (
          <span className={styles.newMark}> {t("admin.submissions.submissions.new")}</span>
        ) : null}
      </h2>
      <p className={records.meta}>
        {t("admin.submissions.submissions.received_received_at", {
          receivedAt: whenText(submission.receivedAt),
        })}
      </p>
      {answers === undefined ? (
        <Note tone="amber">{t("admin.submissions.submissions.this_submission_can_t_be")}</Note>
      ) : (
        <dl className={styles.answers}>
          {["name", "email", "phone"].map((key) =>
            answers[key] === undefined ? null : (
              <div key={key} className={styles.answer}>
                <dt>
                  {key === "name"
                    ? t("admin.submissions.submissions.name")
                    : key === "email"
                      ? t("admin.submissions.submissions.email")
                      : t("admin.submissions.submissions.phone")}
                </dt>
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
            {t("admin.submissions.submissions.mark_as_read")}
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
            {t("admin.submissions.submissions.archive")}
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
            {t("admin.submissions.submissions.mark_as_new")}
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
        {submission.kind === "research_request" && answers !== undefined && !booking ? (
          <Button
            variant="secondary"
            onPress={() => {
              setDone(undefined);
              setBooking(true);
            }}
          >
            {t("admin.uses.book.open")}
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
      {booking ? (
        <Suspense fallback={null}>
          <BookVisit
            siteId={siteId}
            submissionId={submission.id}
            onDone={(text) => {
              setBooking(false);
              setDone(text);
            }}
          />
        </Suspense>
      ) : null}
      {/* A draft record from it (T-165b, D-505). */}
      {answers === undefined ? null : (
        <Suspense fallback={null}>
          <DraftRecordForm
            siteId={siteId}
            submissionId={submission.id}
            answers={answers}
            {...(submission.hasRecords === undefined ? {} : { hasRecords: submission.hasRecords })}
            labelOf={(key) =>
              key === "name"
                ? t("admin.submissions.submissions.name")
                : key === "email"
                  ? t("admin.submissions.submissions.email")
                  : key === "phone"
                    ? t("admin.submissions.submissions.phone")
                    : (FIELD_LABELS[key] ?? key)
            }
          />
        </Suspense>
      )}
    </li>
  );
}
