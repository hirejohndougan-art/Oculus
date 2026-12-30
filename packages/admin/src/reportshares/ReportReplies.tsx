/**
 * What people sent back through a shared report's link (T-176c, D-682):
 * their recommendations and photographs, waiting for staff to add them to
 * the record or dismiss them. Part of ReportShares. Every value is rendered
 * as text by React; a photograph shows only once its virus scan allows it.
 * STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { scanTemplateFor } from "../records/ItemFiles";
import styles from "../records/Records.module.css";
import { Choice, ConfirmPanel } from "../records/controls";
import { useTemplates } from "../records/queries";
import { wordsOf } from "./words";

export interface ReportReply {
  readonly id: string;
  readonly kind: "condition_check" | "treatment" | "assessment";
  readonly senderName: string;
  readonly recommendations: string;
  readonly receivedAt: string;
  readonly state: "waiting" | "accepted" | "dismissed";
  readonly decidedByName: string | null;
  readonly decidedAt: string | null;
  readonly becameKind: "condition_check" | "treatment" | "assessment" | null;
  readonly files: readonly {
    readonly position: number;
    readonly name: string;
    readonly scan: string;
  }[];
}

const CONDITIONS = ["good", "fair", "needs_conservation"] as const;
/** The day it was here, not in London (S-1967). */
const day = (at: string | null) => (at === null ? "" : localDayOf(at));
const enc = encodeURIComponent;

/** What became of a reply, in words. */
function outcomeWords(r: ReportReply): string {
  const by = { when: day(r.decidedAt), who: r.decidedByName ?? "" };
  if (r.state === "waiting") return t("report_reply.waiting");
  return r.becameKind === null
    ? t("report_reply.dismissed", by)
    : t(`report_reply.became.${r.becameKind}`, by);
}

function ReplyLine(props: {
  readonly reply: ReportReply;
  readonly mayDecide: boolean;
  readonly template: string | undefined;
  readonly onDecided: () => Promise<void>;
}) {
  const { reply: r } = props;
  const [asking, setAsking] = useState<"accept" | "dismiss">();
  const [condition, setCondition] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const url = `/api/report-replies/${enc(r.id)}`;
  async function decide(what: "accept" | "dismiss") {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`${url}/${what}`, {
        method: "POST",
        body:
          what === "dismiss"
            ? {}
            : {
                ...(condition === "" ? {} : { condition }),
                ...(r.files.length === 0 || props.template === undefined
                  ? {}
                  : { photoTemplateKey: props.template }),
              },
      });
      setAsking(undefined);
      await props.onDecided();
    } catch (error) {
      setProblem(wordsOf(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <li>
      <p>
        <strong>{r.senderName}</strong>
        <br />
        <span className={styles.meta}>
          {[t("report_reply.sent", { when: day(r.receivedAt) }), outcomeWords(r)].join(" · ")}
        </span>
      </p>
      <p style={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{r.recommendations}</p>
      {r.files.map((f) =>
        !["infected", "pending", "failed"].includes(f.scan) ? (
          <p key={f.position}>
            <img
              src={`${url}/photos/${String(f.position)}`}
              alt={f.name}
              loading="lazy"
              style={{ maxWidth: "min(100%, 20rem)", height: "auto" }}
            />
          </p>
        ) : (
          <p key={f.position} className={styles.meta}>
            {t(f.scan === "infected" ? "report_reply.infected" : "report_reply.scanning", {
              name: f.name,
            })}
          </p>
        ),
      )}
      {!props.mayDecide || r.state !== "waiting" ? null : (
        <div className={styles.actions}>
          <Button
            aria-label={t("report_reply.accept_one", { who: r.senderName })}
            onPress={() => {
              setAsking("accept");
            }}
          >
            {t("report_reply.accept")}
          </Button>
          <Button
            variant="secondary"
            aria-label={t("report_reply.dismiss_one", { who: r.senderName })}
            onPress={() => {
              setAsking("dismiss");
            }}
          >
            {t("report_reply.dismiss")}
          </Button>
        </div>
      )}
      <ConfirmPanel
        isOpen={asking !== undefined}
        title={t(asking === "dismiss" ? "report_reply.dismiss_title" : "report_reply.accept_title")}
        confirmLabel={t(asking === "dismiss" ? "report_reply.dismiss" : "report_reply.accept")}
        busy={busy}
        onCancel={() => {
          setAsking(undefined);
          setProblem(undefined);
        }}
        onConfirm={() => {
          if (asking !== undefined) void decide(asking);
        }}
      >
        <p>
          {asking === "dismiss"
            ? t("report_reply.dismiss_help")
            : t(`report_reply.accept_help.${r.kind}`)}
        </p>
        {asking !== "accept" || r.files.length === 0 ? null : (
          <p>{t("report_reply.accept_photos", { count: r.files.length })}</p>
        )}
        {asking !== "accept" || r.kind !== "condition_check" ? null : (
          <Choice
            label={t("report_reply.condition")}
            value={condition}
            options={CONDITIONS.map((id) => ({ id, label: t(`report_reply.condition.${id}`) }))}
            onChange={setCondition}
          />
        )}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </ConfirmPanel>
    </li>
  );
}

export function ReportReplies(props: {
  /** `recordId=…` or `locationId=…`, as the server takes it. */
  readonly query: string;
  readonly mayDecide: boolean;
  /** The record's site and template, for its photographs' records; a container has none. */
  readonly siteId?: string | undefined;
  readonly templateKey?: string | undefined;
}) {
  const queries = useQueryClient();
  const templates = useTemplates(props.siteId ?? "");
  const list = useQuery({
    queryKey: ["report-replies", props.query],
    queryFn: () => api<{ replies: readonly ReportReply[] }>(`/api/report-replies?${props.query}`),
  });
  const replies = list.data?.replies ?? [];
  if (replies.length === 0) return null;
  return (
    <>
      <h3 id="report-replies">{t("report_reply.title")}</h3>
      <ul className={styles.parts} aria-labelledby="report-replies">
        {replies.map((r) => (
          <ReplyLine
            key={r.id}
            reply={r}
            mayDecide={props.mayDecide}
            template={scanTemplateFor(templates.data ?? [], props.templateKey)}
            // The record's treatments, checks, assessments and pictures may all have changed.
            onDecided={() => queries.invalidateQueries()}
          />
        ))}
      </ul>
    </>
  );
}
