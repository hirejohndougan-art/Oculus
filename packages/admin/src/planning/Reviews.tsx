/**
 * A site's collections reviews (S-633, D-680): each has its method and the
 * criteria records are scored on, a result per record with a recommendation
 * (keep, conserve or deaccession), and overall recommendations. A finished
 * review is a report, kept as it was, that downloads as a spreadsheet file.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { csvCell } from "../accessions/printoutData";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { downloadCsv } from "../inventories/report";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import {
  RECOMMENDATIONS,
  numberOf,
  of,
  reviewBody,
  reviewValues,
  totalOf,
  type Review,
  type ReviewList,
  type ReviewView,
} from "./model";
import { PLANNING_KEY, PlanningForm, Waiting, type FormField } from "./parts";

const enc = encodeURIComponent;
const REVIEWS = "/api/collection-reviews";

const reviewFields = (): FormField[] => [
  { key: "title", label: t("planning.review.name"), max: 200, required: true },
  {
    key: "method",
    label: t("planning.review.method"),
    help: t("planning.review.method_help"),
    max: 5_000,
    multiline: true,
    required: true,
  },
  {
    key: "criteria",
    label: t("planning.review.criteria"),
    help: t("planning.review.criteria_help"),
    max: 3_000,
    multiline: true,
    required: true,
  },
  { key: "startsOn", label: t("planning.starts"), max: 10, required: true },
  {
    key: "recommendations",
    label: t("planning.review.recommendations"),
    max: 5_000,
    multiline: true,
  },
];

const countsOf = (r: Review) =>
  t("planning.review.counts", {
    keep: r.keep,
    conserve: r.conserve,
    deaccession: r.deaccession,
  });

/** A review's results as CSV, CRLF line ends, cells safe in a spreadsheet program. */
export function reviewCsv(view: ReviewView): string {
  const { criteria } = view.review;
  const lines = [
    [
      t("planning.csv.title"),
      t("planning.csv.record"),
      ...criteria.map((c) => `${c.label} (${String(c.max)})`),
      t("planning.review.total"),
      t("planning.review.recommendation"),
      t("planning.csv.note"),
      t("planning.review.reviewed_on"),
      t("planning.csv.by"),
    ],
    ...view.results.map((r) => [
      r.title ?? t("planning.deleted"),
      r.recordId,
      ...r.scores.map(String),
      String(totalOf(r.scores, criteria).got),
      t(`planning.recommend.${r.recommendation}`),
      r.note,
      r.reviewedOn,
      r.recordedBy,
    ]),
  ];
  return lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

function AddResult(props: {
  readonly siteId: string;
  readonly view: ReviewView;
  readonly onSaved: () => void;
}) {
  const { review, today } = props.view;
  const [record, setRecord] = useState<Picked>();
  const [round, setRound] = useState(0);
  const fields: FormField[] = [
    ...review.criteria.map((c, i) => ({
      key: `score${String(i)}`,
      label: t("planning.review.score", { label: c.label, max: c.max }),
      max: 3,
      required: true,
    })),
    {
      key: "recommendation",
      label: t("planning.review.recommendation"),
      help: t("planning.review.recommendation_help"),
      options: RECOMMENDATIONS.map((r) => ({ id: r, label: t(`planning.recommend.${r}`) })),
    },
    { key: "note", label: t("planning.note"), max: 2_000, multiline: true },
    { key: "reviewedOn", label: t("planning.review.reviewed_on"), max: 10, required: true },
  ];
  return (
    <PlanningForm
      key={round}
      title={t("planning.review.add_result")}
      fields={fields}
      start={{ recommendation: "keep", reviewedOn: today }}
      actions={[
        {
          label: t("planning.review.save_result"),
          send: (v) =>
            api(`${REVIEWS}/${enc(review.id)}/results`, {
              method: "POST",
              body: {
                result: {
                  recordId: record?.id ?? "",
                  scores: review.criteria.map((_, i) => numberOf(of(v, `score${String(i)}`))),
                  recommendation: of(v, "recommendation"),
                  note: of(v, "note"),
                  reviewedOn: of(v, "reviewedOn"),
                },
              },
            }),
        },
      ]}
      onDone={() => {
        // The next record starts with an empty form.
        setRecord(undefined);
        setRound(round + 1);
        props.onSaved();
      }}
    >
      <RecordPicker
        label={t("planning.review.record")}
        siteId={props.siteId}
        kinds={["object", "archival_unit"]}
        value={record}
        onChange={setRecord}
      />
    </PlanningForm>
  );
}

/** Changes or finishes a review, from what it said when the form was opened (S-1980). */
function ReviewForm(props: {
  readonly review: Review;
  readonly today: string;
  readonly onDone: () => void;
  readonly onCancel: () => void;
}) {
  const [review] = useState(props.review);
  const save = (finish: boolean) => (v: Readonly<Record<string, string>>) =>
    api(`${REVIEWS}/${enc(review.id)}`, {
      method: "PUT",
      body: { review: reviewBody(v), expectedVersion: review.version, finish },
    });
  return (
    <PlanningForm
      title={t("planning.change_one", { what: review.title })}
      fields={reviewFields()}
      start={reviewValues(review, props.today)}
      actions={[
        { label: t("planning.save"), send: save(false) },
        { label: t("planning.review.finish"), send: save(true) },
      ]}
      onDone={props.onDone}
      onCancel={props.onCancel}
    />
  );
}

function OneReview(props: {
  readonly siteId: string;
  readonly reviewId: string;
  readonly onBack: () => void;
}) {
  const queries = useQueryClient();
  const [changing, setChanging] = useState(false);
  const [saved, setSaved] = useState(false);
  const read = useQuery({
    queryKey: [...PLANNING_KEY, "review", props.reviewId],
    queryFn: () => api<ReviewView>(`${REVIEWS}/${enc(props.reviewId)}`),
  });
  const view = read.data;
  if (view === undefined) return <Waiting error={read.error} />;
  const { review, results } = view;
  const open = view.mayEdit && review.finishedOn === null;
  const onSaved = () => {
    setSaved(true);
    void queries.invalidateQueries({ queryKey: PLANNING_KEY });
  };
  return (
    <>
      <div className={styles.actions}>
        <Button variant="link" onPress={props.onBack}>
          {t("planning.review.back")}
        </Button>
      </div>
      <div aria-live="polite">{saved ? <Note tone="green">{t("planning.saved")}</Note> : null}</div>
      <section className={styles.panel} aria-labelledby="planning-review">
        <h2 id="planning-review" className={styles.sectionTitle}>
          {review.title}
        </h2>
        <p className={styles.meta}>
          {review.finishedOn === null
            ? t("planning.started", { when: review.startsOn })
            : t("planning.finished", { when: review.finishedOn })}
          {" · "}
          {countsOf(review)}
        </p>
        <p style={{ whiteSpace: "pre-line" }}>{review.method}</p>
        <ul aria-label={t("planning.review.criteria")}>
          {review.criteria.map((c) => (
            <li key={c.label}>{t("planning.review.score", { label: c.label, max: c.max })}</li>
          ))}
        </ul>
        {review.recommendations === "" ? null : (
          <p style={{ whiteSpace: "pre-line" }}>
            <strong>{t("planning.review.recommendations")}</strong> {review.recommendations}
          </p>
        )}
        {changing ? (
          // A result saved below leaves this form as it is (S-1986).
          <ReviewForm
            review={review}
            today={view.today}
            onDone={() => {
              setChanging(false);
              onSaved();
            }}
            onCancel={() => {
              setChanging(false);
            }}
          />
        ) : (
          <div className={styles.actions}>
            {open ? (
              <Button
                variant="secondary"
                onPress={() => {
                  setChanging(true);
                }}
              >
                {t("planning.review.change_or_finish")}
              </Button>
            ) : null}
            {results.length === 0 ? null : (
              <Button
                variant="secondary"
                onPress={() => {
                  downloadCsv(reviewCsv(view), `collections-review-${review.startsOn}.csv`);
                }}
              >
                {t("planning.download")}
              </Button>
            )}
          </div>
        )}
      </section>
      {open ? <AddResult siteId={props.siteId} view={view} onSaved={onSaved} /> : null}
      <section className={styles.panel} aria-labelledby="planning-results">
        <h2 id="planning-results" className={styles.sectionTitle}>
          {t("planning.review.results")}
        </h2>
        {results.length === 0 ? (
          <p className={styles.meta}>{t("planning.review.no_results")}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t("planning.csv.title")}</th>
                  <th scope="col">{t("planning.review.total")}</th>
                  <th scope="col">{t("planning.review.recommendation")}</th>
                  <th scope="col">{t("planning.csv.note")}</th>
                  <th scope="col">{t("planning.review.reviewed_on")}</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => {
                  const total = totalOf(r.scores, review.criteria);
                  return (
                    <tr key={r.id}>
                      <td>
                        {r.title === null ? (
                          t("planning.deleted")
                        ) : (
                          <TextLink href={`/sites/${props.siteId}/records/${r.recordId}`}>
                            {r.title}
                          </TextLink>
                        )}
                      </td>
                      <td>{t("planning.review.total_of", total)}</td>
                      <td>{t(`planning.recommend.${r.recommendation}`)}</td>
                      <td>{r.note}</td>
                      <td>{t("planning.by", { when: r.reviewedOn, who: r.recordedBy })}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

export function Reviews(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [opened, setOpened] = useState<string>();
  const list = useQuery({
    queryKey: [...PLANNING_KEY, "reviews", siteId],
    queryFn: () => api<ReviewList>(`${REVIEWS}?siteId=${enc(siteId)}`),
  });
  if (opened !== undefined) {
    return (
      <OneReview
        siteId={siteId}
        reviewId={opened}
        onBack={() => {
          setOpened(undefined);
        }}
      />
    );
  }
  const data = list.data;
  if (data === undefined) return <Waiting error={list.error} />;
  return (
    <>
      <p className={styles.lead}>{t("planning.review.lead")}</p>
      {!data.mayEdit ? null : adding ? (
        <PlanningForm
          title={t("planning.review.add")}
          fields={reviewFields()}
          start={reviewValues(undefined, data.today)}
          actions={[
            {
              label: t("planning.save"),
              send: async (v) => {
                const made = await api<ReviewView>(REVIEWS, {
                  method: "POST",
                  body: { siteId, review: reviewBody(v) },
                });
                setOpened(made.review.id);
              },
            },
          ]}
          onDone={() => {
            setAdding(false);
            void queries.invalidateQueries({ queryKey: PLANNING_KEY });
          }}
          onCancel={() => {
            setAdding(false);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            onPress={() => {
              setAdding(true);
            }}
          >
            {t("planning.review.add")}
          </Button>
        </div>
      )}
      {data.reviews.length === 0 ? (
        <p className={styles.meta}>{t("planning.review.none")}</p>
      ) : (
        <ul className={styles.parts} aria-label={t("planning.tab.reviews")}>
          {data.reviews.map((r) => (
            <li key={r.id}>
              <Button
                variant="link"
                onPress={() => {
                  setOpened(r.id);
                }}
              >
                {r.title}
              </Button>
              <br />
              <span className={styles.meta}>
                {r.finishedOn === null
                  ? t("planning.started", { when: r.startsOn })
                  : t("planning.finished", { when: r.finishedOn })}
                {" · "}
                {countsOf(r)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
