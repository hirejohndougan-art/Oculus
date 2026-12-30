/**
 * Reports shared outside Oculus (T-176b2, D-681), on a record's page and a
 * container's: a link that shows one condition check, treatment or
 * assessment to someone without an account, for up to 30 days. The link is
 * shown once, when it is made; after that only what happened to it (made,
 * opened, its PDF taken, revoked) and a button to revoke it.
 *
 * The server decides who sees and makes links: the panel is left out when
 * it doesn't answer or there is nothing to share. Every value is rendered
 * as text by React. Loaded when shown (lazy.tsx). STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import { ReportReplies } from "./ReportReplies";
import { wordsOf } from "./words";

export type ShareKind = "condition_check" | "treatment" | "assessment";

export interface ReportShare {
  readonly id: string;
  readonly kind: ShareKind;
  readonly reportId: string;
  readonly note: string | null;
  readonly createdByName: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly revokedByName: string | null;
  readonly open: boolean;
  readonly opened: number;
  readonly lastOpenedAt: string | null;
  readonly downloaded: number;
  /** The person with it may send a reply (T-176c). */
  readonly allowReply: boolean;
}
export interface ReportShareList {
  readonly reports: readonly {
    readonly kind: ShareKind;
    readonly reportId: string;
    readonly on: string;
  }[];
  readonly shares: readonly ReportShare[];
  readonly mayShare: boolean;
}

export type ReportShareTarget = { readonly recordId: string } | { readonly locationId: string };

/** The day it was here, not in London (S-1967). */
const day = localDayOf;
const enc = encodeURIComponent;

/** What a link is now, in words. */
export function shareStateWords(s: ReportShare): string {
  if (s.revokedAt !== null) {
    return t("report_share.revoked", { when: day(s.revokedAt), who: s.revokedByName ?? "" });
  }
  return s.open
    ? t("report_share.open_until", { when: day(s.expiresAt) })
    : t("report_share.expired", { when: day(s.expiresAt) });
}

function ShareLine(props: {
  readonly share: ReportShare;
  readonly on: string | undefined;
  readonly mayShare: boolean;
  readonly onRevoke: (share: ReportShare) => Promise<void>;
}) {
  const { share: s } = props;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const name =
    props.on === undefined
      ? t(`report_share.kind.${s.kind}`)
      : t("report_share.report", { kind: t(`report_share.kind.${s.kind}`), on: props.on });
  return (
    <li>
      <p>
        <strong>{name}</strong>
        {s.note === null ? "" : ` · ${s.note}`}
        <br />
        <span className={styles.meta}>
          {[
            shareStateWords(s),
            t("report_share.made", { when: day(s.createdAt), who: s.createdByName }),
            s.lastOpenedAt === null
              ? t("report_share.never_opened")
              : t("report_share.opened", { count: s.opened, when: day(s.lastOpenedAt) }),
            ...(s.downloaded === 0 ? [] : [t("report_share.downloaded")]),
            ...(s.allowReply ? [t("report_share.takes_reply")] : []),
          ].join(" · ")}
        </span>
      </p>
      {props.mayShare && s.open ? (
        <Button
          variant="secondary"
          aria-label={t("report_share.revoke_one", { what: name })}
          onPress={() => {
            setAsking(true);
          }}
        >
          {t("report_share.revoke")}
        </Button>
      ) : null}
      <ConfirmPanel
        isOpen={asking}
        title={t("report_share.revoke_title")}
        confirmLabel={t("report_share.revoke")}
        busy={busy}
        onCancel={() => {
          setAsking(false);
        }}
        onConfirm={() => {
          setBusy(true);
          setProblem(undefined);
          props
            .onRevoke(s)
            .then(() => {
              setAsking(false);
            })
            .catch((error: unknown) => {
              setProblem(wordsOf(error));
            })
            .finally(() => {
              setBusy(false);
            });
        }}
      >
        <p>{t("report_share.revoke_help")}</p>
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </ConfirmPanel>
    </li>
  );
}

function NewLink(props: {
  readonly list: ReportShareList;
  readonly onMade: (path: string) => void;
  readonly onCancel: () => void;
}) {
  const { reports } = props.list;
  const keyOf = (r: { kind: string; reportId: string }) => `${r.kind}:${r.reportId}`;
  const [chosen, setChosen] = useState(reports[0] === undefined ? "" : keyOf(reports[0]));
  const [days, setDays] = useState("14");
  const [note, setNote] = useState("");
  const [allowReply, setAllowReply] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function make() {
    const report = reports.find((r) => keyOf(r) === chosen);
    if (report === undefined) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const made = await api<{ path: string }>("/api/report-shares", {
        method: "POST",
        body: {
          kind: report.kind,
          reportId: report.reportId,
          lifetimeDays: /^\d{1,3}$/.test(days.trim()) ? Number(days.trim()) : days.trim(),
          ...(note.trim() === "" ? {} : { note: note.trim() }),
          ...(allowReply ? { allowReply } : {}),
        },
      });
      props.onMade(made.path);
    } catch (error) {
      setProblem(wordsOf(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("report_share.make")}</legend>
      <p>{t("report_share.shows")}</p>
      <Choice
        label={t("report_share.which")}
        value={chosen}
        options={reports.map((r) => ({
          id: keyOf(r),
          label: t("report_share.report", { kind: t(`report_share.kind.${r.kind}`), on: r.on }),
        }))}
        onChange={setChosen}
      />
      <TextInput
        label={t("report_share.days")}
        value={days}
        onChange={setDays}
        maxLength={3}
        isRequired
      />
      <TextInput
        label={t("report_share.note")}
        help={t("report_share.note_help")}
        value={note}
        onChange={setNote}
        maxLength={200}
      />
      <CheckboxField isSelected={allowReply} onChange={setAllowReply}>
        <CheckboxButton>
          <span aria-hidden="true">{allowReply ? "☑ " : "☐ "}</span>
          {t("report_share.allow_reply")}
        </CheckboxButton>
      </CheckboxField>
      <p className={styles.meta}>{t("report_share.allow_reply_help")}</p>
      <div aria-live="polite">
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </div>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void make()}>
          {t("report_share.make")}
        </Button>
        <Button variant="secondary" onPress={props.onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

export default function ReportShares(props: {
  readonly target: ReportShareTarget;
  /** The record's site and template: a reply's photographs become its pictures (T-176c). */
  readonly siteId?: string;
  readonly templateKey?: string | undefined;
}) {
  const { target } = props;
  const queries = useQueryClient();
  const query =
    "recordId" in target
      ? `recordId=${enc(target.recordId)}`
      : `locationId=${enc(target.locationId)}`;
  const key = ["report-shares", query];
  const [making, setMaking] = useState(false);
  const [link, setLink] = useState<string>();
  const [copied, setCopied] = useState(false);
  const list = useQuery({
    queryKey: key,
    queryFn: () => api<ReportShareList>(`/api/report-shares?${query}`),
  });
  const data = list.data;
  if (
    data === undefined ||
    (data.shares.length === 0 && !(data.mayShare && data.reports.length > 0))
  )
    return null;
  return (
    <RecordPanel
      titleId="report-shares"
      title={t("report_share.title")}
      status={
        data.shares.length === 0
          ? t("records.panel.not_shared")
          : t("records.panel.count", { count: data.shares.length })
      }
    >
      <p className={styles.meta}>{t("report_share.lead")}</p>
      <div aria-live="polite">
        {link === undefined ? null : (
          <>
            <Note tone="green">{t("report_share.ready")}</Note>
            <p style={{ overflowWrap: "anywhere" }}>
              <code>{link}</code>
            </p>
            <Button
              variant="secondary"
              onPress={() => {
                void navigator.clipboard.writeText(link).then(
                  () => {
                    setCopied(true);
                  },
                  () => {
                    // Copying isn't allowed here: the link is there to select.
                    setCopied(false);
                  },
                );
              }}
            >
              {copied ? t("report_share.copied") : t("report_share.copy")}
            </Button>
          </>
        )}
      </div>
      {!data.mayShare || data.reports.length === 0 ? null : making ? (
        <NewLink
          list={data}
          onMade={(path) => {
            setMaking(false);
            setCopied(false);
            // The admin's own address is where links open.
            setLink(`${window.location.origin}${path}`);
            void queries.invalidateQueries({ queryKey: key });
          }}
          onCancel={() => {
            setMaking(false);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setLink(undefined);
              setMaking(true);
            }}
          >
            {t("report_share.start")}
          </Button>
        </div>
      )}
      {data.shares.length === 0 ? null : (
        <ul className={styles.parts} aria-label={t("report_share.links")}>
          {data.shares.map((s) => (
            <ShareLine
              key={s.id}
              share={s}
              on={data.reports.find((r) => r.reportId === s.reportId)?.on}
              mayShare={data.mayShare}
              onRevoke={async (share) => {
                await api(`/api/report-shares/${enc(share.id)}/revoke`, {
                  method: "POST",
                  body: {},
                });
                setLink(undefined);
                await queries.invalidateQueries({ queryKey: key });
              }}
            />
          ))}
        </ul>
      )}
      {data.shares.length === 0 ? null : (
        <ReportReplies
          query={query}
          mayDecide={data.mayShare}
          siteId={props.siteId}
          templateKey={props.templateKey}
        />
      )}
    </RecordPanel>
  );
}
