/**
 * A record's history (T-046, D-082): its versions, newest first, with who
 * (you or someone else), when, what changed and the workflow move; one
 * version's content; two versions compared; and restoring an old version as
 * the record's next one. Restoring asks first, and asks again, naming the
 * fields, when the server says that public values would change
 * (`public_field_restored`): then it sends `confirmMadePublic` with exactly
 * those fields. Only shown to people who may read history (never read-only
 * people or Scanners); the server checks again on every request. Old values
 * are shown as text only. While the organization reviews changes of published
 * records, restoring one is sent for approval instead (S-1685), as an edit is.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, ConfirmPanel } from "./controls";
import {
  ACTION_LABELS,
  differenceLabel,
  issuesIn,
  valueText,
  whenText,
  type Difference,
  type FieldTemplate,
  type StoredRecord,
} from "./model";
import { approvalStepKey, proposalsKey, recordKey, useVersions, versionsKey } from "./queries";
import styles from "./Records.module.css";
import { t } from "../i18n";

interface Props {
  readonly siteId: string;
  readonly recordId: string;
  readonly currentVersion: number;
  readonly template: FieldTemplate | undefined;
  /** The signed-in person (`user:<id>` in a version's actor is "you"). */
  readonly userId: string;
  /** Restoring needs the edit permission too. */
  readonly canRestore: boolean;
  /** Unsaved edits in the form: restoring would lose them, so it waits. */
  readonly dirty: boolean;
  /** A restore was refused because the record changed meanwhile. */
  readonly onConflict: () => void;
  readonly onRestored: (version: number) => void;
}

type Restore =
  | { readonly step: "ask"; readonly version: number }
  | { readonly step: "public"; readonly version: number; readonly keys: readonly string[] };

export function HistoryPanel(props: Props) {
  const queries = useQueryClient();
  const versions = useVersions(props.siteId, props.recordId, props.currentVersion);
  const [shown, setShown] = useState<{ version: number; record: StoredRecord }>();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [differences, setDifferences] = useState<{
    from: number;
    to: number;
    list: readonly Difference[];
  }>();
  const [problem, setProblem] = useState<string>();
  const [restore, setRestore] = useState<Restore>();
  const [busy, setBusy] = useState(false);
  /** The version whose restore was just sent for approval. */
  const [sent, setSent] = useState<number>();

  const label = (name: string) => differenceLabel(name, props.template);
  const who = (actor: string) =>
    actor === `user:${props.userId}`
      ? t("admin.records.history_panel.you")
      : t("admin.records.history_panel.someone_else");
  const base = `/api/records/${encodeURIComponent(props.recordId)}`;

  async function view(version: number) {
    setProblem(undefined);
    try {
      const reply = await api<{ version: { version: number; record: StoredRecord } }>(
        `${base}/versions/${String(version)}`,
        { site: props.siteId },
      );
      setShown({ version, record: reply.version.record });
    } catch (error) {
      setProblem(problemText(error));
    }
  }

  async function compare() {
    setProblem(undefined);
    if (from === "" || to === "") return;
    try {
      const reply = await api<{ from: number; to: number; differences: Difference[] }>(
        `${base}/compare?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
        { site: props.siteId },
      );
      setDifferences({ from: reply.from, to: reply.to, list: reply.differences });
    } catch (error) {
      setProblem(problemText(error));
    }
  }

  async function doRestore(version: number, confirm: readonly string[] | undefined) {
    setBusy(true);
    setProblem(undefined);
    setSent(undefined);
    try {
      const ask = (what: "restore" | "restore-proposals") =>
        api<{ version: number }>(`${base}/versions/${String(version)}/${what}`, {
          method: "POST",
          body: confirm === undefined ? {} : { confirmMadePublic: confirm },
          ifMatch: props.currentVersion,
          site: props.siteId,
        });
      let reply: { readonly version: number };
      try {
        reply = await ask("restore");
      } catch (error) {
        // Changes of this published record are reviewed first (D-140): the
        // same restore waits for approval instead.
        if (!(error instanceof ApiError) || error.code !== "review_required") throw error;
        await ask("restore-proposals");
        setRestore(undefined);
        setSent(version);
        await queries.invalidateQueries({ queryKey: proposalsKey });
        await queries.invalidateQueries({ queryKey: approvalStepKey });
        return;
      }
      setRestore(undefined);
      await queries.invalidateQueries({ queryKey: recordKey(props.recordId) });
      await queries.invalidateQueries({ queryKey: versionsKey(props.recordId) });
      props.onRestored(reply.version);
    } catch (error) {
      const issues = error instanceof ApiError ? issuesIn(error.body) : [];
      const publicKeys = issues
        .filter((i) => i.code === "public_field_restored" && typeof i.path[1] === "string")
        .map((i) => String(i.path[1]));
      if (confirm === undefined && publicKeys.length > 0 && publicKeys.length === issues.length) {
        setRestore({ step: "public", version, keys: publicKeys });
      } else if (error instanceof ApiError && error.status === 412) {
        setRestore(undefined);
        props.onConflict();
      } else {
        setRestore(undefined);
        setProblem(
          issues.length > 0
            ? t("admin.records.history_panel.version_version_can_t_be_restored", {
                version,
                issues: issues.map((i) => i.message).join(" "),
              })
            : problemText(error),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  const list = (versions.data?.pages ?? []).flatMap((page) => [...page.versions].reverse());
  const options = list.map((v) => ({
    id: String(v.version),
    label: t("admin.records.history_panel.version_version", { version: v.version }),
  }));

  return (
    <section className={styles.panel} aria-labelledby="history-title">
      <h2 id="history-title" className={styles.sectionTitle}>
        {t("admin.records.history_panel.history")}
      </h2>
      <p className={styles.meta}>{t("admin.records.history_panel.every_save_and_status_change")}</p>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {sent === undefined ? null : (
        <div role="status">
          <Note tone="green">
            {t("admin.records.history_panel.restore_sent_for_approval", { version: sent })}
          </Note>
        </div>
      )}
      <ConfirmPanel
        key={restore?.step ?? "closed"}
        isOpen={restore !== undefined}
        title={
          restore?.step === "public"
            ? t("admin.records.history_panel.public_values_would_change")
            : t("admin.records.history_panel.restore_version_version", {
                version: String(restore?.version ?? ""),
              })
        }
        confirmLabel={
          restore?.step === "public"
            ? t("admin.records.history_panel.restore_and_confirm_these_values")
            : t("admin.records.history_panel.restore_this_version")
        }
        busy={busy}
        onCancel={() => {
          setRestore(undefined);
        }}
        onConfirm={() => {
          if (restore === undefined) return;
          void doRestore(restore.version, restore.step === "public" ? restore.keys : undefined);
        }}
      >
        {restore?.step === "public" ? (
          <>
            <p>{t("admin.records.history_panel.restoring_would_change_these_fields")}</p>
            <ul>
              {restore.keys.map((k) => (
                <li key={k}>{label(`fields.${k}`)}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>
            {t("admin.records.history_panel.the_record_goes_back_to_how", {
              version: String(restore?.version ?? ""),
            })}
          </p>
        )}
      </ConfirmPanel>
      {versions.isPending ? (
        <p role="status">{t("admin.records.history_panel.loading_the_history")}</p>
      ) : versions.data === undefined ? (
        <Note tone="amber" alert>
          {t("admin.records.history_panel.the_history_couldn_t_be_loaded", {
            problem: problemText(versions.error),
          })}
        </Note>
      ) : (
        <ol
          className={styles.versions}
          aria-label={t("admin.records.history_panel.versions_newest_first")}
        >
          {list.map((v) => (
            <li key={v.version} className={styles.version}>
              <span className={styles.versionTitle}>
                {t("admin.records.history_panel.version_version_what_action", {
                  version: v.version,
                  what:
                    v.version === props.currentVersion
                      ? t("admin.records.history_panel.current")
                      : "",
                  action: ACTION_LABELS[v.action] ?? v.action,
                })}
              </span>
              <span>
                {whenText(v.recordedAt)} · {who(v.actor)}
              </span>
              {v.changedFields.length === 0 ? null : (
                <span>
                  {t("admin.records.history_panel.changed_changed_fields", {
                    changedFields: v.changedFields.map(label).join(", "),
                  })}
                </span>
              )}
              {v.reason === undefined ? null : (
                <span>{t("admin.records.history_panel.reason_reason", { reason: v.reason })}</span>
              )}
              <span className={styles.actions}>
                <Button variant="link" onPress={() => void view(v.version)}>
                  {t("admin.records.history_panel.view_version_version", { version: v.version })}
                </Button>
                {props.canRestore && v.version !== props.currentVersion ? (
                  <Button
                    variant="link"
                    isDisabled={props.dirty}
                    onPress={() => {
                      setRestore({ step: "ask", version: v.version });
                    }}
                  >
                    {t("admin.records.history_panel.restore_version_version_2", {
                      version: v.version,
                    })}
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      )}
      {versions.hasNextPage ? (
        <div>
          <Button
            variant="secondary"
            isDisabled={versions.isFetchingNextPage}
            onPress={() => void versions.fetchNextPage()}
          >
            {t("admin.records.history_panel.show_earlier_versions")}
          </Button>
        </div>
      ) : null}
      {versions.isFetchNextPageError ? (
        <Note tone="amber" alert>
          {t("admin.records.history_panel.the_history_couldn_t_be_loaded", {
            problem: problemText(versions.error),
          })}
        </Note>
      ) : null}
      {props.canRestore && props.dirty ? (
        <p className={styles.meta}>
          {t("admin.records.history_panel.save_or_discard_your_changes")}
        </p>
      ) : null}

      {shown === undefined ? null : (
        <section aria-labelledby="shown-title" className={styles.panel}>
          <h3 id="shown-title" className={styles.sectionTitle}>
            {t("admin.records.history_panel.version_version", { version: shown.version })}
          </h3>
          <dl className={styles.details}>
            <dt>{t("admin.records.history_panel.title")}</dt>
            <dd>{shown.record.title}</dd>
            {Object.entries(shown.record.fields).map(([key, value]) => (
              <div key={key} className={styles.pair}>
                <dt>{label(`fields.${key}`)}</dt>
                <dd>{valueText(value)}</dd>
              </div>
            ))}
          </dl>
          <div>
            <Button
              variant="secondary"
              onPress={() => {
                setShown(undefined);
              }}
            >
              {t("admin.records.history_panel.close_version_version", { version: shown.version })}
            </Button>
          </div>
        </section>
      )}

      {list.length < 2 ? null : (
        <div className={styles.panel}>
          <h3 className={styles.sectionTitle}>
            {t("admin.records.history_panel.compare_two_versions")}
          </h3>
          <Choice
            label={t("admin.records.history_panel.from_version")}
            placeholder={t("admin.records.history_panel.choose_a_version")}
            value={from}
            onChange={setFrom}
            options={options}
          />
          <Choice
            label={t("admin.records.history_panel.to_version")}
            placeholder={t("admin.records.history_panel.choose_a_version")}
            value={to}
            onChange={setTo}
            options={options}
          />
          <div>
            <Button
              variant="secondary"
              isDisabled={from === "" || to === "" || from === to}
              onPress={() => void compare()}
            >
              {t("admin.records.history_panel.compare")}
            </Button>
          </div>
          {differences === undefined ? null : differences.list.length === 0 ? (
            <p role="status">
              {t("admin.records.history_panel.versions_from_and_to_are_the", {
                from: differences.from,
                to: differences.to,
              })}
            </p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <caption>
                  {t("admin.records.history_panel.from_version_from_to_version_to", {
                    from: differences.from,
                    to: differences.to,
                  })}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t("admin.records.history_panel.field")}</th>
                    <th scope="col">{t("admin.records.history_panel.before")}</th>
                    <th scope="col">{t("admin.records.history_panel.after")}</th>
                  </tr>
                </thead>
                <tbody>
                  {differences.list.map((d) => (
                    <tr key={d.name}>
                      <td>{label(d.name)}</td>
                      <td>
                        {d.change === "added"
                          ? t("admin.records.history_panel.none")
                          : valueText(d.before)}
                      </td>
                      <td>
                        {d.change === "removed"
                          ? t("admin.records.history_panel.none")
                          : valueText(d.after)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
