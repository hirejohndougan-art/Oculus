/**
 * System settings › Sync links (S-495, over T-162c3's routes, D-488, D-361):
 * the keys other installs use to reach a set of records here (made, their
 * secret shown this once and never again, listed without it, revoked), and
 * the links by which this install syncs with others (made with the other
 * install's key, turned on and off, changed, run now, removed, and what the
 * last run did). A link whose host the server doesn't list in
 * `OCULUS_SYNC_HOSTS` never runs, so that is said beside it. System managers
 * only, making, revoking and removing after a recent sign-in; the server
 * checks every step. Names and addresses are shown as text.
 */
import { useState, type SubmitEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { ApiError, api, problemText, serverWords } from "../api";
import { Button, Field, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { useReauthenticated } from "../people/Reauth";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";

type Direction = "both" | "pull" | "push";

export interface SyncKeyView {
  readonly id: string;
  readonly name: string;
  readonly setId: string;
  readonly hint: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly revokedAt: string | null;
}

export interface SyncLinkView {
  readonly id: string;
  readonly name: string;
  readonly baseUrl: string;
  readonly remoteKeyHint: string;
  readonly syncKeyId: string;
  readonly direction: Direction;
  readonly everyMinutes: number;
  readonly enabled: boolean;
  readonly nextRunAt: string;
  readonly lastRunAt: string | null;
  readonly lastOutcome: "done" | "more" | "failed" | null;
  readonly lastReport: Readonly<Record<string, unknown>> | null;
  readonly conflicts: number;
  readonly version: number;
}

interface SetSummary {
  readonly id: string;
  readonly name: string;
  readonly mine: boolean;
}

const KEYS_KEY = ["system", "sync-keys"] as const;
/** The Sync conflicts screen's own list, so both show the same links. */
const LINKS_KEY = ["system", "sync-links"] as const;

const DIRECTIONS: readonly Direction[] = ["both", "pull", "push"];
const DIRECTION_WORDS: Readonly<Record<Direction, string>> = {
  both: "sync.links.direction.both",
  pull: "sync.links.direction.pull",
  push: "sync.links.direction.push",
};
const INTERVALS = [15, 30, 60, 240, 720, 1440, 10_080] as const;

/** Why a run stopped, for the words the run gives; any other is shown as it is. */
const STOPPED_WORDS: Readonly<Record<string, string>> = {
  format_differs: "sync.links.stopped.format_differs",
  host_not_allowed: "sync.links.stopped.host_not_allowed",
  key_unreadable: "sync.links.stopped.key_unreadable",
  local_key_not_permitted: "sync.links.stopped.local_key_not_permitted",
  local_key_revoked: "sync.links.stopped.local_key_revoked",
  no_secret_key: "sync.links.stopped.no_secret_key",
  not_public: "sync.links.stopped.not_public",
  remote_key_refused: "sync.links.stopped.remote_key_refused",
  timeout: "sync.links.stopped.timeout",
  too_many_records: "sync.links.stopped.too_many_records",
  unreachable: "sync.links.stopped.unreachable",
};

/** Whether the server's list lets a run reach this address (its port 443 when none is written). */
export function linkHostListed(baseUrl: string, allowed: readonly string[]): boolean {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return false;
  }
  const port = url.port === "" ? "443" : url.port;
  return allowed.some((entry) => {
    const [host, listed] = entry.split(":");
    return host === url.hostname.toLowerCase() && (listed ?? "443") === port;
  });
}

function when(stamp: string): string {
  return stamp.slice(0, 16).replace("T", " ");
}

function every(minutes: number): string {
  if (minutes % 1440 === 0) return t("sync.links.every_days", { count: minutes / 1440 });
  if (minutes % 60 === 0) return t("sync.links.every_hours", { count: minutes / 60 });
  return t("sync.links.every_minutes", { count: minutes });
}

/** The intervals offered, the link's own among them when it is another. */
function intervalOptions(current: number) {
  return [...new Set<number>([...INTERVALS, current])]
    .sort((a, b) => a - b)
    .map((n) => ({ id: String(n), label: every(n) }));
}

function lastRun(link: SyncLinkView): string {
  if (link.lastRunAt === null) return t("sync.links.never_run");
  const report = link.lastReport ?? {};
  const time = when(link.lastRunAt);
  if (link.lastOutcome === "failed") {
    const code = typeof report.stopped === "string" ? report.stopped : "failed";
    const words = STOPPED_WORDS[code];
    return t("sync.links.run_stopped", {
      time,
      reason: words === undefined ? t("sync.links.stopped.other", { code }) : t(words),
    });
  }
  const count = (name: string) => (typeof report[name] === "number" ? report[name] : 0);
  const done = t(link.lastOutcome === "more" ? "sync.links.run_more" : "sync.links.run_done", {
    time,
    pulled: String(count("pulled")),
    pushed: String(count("pushed")),
    conflicts: String(count("conflicts")),
    failed: String(count("failed")),
  });
  const reviewing = count("reviewing");
  return reviewing === 0
    ? done
    : `${done} ${t("sync.links.run_reviewing", { count: String(reviewing) })}`;
}

/** What went wrong, in the server's own words where it gives some. */
function wrong(error: unknown): string {
  if (error instanceof ApiError && error.code === "no_secret_key") {
    return t("sync.links.no_secret_key");
  }
  if (error instanceof ApiError && error.code === "version_conflict") {
    return t("sync.links.changed_meanwhile");
  }
  return serverWords(error);
}

export function SyncLinks() {
  const queries = useQueryClient();
  const me = useMe();
  const reauth = useReauthenticated(t("sync.links.reauth"));
  const keys = useQuery({
    queryKey: KEYS_KEY,
    queryFn: () => api<{ keys: SyncKeyView[] }>("/api/system/sync-keys"),
  });
  const links = useQuery({
    queryKey: LINKS_KEY,
    queryFn: () => api<{ links: SyncLinkView[]; hostsAllowed: string[] }>("/api/system/sync-links"),
  });
  const sets = useQuery({
    queryKey: ["system", "sync-sets"],
    queryFn: () => api<{ sets: SetSummary[] }>("/api/sets"),
  });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [status, setStatus] = useState<string>();
  /** A new key's secret, kept only here and only until it is put away. */
  const [secret, setSecret] = useState<string>();
  const [asking, setAsking] = useState<
    | { readonly what: "revoke"; readonly key: SyncKeyView }
    | { readonly what: "remove"; readonly link: SyncLinkView }
  >();

  const [keyName, setKeyName] = useState("");
  const [keySet, setKeySet] = useState("");

  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [remoteKey, setRemoteKey] = useState("");
  const [localKey, setLocalKey] = useState("");
  const [direction, setDirection] = useState<Direction>("both");
  const [minutes, setMinutes] = useState("60");

  const [editing, setEditing] = useState<{
    readonly id: string;
    readonly direction: Direction;
    readonly minutes: string;
    /** The link as it was when the form was opened: a change since is said, not written over. */
    readonly version: number;
  }>();

  /** One change: the last secret and messages put away, a recent sign-in asked for when needed. */
  async function send(work: () => Promise<string | undefined>) {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    setStatus(undefined);
    setSecret(undefined);
    try {
      await reauth.run(async () => {
        try {
          setStatus(await work());
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(wrong(error));
        } finally {
          await queries.invalidateQueries({ queryKey: KEYS_KEY });
          await queries.invalidateQueries({ queryKey: LINKS_KEY });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  /** A form's box: a change waiting for the password was for what it said before (S-1843). */
  const typed =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      reauth.cancel();
      set(value);
    };

  function makeKey(event: SubmitEvent) {
    event.preventDefault();
    const body = { name: keyName.trim(), setId: keySet, confirm: true };
    void send(async () => {
      const made = await api<{ secret: string }>("/api/system/sync-keys", { method: "POST", body });
      setSecret(made.secret);
      setKeyName("");
      setKeySet("");
      return undefined;
    });
  }

  function makeLink(event: SubmitEvent) {
    event.preventDefault();
    const body = {
      name: name.trim(),
      url: url.trim(),
      remoteKey: remoteKey.trim(),
      syncKeyId: localKey,
      direction,
      everyMinutes: Number(minutes),
      confirm: true,
    };
    void send(async () => {
      await api("/api/system/sync-links", { method: "POST", body });
      // The other install's key is sealed on the server now: it leaves the page.
      setRemoteKey("");
      setName("");
      setUrl("");
      setLocalKey("");
      return t("sync.links.made", { name: body.name });
    });
  }

  function change(
    link: Pick<SyncLinkView, "id" | "version">,
    body: Record<string, unknown>,
    done: string,
  ) {
    void send(async () => {
      // Another link's form, half filled in, stays.
      const close = () => {
        setEditing((now) => (now?.id === link.id ? undefined : now));
      };
      try {
        await api(`/api/system/sync-links/${encodeURIComponent(link.id)}`, {
          method: "POST",
          body: { version: link.version, ...body },
        });
      } catch (error) {
        // Opened again, the form starts from the link as it is now.
        if (error instanceof ApiError && error.code === "version_conflict") close();
        throw error;
      }
      close();
      return done;
    });
  }

  function confirmed() {
    if (asking === undefined) return;
    const now = asking;
    setAsking(undefined);
    void send(async () => {
      if (now.what === "revoke") {
        await api(`/api/system/sync-keys/${encodeURIComponent(now.key.id)}/revoke`, {
          method: "POST",
          body: { confirm: true },
        });
        return t("sync.links.key_revoked", { name: now.key.name });
      }
      await api(`/api/system/sync-links/${encodeURIComponent(now.link.id)}/remove`, {
        method: "POST",
        body: { confirm: true },
      });
      return t("sync.links.removed", { name: now.link.name });
    });
  }

  const title = <SettingsTitle>{t("sync.links.title")}</SettingsTitle>;
  if (keys.isPending || links.isPending) {
    return (
      <>
        {title}
        <p role="status">{t("common.loading")}</p>
      </>
    );
  }
  if (keys.isError || links.isError) {
    return (
      <>
        {title}
        <Note tone="amber" alert>
          {t("sync.links.load_failed", { problem: problemText(keys.error ?? links.error) })}
        </Note>
      </>
    );
  }

  const allKeys = keys.data.keys;
  const allLinks = links.data.links;
  const hosts = links.data.hostsAllowed;
  const mySets = (sets.data?.sets ?? []).filter((s) => s.mine);
  // A link acts as its maker, through one of their own keys (D-361).
  const myKeys = allKeys.filter((k) => k.revokedAt === null && k.createdBy === me.data?.userId);
  const nameOfSet = (id: string) => sets.data?.sets.find((s) => s.id === id)?.name;
  const keyOf = (id: string) => allKeys.find((k) => k.id === id);
  const newHostUnlisted = /^https:\/\/[^/]/i.test(url.trim()) && !linkHostListed(url.trim(), hosts);
  const usedBy =
    asking?.what === "revoke" ? allLinks.filter((l) => l.syncKeyId === asking.key.id) : [];

  return (
    <>
      {title}
      <p>{t("sync.links.lead")}</p>
      <div role="status">
        {status === undefined ? null : <Note tone="green">{status}</Note>}
        {secret === undefined ? null : (
          <Note tone="green">
            {t("sync.links.secret")} <code>{secret}</code>{" "}
            <Button
              variant="secondary"
              onPress={() => {
                setSecret(undefined);
              }}
            >
              {t("sync.links.secret_done")}
            </Button>
          </Note>
        )}
      </div>
      <div role="alert">{problem === undefined ? null : <Note tone="amber">{problem}</Note>}</div>
      {reauth.form}
      <ConfirmPanel
        key={asking?.what ?? "closed"}
        isOpen={asking !== undefined}
        danger
        title={t(
          asking?.what === "remove"
            ? "sync.links.confirm.remove_title"
            : "sync.links.confirm.revoke_title",
        )}
        confirmLabel={t(
          asking?.what === "remove"
            ? "sync.links.confirm.remove_yes"
            : "sync.links.confirm.revoke_yes",
        )}
        busy={busy}
        onCancel={() => {
          setAsking(undefined);
        }}
        onConfirm={confirmed}
      >
        <p>
          {asking === undefined
            ? null
            : asking.what === "remove"
              ? t("sync.links.confirm.remove", { name: asking.link.name })
              : t("sync.links.confirm.revoke", { name: asking.key.name })}
        </p>
        {usedBy.length === 0 ? null : (
          <p>
            {t("sync.links.confirm.revoke_used", { links: usedBy.map((l) => l.name).join(", ") })}
          </p>
        )}
      </ConfirmPanel>

      <h3>{t("sync.links.links")}</h3>
      {hosts.length === 0 ? (
        <Note tone="amber">{t("sync.links.no_hosts")}</Note>
      ) : (
        <p>{t("sync.links.hosts", { hosts: hosts.join(", ") })}</p>
      )}
      {allLinks.length === 0 ? (
        <p>{t("sync.links.none")}</p>
      ) : (
        <div className={records.tableWrap}>
          <table className={records.table}>
            <caption>{t("sync.links.caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("sync.links.column.install")}</th>
                <th scope="col">{t("sync.links.column.what")}</th>
                <th scope="col">{t("sync.links.column.last_run")}</th>
                <th scope="col">{t("sync.links.column.state")}</th>
                <th scope="col">{t("sync.links.column.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {allLinks.map((l) => {
                const key = keyOf(l.syncKeyId);
                const set = key === undefined ? undefined : nameOfSet(key.setId);
                return (
                  <tr key={l.id}>
                    <th scope="row">
                      {l.name}
                      <br />
                      <code>{l.baseUrl}</code>
                      <br />
                      {t("sync.links.its_key", { hint: l.remoteKeyHint })}
                      {linkHostListed(l.baseUrl, hosts) ? null : (
                        <Note tone="amber">{t("sync.links.host_unlisted")}</Note>
                      )}
                    </th>
                    <td>
                      {t(DIRECTION_WORDS[l.direction])}
                      <br />
                      {every(l.everyMinutes)}
                      <br />
                      {key === undefined
                        ? null
                        : t("sync.links.through_key", {
                            key: key.name,
                            set: set ?? t("sync.links.set_gone"),
                          })}
                      {key !== undefined && key.revokedAt !== null ? (
                        <Note tone="amber">{t("sync.links.stopped.local_key_revoked")}</Note>
                      ) : null}
                    </td>
                    <td>
                      {lastRun(l)}
                      {l.conflicts > 0 ? (
                        <>
                          {" "}
                          <Link to="/settings/sync-conflicts">
                            {t("sync.links.see_conflicts", { count: l.conflicts })}
                          </Link>
                        </>
                      ) : null}
                    </td>
                    <td>
                      {l.enabled
                        ? t("sync.links.on", { time: when(l.nextRunAt) })
                        : t("sync.links.off")}
                    </td>
                    <td>
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => {
                          change(
                            l,
                            { enabled: !l.enabled },
                            t(l.enabled ? "sync.links.turned_off" : "sync.links.turned_on", {
                              name: l.name,
                            }),
                          );
                        }}
                      >
                        {t(l.enabled ? "sync.links.turn_off" : "sync.links.turn_on", {
                          name: l.name,
                        })}
                      </Button>{" "}
                      <Button
                        variant="secondary"
                        isDisabled={busy || !l.enabled}
                        onPress={() => {
                          change(l, { runNow: true }, t("sync.links.run_asked", { name: l.name }));
                        }}
                      >
                        {t("sync.links.run_now", { name: l.name })}
                      </Button>{" "}
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        expanded={editing?.id === l.id}
                        onPress={() => {
                          setEditing(
                            editing?.id === l.id
                              ? undefined
                              : {
                                  id: l.id,
                                  direction: l.direction,
                                  minutes: String(l.everyMinutes),
                                  version: l.version,
                                },
                          );
                        }}
                      >
                        {t("sync.links.change", { name: l.name })}
                      </Button>{" "}
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => {
                          setAsking({ what: "remove", link: l });
                        }}
                      >
                        {t("sync.links.remove", { name: l.name })}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {allLinks
        .filter((l) => l.id === editing?.id)
        .map((l) =>
          editing === undefined ? null : (
            <form
              key={l.id}
              aria-labelledby="change-sync-link"
              onSubmit={(event) => {
                event.preventDefault();
                change(
                  { id: l.id, version: editing.version },
                  { direction: editing.direction, everyMinutes: Number(editing.minutes) },
                  t("sync.links.changed", { name: l.name }),
                );
              }}
            >
              <h4 id="change-sync-link">{t("sync.links.change", { name: l.name })}</h4>
              <Choice
                label={t("sync.links.direction")}
                value={editing.direction}
                onChange={(value) => {
                  setEditing({ ...editing, direction: value as Direction });
                }}
                options={DIRECTIONS.map((d) => ({ id: d, label: t(DIRECTION_WORDS[d]) }))}
              />
              <Choice
                label={t("sync.links.interval")}
                value={editing.minutes}
                onChange={(value) => {
                  setEditing({ ...editing, minutes: value });
                }}
                options={intervalOptions(l.everyMinutes)}
              />
              <Button variant="primary" type="submit" isDisabled={busy}>
                {t("sync.links.save_change")}
              </Button>{" "}
              <Button
                variant="secondary"
                onPress={() => {
                  setEditing(undefined);
                }}
              >
                {t("common.cancel")}
              </Button>
            </form>
          ),
        )}

      <form onSubmit={makeLink} aria-labelledby="new-sync-link">
        <h4 id="new-sync-link">{t("sync.links.new_link")}</h4>
        {myKeys.length === 0 ? (
          <p>{t("sync.links.key_first")}</p>
        ) : (
          <>
            <TextInput
              label={t("sync.links.name")}
              value={name}
              onChange={typed(setName)}
              maxLength={100}
              isRequired
            />
            <TextInput
              label={t("sync.links.url")}
              help={t("sync.links.url_help")}
              value={url}
              onChange={typed(setUrl)}
              maxLength={300}
              isRequired
            />
            {newHostUnlisted ? <Note tone="amber">{t("sync.links.new_host_unlisted")}</Note> : null}
            <Field
              name="other-install-sync-key"
              type="password"
              autoComplete="off"
              label={t("sync.links.remote_key")}
              help={t("sync.links.remote_key_help")}
              value={remoteKey}
              onChange={typed(setRemoteKey)}
              maxLength={100}
              isRequired
            />
            <Choice
              label={t("sync.links.local_key")}
              help={t("sync.links.local_key_help")}
              value={localKey}
              onChange={typed(setLocalKey)}
              placeholder={t("sync.links.choose")}
              options={myKeys.map((k) => ({
                id: k.id,
                label: t("sync.links.key_option", {
                  key: k.name,
                  set: nameOfSet(k.setId) ?? t("sync.links.set_gone"),
                }),
              }))}
            />
            <Choice
              label={t("sync.links.direction")}
              value={direction}
              onChange={typed((value: string) => {
                setDirection(value as Direction);
              })}
              options={DIRECTIONS.map((d) => ({ id: d, label: t(DIRECTION_WORDS[d]) }))}
            />
            <Choice
              label={t("sync.links.interval")}
              value={minutes}
              onChange={typed(setMinutes)}
              options={intervalOptions(60)}
            />
            <p>{t("sync.links.as_you")}</p>
            <Button
              variant="primary"
              type="submit"
              isDisabled={
                busy ||
                name.trim() === "" ||
                url.trim() === "" ||
                remoteKey.trim() === "" ||
                localKey === ""
              }
            >
              {t("sync.links.make_link")}
            </Button>
          </>
        )}
      </form>

      <h3>{t("sync.links.keys")}</h3>
      <p>{t("sync.links.keys_lead")}</p>
      {allKeys.length === 0 ? (
        <p>{t("sync.links.no_keys")}</p>
      ) : (
        <div className={records.tableWrap}>
          <table className={records.table}>
            <caption>{t("sync.links.keys_caption")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("sync.links.column.key_for")}</th>
                <th scope="col">{t("sync.links.column.set")}</th>
                <th scope="col">{t("sync.links.column.ends_in")}</th>
                <th scope="col">{t("sync.links.column.made")}</th>
                <th scope="col">{t("sync.links.column.state")}</th>
              </tr>
            </thead>
            <tbody>
              {allKeys.map((k) => (
                <tr key={k.id}>
                  <th scope="row">{k.name}</th>
                  <td>{nameOfSet(k.setId) ?? t("sync.links.set_gone")}</td>
                  <td>…{k.hint}</td>
                  <td>{k.createdAt.slice(0, 10)}</td>
                  <td>
                    {k.revokedAt === null ? (
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => {
                          setAsking({ what: "revoke", key: k });
                        }}
                      >
                        {t("sync.links.revoke", { name: k.name })}
                      </Button>
                    ) : (
                      t("sync.links.revoked_on", { date: k.revokedAt.slice(0, 10) })
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={makeKey} aria-labelledby="new-sync-key">
        <h4 id="new-sync-key">{t("sync.links.new_key")}</h4>
        {sets.isError ? (
          <Note tone="amber" alert>
            {t("sync.links.load_failed", { problem: problemText(sets.error) })}
          </Note>
        ) : mySets.length === 0 ? (
          <p>{t("sync.links.set_first")}</p>
        ) : (
          <>
            <TextInput
              label={t("sync.links.key_name")}
              value={keyName}
              onChange={typed(setKeyName)}
              maxLength={200}
              isRequired
            />
            <Choice
              label={t("sync.links.key_set")}
              help={t("sync.links.key_set_help")}
              value={keySet}
              onChange={typed(setKeySet)}
              placeholder={t("sync.links.choose")}
              options={mySets.map((s) => ({ id: s.id, label: s.name }))}
            />
            <Button
              variant="primary"
              type="submit"
              isDisabled={busy || keyName.trim() === "" || keySet === ""}
            >
              {t("sync.links.make_key")}
            </Button>
          </>
        )}
      </form>
    </>
  );
}
