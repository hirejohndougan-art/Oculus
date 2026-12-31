/**
 * Settings › Off-site copies (S-594, D-781; system managers): the
 * organization's own S3-compatible storage (Backblaze B2, Wasabi, Amazon S3
 * and the like) its files are copied to, off until turned on. It shows what
 * is there, what waits, and what the storage last answered; and it is the
 * only place copies kept only there are deleted, by a person's choice. The
 * secret is never shown again, only its last four characters. The server
 * decides everything. Fetched when opened (OffsiteLazy).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import ui from "../components/ui.module.css";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import styles from "../people/People.module.css";
import { ConfirmPanel } from "../records/controls";

export const OFFSITE_KEY = ["system", "preservation", "offsite"] as const;

interface Settings {
  readonly enabled: boolean;
  readonly address: string;
  readonly region: string;
  readonly keyId: string;
  readonly secretHint: string;
  readonly bags: boolean;
  readonly version: number;
}

interface Listed {
  readonly key: string;
  readonly kind: "file" | "bag";
  readonly name: string | null;
  readonly bytes: number;
  readonly copiedAt: string | null;
  readonly failure: string | null;
  readonly removalAsked: boolean;
}

export interface OffsiteView {
  readonly settings: Settings;
  readonly state: {
    readonly reachedAt: string | null;
    readonly problem: string | null;
    readonly problemSince: string | null;
  };
  readonly summary: {
    readonly copied: number;
    readonly copiedBytes: number;
    readonly waiting: number;
    readonly waitingBytes: number;
    readonly failing: number;
    readonly heldBack: number;
    readonly onlyOffsite: number;
    readonly onlyOffsiteBytes: number;
    readonly lastCopiedAt: string | null;
  } | null;
  readonly files: readonly Listed[];
  readonly bags: readonly Listed[];
  readonly failing: readonly Listed[];
}

function size(bytes: number): string {
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

type Field = "address" | "region" | "keyId" | "secret";
const FIELDS: readonly { readonly name: Field; readonly label: string; readonly help: string }[] = [
  { name: "address", label: "offsite.address", help: "offsite.address_help" },
  { name: "region", label: "offsite.region", help: "offsite.region_help" },
  { name: "keyId", label: "offsite.key_id", help: "offsite.key_id_help" },
  { name: "secret", label: "offsite.secret", help: "offsite.secret_help" },
];

/** What is asked before copies are deleted: one of them, or every file kept only there. */
type Asking = { readonly what: "files" } | { readonly what: "one"; readonly copy: Listed };

export function Offsite() {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("offsite.reauth"));
  const [edits, setEdits] = useState<Partial<Record<Field, string>>>({});
  const [enabled, setEnabled] = useState<boolean>();
  const [bags, setBags] = useState<boolean>();
  const [takeOver, setTakeOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [done, setDone] = useState<string>();
  const [asking, setAsking] = useState<Asking>();
  const view = useQuery({
    queryKey: OFFSITE_KEY,
    queryFn: () => api<OffsiteView>("/api/system/preservation/offsite"),
    retry: false,
  });

  const title = <SettingsTitle className={styles.panelTitle}>{t("offsite.title")}</SettingsTitle>;
  if (view.error instanceof ApiError && view.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("offsite.not_permitted")}</Note>
      </>
    );
  }
  if (view.error !== null) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {t("offsite.unreadable", { problem: problemText(view.error) })}
        </Note>
      </>
    );
  }
  const v = view.data;
  if (v === undefined) {
    return (
      <>
        {title}
        <p className={styles.muted} role="status">
          {t("common.loading")}
        </p>
      </>
    );
  }
  const s = v.settings;
  const on = enabled ?? s.enabled;
  const withBags = bags ?? s.bags;
  const value = (name: Field): string => edits[name] ?? (name === "secret" ? "" : s[name]);

  async function run(work: () => Promise<string>) {
    setBusy(true);
    setProblem(undefined);
    setDone(undefined);
    try {
      await reauth.run(async () => {
        try {
          setDone(await work());
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(
            error instanceof ApiError && error.code === "two_step_required"
              ? t("offsite.two_step")
              : error instanceof ApiError && error.code === "conflict"
                ? t("offsite.conflict")
                : problemText(error),
          );
        } finally {
          await queries.invalidateQueries({ queryKey: OFFSITE_KEY });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const secret = value("secret").trim();
    const body = {
      enabled: on,
      address: value("address").trim(),
      region: value("region").trim(),
      keyId: value("keyId").trim(),
      // A secret left empty keeps the one saved.
      ...(secret === "" ? {} : { secret }),
      bags: withBags,
      ...(takeOver ? { takeOver } : {}),
      version: s.version,
    };
    void run(async () => {
      await api("/api/system/preservation/offsite/settings", { method: "PUT", body });
      setEdits({});
      setEnabled(undefined);
      setBags(undefined);
      setTakeOver(false);
      return t(body.enabled ? "offsite.saved_on" : "offsite.saved_off");
    });
  }

  function check() {
    void run(async () => {
      const found = await api<{ problem: string | null }>(
        "/api/system/preservation/offsite/check",
        { body: {} },
      );
      if (found.problem === null) return t("offsite.check_ok");
      setProblem(
        t("offsite.check_problem", { problem: t("offsite.problem", { problem: found.problem }) }),
      );
      return "";
    });
  }

  function remove(what: Asking) {
    const copies = what.what === "files" ? "files" : [what.copy.key];
    void run(async () => {
      const { asked } = await api<{ asked: number }>("/api/system/preservation/offsite/removals", {
        body: { copies },
      });
      return t("offsite.removal_asked", { count: asked });
    });
  }

  const nameOf = (copy: Listed): string => copy.name ?? t("offsite.no_name");
  const removable = (list: readonly Listed[]) => (
    <ul>
      {list.map((copy) => (
        <li key={copy.key}>
          {t("offsite.copy_line", {
            name: nameOf(copy),
            size: size(copy.bytes),
            when: new Date(copy.copiedAt ?? 0),
          })}{" "}
          {copy.removalAsked ? (
            t("offsite.removal_waiting")
          ) : (
            <Button
              variant="secondary"
              isDisabled={busy}
              aria-label={t("offsite.remove_one_label", { name: nameOf(copy) })}
              onPress={() => {
                setAsking({ what: "one", copy });
              }}
            >
              {t("offsite.remove_one")}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {title}
      <p>{t("offsite.lead")}</p>
      {!s.enabled ? (
        <Note tone="amber">{t("offsite.off")}</Note>
      ) : v.state.problem !== null ? (
        <Note tone="amber" alert>
          {t("offsite.problem_since", {
            problem: t("offsite.problem", { problem: v.state.problem }),
            when: new Date(v.state.problemSince ?? 0),
          })}
        </Note>
      ) : v.state.reachedAt === null ? (
        <p role="status">{t("offsite.not_reached")}</p>
      ) : (
        <p role="status">{t("offsite.reached", { when: new Date(v.state.reachedAt) })}</p>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {done === undefined || done === "" ? null : (
        <Note tone="green">
          <span role="status">{done}</span>
        </Note>
      )}
      {reauth.form}
      {v.summary === null ? null : (
        <>
          <h3>{t("offsite.now_title")}</h3>
          <ul>
            <li>
              {t("offsite.copied", {
                count: v.summary.copied,
                size: size(v.summary.copiedBytes),
              })}
            </li>
            <li>
              {v.summary.waiting === 0
                ? t("offsite.none_waiting")
                : t("offsite.waiting", {
                    count: v.summary.waiting,
                    size: size(v.summary.waitingBytes),
                  })}
            </li>
            {v.summary.heldBack === 0 ? null : (
              <li>{t("offsite.held_back", { count: v.summary.heldBack })}</li>
            )}
          </ul>
        </>
      )}
      {v.failing.length === 0 ? null : (
        <>
          <h3>{t("offsite.failing_title")}</h3>
          <ul>
            {v.failing.map((copy) => (
              <li key={copy.key}>
                {t("offsite.failing_line", {
                  name: nameOf(copy),
                  why: t("offsite.failure", { failure: copy.failure ?? "" }),
                })}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>{t("offsite.settings_title")}</h3>
      <p>
        <label>
          <input
            type="checkbox"
            checked={on}
            onChange={(event) => {
              // A save waiting for the password holds what was typed before (S-1888).
              reauth.cancel();
              setEnabled(event.target.checked);
            }}
          />{" "}
          {t("offsite.enabled")}
        </label>
      </p>
      <p className={styles.muted}>{t("offsite.what_is_sent")}</p>
      {FIELDS.map((f) => (
        <div key={f.name} className={ui.field}>
          <label className={ui.label} htmlFor={`offsite-${f.name}`}>
            {t(f.label)}
          </label>
          <input
            id={`offsite-${f.name}`}
            className={ui.input}
            type={f.name === "secret" ? "password" : "text"}
            autoComplete={f.name === "secret" ? "new-password" : "off"}
            spellCheck={false}
            aria-describedby={`offsite-${f.name}-help`}
            value={value(f.name)}
            placeholder={
              f.name === "secret" && s.version > 0
                ? t("offsite.secret_saved", { hint: s.secretHint })
                : undefined
            }
            onChange={(event) => {
              const text = event.target.value;
              reauth.cancel();
              setEdits((now) => ({ ...now, [f.name]: text }));
            }}
          />
          <span className={ui.help} id={`offsite-${f.name}-help`}>
            {t(f.help)}
          </span>
        </div>
      ))}
      <p>
        <label>
          <input
            type="checkbox"
            checked={withBags}
            onChange={(event) => {
              reauth.cancel();
              setBags(event.target.checked);
            }}
          />{" "}
          {t("offsite.bags")}
        </label>
      </p>
      {v.state.problem !== "other_install" ? null : (
        <p>
          <label>
            <input
              type="checkbox"
              checked={takeOver}
              onChange={(event) => {
                reauth.cancel();
                setTakeOver(event.target.checked);
              }}
            />{" "}
            {t("offsite.take_over")}
          </label>
        </p>
      )}
      <Button variant="primary" isDisabled={busy} onPress={save}>
        {t("offsite.save")}
      </Button>{" "}
      {s.version === 0 ? null : (
        <Button variant="secondary" isDisabled={busy} onPress={check}>
          {t("offsite.check")}
        </Button>
      )}
      <h3>{t("offsite.only_title")}</h3>
      <p>{t("offsite.only_lead")}</p>
      {v.summary === null || v.summary.onlyOffsite === 0 ? (
        <p>{t("offsite.only_none")}</p>
      ) : (
        <>
          <p>
            {t("offsite.only_count", {
              count: v.summary.onlyOffsite,
              size: size(v.summary.onlyOffsiteBytes),
            })}{" "}
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setAsking({ what: "files" });
              }}
            >
              {t("offsite.remove_all")}
            </Button>
          </p>
          {removable(v.files)}
          {v.files.length < v.summary.onlyOffsite ? (
            <p className={styles.muted}>{t("offsite.listed", { count: v.files.length })}</p>
          ) : null}
        </>
      )}
      {v.bags.length === 0 ? null : (
        <>
          <h3>{t("offsite.bags_title")}</h3>
          {removable(v.bags)}
        </>
      )}
      <ConfirmPanel
        isOpen={asking !== undefined}
        title={t("offsite.confirm_title")}
        confirmLabel={t("offsite.confirm_label")}
        busy={busy}
        onCancel={() => {
          setAsking(undefined);
        }}
        onConfirm={() => {
          const chosen = asking;
          setAsking(undefined);
          if (chosen !== undefined) remove(chosen);
        }}
      >
        <p>
          {asking === undefined
            ? ""
            : asking.what === "files"
              ? t("offsite.confirm_all", { count: v.summary?.onlyOffsite ?? 0 })
              : t("offsite.confirm_one", { name: nameOf(asking.copy) })}
        </p>
      </ConfirmPanel>
    </>
  );
}
