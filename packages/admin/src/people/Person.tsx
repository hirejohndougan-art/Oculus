/**
 * One person (T-048): their roles (grant, revoke), and for system managers
 * their sessions, two-step sign-in, password reset link and account. Each
 * action shows only where the person's rights allow it; the server decides
 * again. Dangerous actions open an in-page confirmation; changes the
 * server wants a fresh password entry for open the re-entry form in place.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import frame from "../frame/Frame.module.css";
import { useMe } from "../frame/useMe";
import styles from "./People.module.css";
import { t } from "../i18n";
import { ProviderAccounts } from "./ProviderAccounts";
import { useReauthenticated } from "./Reauth";
import { Confirm, PEOPLE_KEY, grantText, siteNames, useRoles } from "./shared";
import { MarkPersonLazy } from "../sitepeople/lazy";
import { when, type Grant, type PersonDetail } from "./types";

type Open =
  | "disable"
  | "enable"
  | "sessions"
  | "two-step"
  | "password"
  | "make-manager"
  | "remove-manager"
  | "ask-manager"
  | `cancel-grant:${string}`
  | `revoke:${string}`
  | `confirm:${string}`
  | `cancel:${string}`;

/** An open request to demote or disable a system manager (T-150b, D-330). */
interface Removal {
  readonly id: string;
  readonly userId: string;
  readonly action: "demote" | "disable";
  readonly requestedBy: string;
  readonly requestedByName: string;
  readonly requestedAt: string;
  readonly expiresAt: string;
}

/** An open request to make someone a system manager (S-290, D-388). */
interface GrantRequest {
  readonly id: string;
  readonly userId: string;
  readonly requestedBy: string;
  readonly requestedByName: string;
  readonly requestedAt: string;
  readonly expiresAt: string;
}

/** The body for a typed code: six digits from an app, else a recovery code. */
function codeBody(typed: string): { code: string } | { recoveryCode: string } {
  const t = typed.trim();
  return /^\d{6}$/.test(t) ? { code: t } : { recoveryCode: t };
}

export function Person() {
  const { me } = useOutletContext<FrameContext>();
  const { userId = "" } = useParams();
  const queries = useQueryClient();
  const key = ["person", userId] as const;
  const detail = useQuery({
    queryKey: key,
    queryFn: () => api<PersonDetail>(`/api/people/${encodeURIComponent(userId)}`),
  });
  const roles = useRoles();
  const reauth = useReauthenticated();
  const [open, setOpen] = useState<Open>();
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  const [adminCode, setAdminCode] = useState("");
  // S-309 (D-342): a system manager the sign-in rules let in with the
  // password alone resets without a code (never someone's authenticator).
  const passwordOnly = useMe().data?.passwordOnly === true;
  const [confirmedIdentity, setConfirmedIdentity] = useState(false);
  const [newRole, setNewRole] = useState("");
  const [newSite, setNewSite] = useState("");
  const [removeAction, setRemoveAction] = useState<"demote" | "disable">("demote");
  const sites = siteNames(me);
  // System managers in the People screen (T-150d): the open requests about this person.
  const removals = useQuery({
    queryKey: ["system-manager-removals"],
    queryFn: async () =>
      (await api<{ removals: Removal[] }>("/api/system-manager-removals")).removals,
    enabled: me.systemAdmin,
  });
  // S-290 (D-388): open requests to make someone a system manager, and
  // whether making one takes a second system manager now.
  const grants = useQuery({
    queryKey: ["system-manager-requests"],
    queryFn: async () =>
      await api<{ requests: GrantRequest[]; secondNeeded: boolean }>(
        "/api/system-manager-requests",
      ),
    enabled: me.systemAdmin,
  });

  if (detail.error !== null) {
    const missing = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <>
        <h1 className={frame.pageTitle}>
          {missing ? t("admin.people.person.no_such_person") : t("admin.people.person.person")}
        </h1>
        <Note tone="amber">
          {missing ? t("admin.people.person.there_is_no_such_person") : problemText(detail.error)}
        </Note>
        <TextLink href="/people">{t("admin.people.person.back_to_people")}</TextLink>
      </>
    );
  }
  if (detail.data === undefined) return <p role="status">{t("admin.people.person.loading")}</p>;
  const { person, rights, sessions, secondStep } = detail.data;
  // S-309 (D-342): the password alone resets neither an authenticator nor a
  // system manager; said before the confirmation rather than after.
  const passwordCantReset =
    passwordOnly && (secondStep?.method === "authenticator" || person.systemAdmin === true);

  /** Runs a change, says what happened, reloads the person; asks for re-entry when needed. */
  async function act(change: () => Promise<string>) {
    setBusy(true);
    setStatus(undefined);
    try {
      await reauth.run(async () => {
        try {
          const text = await change();
          setOpen(undefined);
          setStatus({ tone: "green", text });
          await queries.invalidateQueries({ queryKey: key });
          await queries.invalidateQueries({ queryKey: PEOPLE_KEY });
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setStatus({ tone: "amber", text: describe(error) });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  const mayRevoke = (g: Grant) =>
    rights.manageAccounts ||
    (g.siteId !== null && g.role !== "site_manager" && rights.manageSites.includes(g.siteId));
  const grantSites: [string, string][] = rights.manageAccounts
    ? [...sites.entries()]
    : rights.manageSites.map((s) => [s, sites.get(s) ?? "A site you manage"]);
  const grantable = (roles.data ?? []).filter((r) => r.grantable);
  const path = `/api/people/${encodeURIComponent(person.userId)}`;

  return (
    <>
      <div>
        <h1 className={frame.pageTitle}>{person.displayName}</h1>
        {person.nameOnly === true ? (
          <p className={frame.lead}>{t("admin.people.person.no_role_yet_a_system")}</p>
        ) : (
          <>
            <p className={frame.lead}>
              {person.email}
              {person.disabled === true ? (
                <span className={`${styles.pill} ${styles.pillRed}`}> Disabled</span>
              ) : null}
              {person.systemAdmin === true ? (
                <span className={styles.pill}> System manager</span>
              ) : null}
            </p>
            <p className={styles.muted}>
              Member since {when(person.addedAt ?? null)}. Last signed in{" "}
              {when(person.lastSignInAt ?? null)}.
            </p>
          </>
        )}
      </div>
      <div aria-live="polite">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      {reauth.form}

      <section className={styles.panel} aria-labelledby="roles-title">
        <h2 id="roles-title" className={styles.panelTitle}>
          {t("admin.people.person.roles")}
        </h2>
        {person.roles.length === 0 ? (
          <p className={styles.muted}>{t("admin.people.person.no_roles_you_can_see")}</p>
        ) : (
          <ul className={styles.list}>
            {person.roles.map((g) => (
              <li key={g.id} className={styles.listItem}>
                <span>{grantText(g, sites)}</span>
                {mayRevoke(g) ? (
                  <Button
                    variant="secondary"
                    onPress={() => {
                      setOpen(`revoke:${g.id}`);
                    }}
                  >
                    {t("admin.people.person.remove")}
                  </Button>
                ) : null}
                {open === `revoke:${g.id}` ? (
                  <Confirm
                    id={`revoke-${g.id}`}
                    title={`Remove ${grantText(g, sites)}?`}
                    confirmLabel="Remove the role"
                    isDisabled={busy}
                    onCancel={() => {
                      setOpen(undefined);
                    }}
                    onConfirm={() =>
                      void act(async () => {
                        await api(`/api/role-assignments/${encodeURIComponent(g.id)}`, {
                          method: "DELETE",
                        });
                        return "The role was removed.";
                      })
                    }
                  >
                    <p>{t("admin.people.person.they_lose_what_this_role")}</p>
                  </Confirm>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {person.nameOnly !== true &&
        grantable.length > 0 &&
        grantSites.length + (rights.manageAccounts ? 1 : 0) > 0 ? (
          <form
            className={styles.form}
            aria-label={t("admin.people.person.give_a_role")}
            onSubmit={(event) => {
              event.preventDefault();
              void act(async () => {
                await api(`${path}/roles`, {
                  body: { role: newRole, siteId: newSite === "*" ? null : newSite, scope: null },
                });
                setNewRole("");
                return "The role was given.";
              });
            }}
          >
            <div className={styles.label}>
              <label htmlFor="grant-role">{t("admin.people.person.role")}</label>
              <select
                id="grant-role"
                className={styles.select}
                value={newRole}
                onChange={(event) => {
                  setNewRole(event.target.value);
                }}
              >
                <option value="">{t("admin.people.person.choose_a_role")}</option>
                {grantable.map((r) => (
                  <option key={r.role} value={r.role}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.label}>
              <label htmlFor="grant-site">{t("admin.people.person.site")}</label>
              <select
                id="grant-site"
                className={styles.select}
                value={newSite}
                onChange={(event) => {
                  setNewSite(event.target.value);
                }}
              >
                <option value="">{t("admin.people.person.choose_a_site")}</option>
                {grantSites.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
                {rights.manageAccounts ? (
                  <option value="*">{t("admin.people.person.every_site")}</option>
                ) : null}
              </select>
            </div>
            <div>
              <Button
                type="submit"
                variant="primary"
                isDisabled={busy || newRole === "" || newSite === ""}
              >
                {t("admin.people.person.give_the_role")}
              </Button>
            </div>
          </form>
        ) : null}
      </section>

      {grantSites.length === 0 ? null : (
        <MarkPersonLazy userId={person.userId} name={person.displayName} sites={grantSites} />
      )}

      {rights.manageAccounts && secondStep !== undefined ? (
        <section className={styles.panel} aria-labelledby="two-step-title">
          <h2 id="two-step-title" className={styles.panelTitle}>
            {t("admin.people.person.two_step_sign_in")}
          </h2>
          <p>
            {secondStep.inUse
              ? `Set up ${when(secondStep.enrolledAt)}${
                  secondStep.method === "email"
                    ? ", with codes sent by email"
                    : secondStep.method === "authenticator"
                      ? ", with an authenticator app"
                      : ""
                }.`
              : t("admin.people.person.not_in_use_never_set")}
          </p>
          {person.systemAdmin === true && secondStep.inUse && secondStep.method === "email" ? (
            <Note tone="amber">{t("admin.people.person.this_system_manager_signs_in")}</Note>
          ) : null}
          {secondStep.recentAlerts > 0 ? (
            <Note tone="amber">
              Someone typed wrong codes for this account {String(secondStep.recentAlerts)}{" "}
              {secondStep.recentAlerts === 1
                ? t("admin.people.person.time")
                : t("admin.people.person.times")}{" "}
              in the last 30 days (last {when(secondStep.lastAlertAt)}). If it wasn't them, their
              password may be known to someone else.
            </Note>
          ) : null}
          {secondStep.alerts !== undefined && secondStep.alerts.length > 0 ? (
            <ul aria-label={t("admin.people.person.recent_wrong_code_alerts")}>
              {secondStep.alerts.map((a) => (
                <li key={`${a.at}-${String(a.failures)}`}>
                  {when(a.at)}: {String(a.failures)} wrong{" "}
                  {a.failures === 1
                    ? t("admin.people.person.code")
                    : t("admin.people.person.codes")}
                  {", "}
                  {a.notice === "emailed"
                    ? t("admin.people.person.emailed_to_them_and_the")
                    : a.notice === "covered"
                      ? t("admin.people.person.covered_by_an_earlier_email")
                      : t("admin.people.person.email_not_sent_yet")}
                </li>
              ))}
            </ul>
          ) : null}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                setAdminCode("");
                setOpen("two-step");
              }}
            >
              {t("admin.people.person.reset_two_step_sign_in")}
            </Button>
          </div>
          {open === "two-step" ? (
            <Confirm
              id="two-step"
              title={t("admin.people.person.reset_their_two_step_sign")}
              confirmLabel="Reset two-step sign-in"
              isDisabled={busy || passwordCantReset || (!passwordOnly && adminCode.trim() === "")}
              onCancel={() => {
                setOpen(undefined);
              }}
              onConfirm={() =>
                void act(async () => {
                  const typed = adminCode.trim();
                  const reply = await api<{ delivered: boolean; ended: number }>(
                    `${path}/reset-two-step`,
                    {
                      body:
                        passwordOnly && typed === ""
                          ? {}
                          : /^\d{6}$/.test(typed)
                            ? { code: typed }
                            : { recoveryCode: typed },
                    },
                  );
                  setAdminCode("");
                  return reply.delivered
                    ? "Two-step sign-in was reset. They are signed out everywhere, and a set-up code is on its way to their email."
                    : "Two-step sign-in was reset and they are signed out, but the email didn't go. Reset again to send a new one.";
                })
              }
            >
              <p>
                Their authenticator and recovery codes stop working and they are signed out
                everywhere. They set it up again with a one-time code sent to their email
                {passwordOnly ? t("admin.people.person.or_while_the_sign_in") : ""}.
              </p>
              {passwordCantReset ? (
                <Note tone="amber">{t("admin.people.person.you_sign_in_with_your")}</Note>
              ) : null}
              {passwordOnly ? null : (
                <Field
                  label={t("admin.people.person.your_own_code_from_your")}
                  name="admin-code"
                  autoComplete="one-time-code"
                  value={adminCode}
                  onChange={setAdminCode}
                />
              )}
            </Confirm>
          ) : null}
        </section>
      ) : null}

      {rights.manageAccounts && secondStep !== undefined ? (
        <section className={styles.panel} aria-labelledby="password-title">
          <h2 id="password-title" className={styles.panelTitle}>
            {t("admin.people.person.password")}
          </h2>
          <div className={styles.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                setConfirmedIdentity(false);
                setOpen("password");
              }}
            >
              {t("admin.people.person.send_a_password_reset_link")}
            </Button>
          </div>
          {open === "password" ? (
            <Confirm
              id="password"
              title={t("admin.people.person.send_them_a_password_reset")}
              confirmLabel="Send the link"
              isDisabled={busy || (!secondStep.inUse && !confirmedIdentity)}
              onCancel={() => {
                setOpen(undefined);
              }}
              onConfirm={() =>
                void act(async () => {
                  await api(`${path}/password-reset`, {
                    body: secondStep.inUse ? {} : { confirmMailboxOnly: true },
                  });
                  return "A reset link is on its way to their email. It works for 30 minutes.";
                })
              }
            >
              <p>{t("admin.people.person.the_link_goes_to_their")}</p>
              {secondStep.inUse ? null : (
                <>
                  <Note tone="amber">{t("admin.people.person.this_person_has_no_two")}</Note>
                  <label className={styles.checkLabel}>
                    <input
                      className={styles.check}
                      type="checkbox"
                      checked={confirmedIdentity}
                      onChange={(event) => {
                        setConfirmedIdentity(event.target.checked);
                      }}
                    />
                    {t("admin.people.person.i_have_confirmed_who_they")}
                  </label>
                </>
              )}
            </Confirm>
          ) : null}
        </section>
      ) : null}

      {rights.manageAccounts && sessions !== undefined ? (
        <section className={styles.panel} aria-labelledby="sessions-title">
          <h2 id="sessions-title" className={styles.panelTitle}>
            {t("admin.people.person.sessions")}
          </h2>
          {sessions.length === 0 ? (
            <p className={styles.muted}>{t("admin.people.person.not_signed_in_anywhere")}</p>
          ) : (
            <ul className={styles.list}>
              {sessions.map((s) => (
                <li key={s.sessionId} className={styles.listItem}>
                  <span>
                    {s.label ?? t("admin.people.person.a_browser")}
                    {s.stage === "second_step" ? t("admin.people.person.waiting_for_a_code") : ""}
                  </span>
                  <span className={styles.muted}>
                    Signed in {when(s.signedInAt)}, last used {when(s.lastSeenAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className={styles.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                setOpen("sessions");
              }}
            >
              {t("admin.people.person.sign_them_out_everywhere")}
            </Button>
          </div>
          {open === "sessions" ? (
            <Confirm
              id="sessions"
              title={t("admin.people.person.sign_them_out_everywhere_2")}
              confirmLabel="Sign them out"
              isDisabled={busy}
              onCancel={() => {
                setOpen(undefined);
              }}
              onConfirm={() =>
                void act(async () => {
                  const reply = await api<{ ended: number }>(`${path}/end-sessions`, { body: {} });
                  return `Signed out of ${String(reply.ended)} ${reply.ended === 1 ? "session" : "sessions"}.`;
                })
              }
            >
              <p>{t("admin.people.person.every_session_they_have_ends")}</p>
            </Confirm>
          ) : null}
        </section>
      ) : null}

      {rights.manageAccounts ? (
        <ProviderAccounts key={person.userId} path={path} act={act} isBusy={busy} />
      ) : null}

      {me.systemAdmin && rights.manageAccounts && person.nameOnly !== true ? (
        <section className={styles.panel} aria-labelledby="manager-title">
          <h2 id="manager-title" className={styles.panelTitle}>
            {t("admin.people.person.system_manager")}
          </h2>
          <p>
            {person.systemAdmin === true
              ? t("admin.people.person.they_manage_every_organization_person")
              : t("admin.people.person.not_a_system_manager_a")}
          </p>
          {(removals.data ?? [])
            .filter((r) => r.userId === person.userId)
            .map((r) => {
              const mine = r.requestedBy === me.userId;
              const aboutMe = r.userId === me.userId;
              return (
                <div key={r.id}>
                  <Note tone="amber">
                    {r.requestedByName} asked {when(r.requestedAt)} to{" "}
                    {r.action === "demote"
                      ? t("admin.people.person.make_them_an_ordinary_account")
                      : t("admin.people.person.disable_their_account")}
                    . It waits for another system manager to confirm it, until {when(r.expiresAt)}.
                  </Note>
                  <div className={styles.actions}>
                    {mine ? null : (
                      <Button
                        variant="secondary"
                        onPress={() => {
                          setAdminCode("");
                          setOpen(`confirm:${r.id}`);
                        }}
                      >
                        {t("admin.people.person.confirm")}
                      </Button>
                    )}
                    {aboutMe && !mine ? null : (
                      <Button
                        variant="secondary"
                        onPress={() => {
                          setOpen(`cancel:${r.id}`);
                        }}
                      >
                        {t("admin.people.person.cancel_the_request")}
                      </Button>
                    )}
                  </div>
                  {open === `confirm:${r.id}` ? (
                    <Confirm
                      id={`confirm-${r.id}`}
                      title={
                        r.action === "demote"
                          ? t("admin.people.person.confirm_they_stop_being_a")
                          : t("admin.people.person.confirm_disable_this_system_manager")
                      }
                      confirmLabel="Confirm"
                      isDisabled={busy || adminCode.trim() === ""}
                      onCancel={() => {
                        setOpen(undefined);
                      }}
                      onConfirm={() =>
                        void act(async () => {
                          await api(
                            `/api/system-manager-removals/${encodeURIComponent(r.id)}/confirm`,
                            {
                              body: codeBody(adminCode),
                            },
                          );
                          setAdminCode("");
                          await queries.invalidateQueries({
                            queryKey: ["system-manager-removals"],
                          });
                          return r.action === "demote"
                            ? "Done: they are no longer a system manager, and they are signed out."
                            : "Done: their account is disabled and signed out everywhere.";
                        })
                      }
                    >
                      <p>{t("admin.people.person.only_someone_who_has_been")}</p>
                      <Field
                        label={t("admin.people.person.your_own_code_from_your")}
                        name="confirm-code"
                        autoComplete="one-time-code"
                        value={adminCode}
                        onChange={setAdminCode}
                      />
                    </Confirm>
                  ) : null}
                  {open === `cancel:${r.id}` ? (
                    <Confirm
                      id={`cancel-${r.id}`}
                      title={t("admin.people.person.cancel_this_request")}
                      confirmLabel="Cancel the request"
                      isDisabled={busy}
                      onCancel={() => {
                        setOpen(undefined);
                      }}
                      onConfirm={() =>
                        void act(async () => {
                          await api(
                            `/api/system-manager-removals/${encodeURIComponent(r.id)}/cancel`,
                            {
                              body: {},
                            },
                          );
                          await queries.invalidateQueries({
                            queryKey: ["system-manager-removals"],
                          });
                          return "The request is cancelled. Nothing changed.";
                        })
                      }
                    />
                  ) : null}
                </div>
              );
            })}
          {person.systemAdmin === true
            ? null
            : (grants.data?.requests ?? [])
                .filter((g) => g.userId === person.userId)
                .map((g) => (
                  <div key={g.id}>
                    <Note tone="amber">
                      {t("people.grant.waiting", {
                        name: g.requestedByName,
                        asked: when(g.requestedAt),
                        until: when(g.expiresAt),
                      })}
                    </Note>
                    <div className={styles.actions}>
                      {g.requestedBy === me.userId ? null : (
                        <Button
                          variant="secondary"
                          onPress={() => {
                            setAdminCode("");
                            setOpen("make-manager");
                          }}
                        >
                          {t("people.grant.confirm")}
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        onPress={() => {
                          setOpen(`cancel-grant:${g.id}`);
                        }}
                      >
                        {t("people.grant.cancel")}
                      </Button>
                    </div>
                    {open === `cancel-grant:${g.id}` ? (
                      <Confirm
                        id={`cancel-grant-${g.id}`}
                        title={t("people.grant.cancel_title")}
                        confirmLabel={t("people.grant.cancel_label")}
                        isDisabled={busy}
                        onCancel={() => {
                          setOpen(undefined);
                        }}
                        onConfirm={() =>
                          void act(async () => {
                            await api(
                              `/api/system-manager-requests/${encodeURIComponent(g.id)}/cancel`,
                              { body: {} },
                            );
                            await queries.invalidateQueries({
                              queryKey: ["system-manager-requests"],
                            });
                            return t("people.grant.cancelled");
                          })
                        }
                      />
                    ) : null}
                  </div>
                ))}
          <div className={styles.actions}>
            {person.systemAdmin === true ? (
              <Button
                variant="secondary"
                onPress={() => {
                  setRemoveAction("demote");
                  setOpen("remove-manager");
                }}
              >
                {t("admin.people.person.ask_to_demote_or_disable")}
              </Button>
            ) : person.disabled === true ? null : grants.data?.secondNeeded === true ? (
              grants.data.requests.some((g) => g.userId === person.userId) ? null : (
                <Button
                  variant="secondary"
                  onPress={() => {
                    setOpen("ask-manager");
                  }}
                >
                  {t("people.grant.ask")}
                </Button>
              )
            ) : (
              <Button
                variant="secondary"
                onPress={() => {
                  setAdminCode("");
                  setOpen("make-manager");
                }}
              >
                {t("admin.people.person.make_a_system_manager")}
              </Button>
            )}
          </div>
          {open === "ask-manager" ? (
            <Confirm
              id="ask-manager"
              title={t("people.grant.ask_title")}
              confirmLabel={t("people.grant.ask_label")}
              isDisabled={busy}
              onCancel={() => {
                setOpen(undefined);
              }}
              onConfirm={() =>
                void act(async () => {
                  await api(`${path}/system-manager-request`, { body: { confirm: true } });
                  await queries.invalidateQueries({ queryKey: ["system-manager-requests"] });
                  return t("people.grant.asked");
                })
              }
            >
              <p>{t("people.grant.ask_body")}</p>
            </Confirm>
          ) : null}
          {open === "make-manager" ? (
            <Confirm
              id="make-manager"
              title={t("admin.people.person.make_them_a_system_manager")}
              confirmLabel="Make a system manager"
              isDisabled={busy || adminCode.trim() === ""}
              onCancel={() => {
                setOpen(undefined);
              }}
              onConfirm={() =>
                void act(async () => {
                  await api(`${path}/system-manager`, {
                    body: { confirm: true, ...codeBody(adminCode) },
                  });
                  setAdminCode("");
                  await queries.invalidateQueries({ queryKey: ["system-manager-requests"] });
                  return "They are a system manager now. They are signed out, and sign in again as one.";
                })
              }
            >
              <p>{t("admin.people.person.they_will_manage_every_organization")}</p>
              <Field
                label={t("admin.people.person.your_own_code_from_your")}
                name="make-code"
                autoComplete="one-time-code"
                value={adminCode}
                onChange={setAdminCode}
              />
            </Confirm>
          ) : null}
          {open === "remove-manager" ? (
            <Confirm
              id="remove-manager"
              title={t("admin.people.person.ask_another_system_manager_to")}
              confirmLabel="Ask"
              isDisabled={busy}
              onCancel={() => {
                setOpen(undefined);
              }}
              onConfirm={() =>
                void act(async () => {
                  await api(`${path}/system-manager-removal`, {
                    body: { action: removeAction, confirm: true },
                  });
                  await queries.invalidateQueries({ queryKey: ["system-manager-removals"] });
                  return "Asked. Another system manager confirms it from this page within seven days.";
                })
              }
            >
              <fieldset>
                <legend>{t("admin.people.person.what_should_happen")}</legend>
                <label>
                  <input
                    type="radio"
                    name="remove-action"
                    checked={removeAction === "demote"}
                    onChange={() => {
                      setRemoveAction("demote");
                    }}
                  />{" "}
                  They stop being a system manager (their account and roles stay)
                </label>
                <label>
                  <input
                    type="radio"
                    name="remove-action"
                    checked={removeAction === "disable"}
                    onChange={() => {
                      setRemoveAction("disable");
                    }}
                  />{" "}
                  Their account is disabled (and they stop being a system manager)
                </label>
              </fieldset>
              <p>{t("admin.people.person.nothing_changes_until_another_system")}</p>
            </Confirm>
          ) : null}
        </section>
      ) : null}

      {rights.manageAccounts ? (
        <section className={styles.panel} aria-labelledby="account-title">
          <h2 id="account-title" className={styles.panelTitle}>
            {t("admin.people.person.account")}
          </h2>
          {person.systemAdmin === true && person.disabled !== true ? (
            <p className={styles.muted}>{t("admin.people.person.a_system_manager_s_account")}</p>
          ) : (
            <div className={styles.actions}>
              <Button
                variant="secondary"
                onPress={() => {
                  setOpen(person.disabled ? "enable" : "disable");
                }}
              >
                {person.disabled
                  ? t("admin.people.person.enable_the_account")
                  : t("admin.people.person.disable_the_account")}
              </Button>
            </div>
          )}
          {open === "disable" || open === "enable" ? (
            <Confirm
              id="account"
              title={
                open === "disable"
                  ? t("admin.people.person.disable_this_account")
                  : t("admin.people.person.enable_this_account")
              }
              confirmLabel={open === "disable" ? "Disable the account" : "Enable the account"}
              isDisabled={busy}
              onCancel={() => {
                setOpen(undefined);
              }}
              onConfirm={() =>
                void act(async () => {
                  const disabling = open === "disable";
                  await api(`${path}/${disabling ? "disable" : "enable"}`, { body: {} });
                  return disabling
                    ? "The account is disabled and signed out everywhere."
                    : "The account is enabled. They sign in again.";
                })
              }
            >
              <p>
                {open === "disable"
                  ? t("admin.people.person.they_can_t_sign_in")
                  : t("admin.people.person.they_can_sign_in_again")}
              </p>
            </Confirm>
          ) : null}
        </section>
      ) : null}
      <TextLink href="/people">{t("admin.people.person.back_to_people")}</TextLink>
    </>
  );
}

/** The sentence for a refused change. */
function describe(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "not_permitted":
      return "You can't make that change.";
    case "not_found":
      return "That person or role isn't there any more. Reload the page.";
    case "last_system_manager":
      return "This is the last active system manager, so the account stays enabled.";
    case "already_asked":
      return "That has been asked for already: it waits for another system manager.";
    case "removal_closed":
      return "That request was confirmed, cancelled or is more than a week old. Reload the page.";
    case "second_manager_required":
      return "Another system manager must confirm disabling a system manager.";
    case "ask_another_system_manager":
      return t("people.grant.needs_second");
    case "no_second_system_manager":
      return t("people.grant.only_one");
    case "cannot_remove":
      return "The first account is always a system manager.";
    case "already_granted":
      return "They already have that role there.";
    case "invalid_code":
      return "That code isn't right. Use a new code from your app, or a recovery code.";
    case "delivery_failed":
    case "delivery_failed_may_be_pending":
      return "The email couldn't be sent. Try again.";
    case "delivery_unavailable":
      return "Oculus can't send email yet, so this can't be done.";
    case "account_disabled":
      return "The account is disabled. Enable it first.";
    case "invalid": {
      const issues = error.body.issues;
      const first = Array.isArray(issues)
        ? (issues[0] as { message?: unknown } | undefined)
        : undefined;
      return typeof first?.message === "string" ? first.message : "Check the form and try again.";
    }
    default:
      return problemText(error);
  }
}
