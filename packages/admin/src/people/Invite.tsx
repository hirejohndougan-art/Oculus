/**
 * Inviting someone (T-048): to the organization, with a role or none yet, by
 * a system manager; to a site of theirs, always with a role there, by a site
 * manager (S-3330, D-1504). The link goes only to the address invited
 * (D-068): this screen never sees it. `?site=` chooses the site.
 */
import { useState, type SubmitEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOutletContext, useSearchParams } from "react-router";
import { ApiError, api } from "../api";
import { PeopleTabs } from "../colleagues/PeopleTabs";
import type { FrameContext } from "../frame/Frame";
import { Button, Field, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { inviteProblem } from "./inviteProblem";
import { useReauthenticated } from "./Reauth";
import styles from "./People.module.css";
import { PEOPLE_KEY, refused, siteNames, usePeople, useRoles } from "./shared";
import { mayInvite, when } from "./types";
import { t } from "../i18n";
import { UseWizard } from "../wizard/AreaWizards";

const EVERY_SITE = "*";

export function Invite() {
  const { me } = useOutletContext<FrameContext>();
  const [search] = useSearchParams();
  const people = usePeople();
  const roles = useRoles();
  const queries = useQueryClient();
  const reauth = useReauthenticated();
  const [email, setEmail] = useState("");
  const [days, setDays] = useState("7");
  const [role, setRole] = useState("");
  const [picked, setPicked] = useState(search.get("site") ?? "");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();

  const rights = people.data?.rights;
  if (rights !== undefined && !mayInvite(rights)) {
    return (
      <>
        <h1 className={frame.pageTitle}>{t("admin.people.invite.invite_someone")}</h1>
        <Note tone="amber">{t("admin.people.invite.only_system_managers_can_invite")}</Note>
      </>
    );
  }
  if (refused(people.error)) {
    return (
      <>
        <h1 className={frame.pageTitle}>{t("admin.people.invite.invite_someone")}</h1>
        <Note tone="amber">{t("admin.people.invite.only_system_managers_can_invite")}</Note>
      </>
    );
  }

  const names = siteNames(me);
  // A system manager may leave the role for later; a site manager's
  // invitation is to their site.
  const system = rights?.manageAccounts === true;
  const sites = system ? [...names.keys()] : (rights?.inviteSites ?? []);
  const site = picked === "" && sites.length === 1 ? (sites[0] ?? "") : picked;
  const grantable = (roles.data ?? []).filter((r) => r.grantable);
  const incomplete = role === "" ? !system : site === "";

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setStatus(undefined);
    try {
      await reauth.run(async () => {
        try {
          const sent = await api<{ email: string; expiresAt: string }>("/api/invitations", {
            body: {
              email: email.trim(),
              expiresInDays: Number(days),
              ...(role === ""
                ? {}
                : {
                    grant: { role, siteId: site === EVERY_SITE ? null : site, scope: null },
                  }),
            },
          });
          setEmail("");
          setStatus({
            tone: "green",
            text: t("admin.people.invite.an_invitation_is_on_its_way", {
              email: sent.email,
              expiresAt: when(sent.expiresAt),
            }),
          });
          await queries.invalidateQueries({ queryKey: PEOPLE_KEY });
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setStatus({ tone: "amber", text: inviteProblem(error) });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PeopleTabs />
      <div>
        <h1 className={frame.pageTitle}>{t("admin.people.invite.invite_someone")}</h1>
        <p className={frame.lead}>{t("admin.people.invite.they_get_an_email_with")}</p>
        <UseWizard job="add-team-member" />
      </div>
      {reauth.form}
      <form
        className={styles.panel}
        aria-label={t("admin.people.invite.invitation")}
        onSubmit={(event) => void submit(event)}
      >
        <Field
          label={t("admin.people.invite.their_email_address")}
          name="email"
          type="email"
          autoComplete="off"
          value={email}
          onChange={setEmail}
          isRequired
        />
        <div className={styles.label}>
          <label htmlFor="invite-role">{t("admin.people.person.role")}</label>
          <select
            id="invite-role"
            className={styles.select}
            value={role}
            onChange={(event) => {
              setRole(event.target.value);
            }}
          >
            <option value="">
              {system ? t("people.invite.role_later") : t("admin.people.person.choose_a_role")}
            </option>
            {grantable.map((r) => (
              <option key={r.role} value={r.role}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        {role === "" && system ? null : (
          <div className={styles.label}>
            <label htmlFor="invite-site">{t("admin.people.person.site")}</label>
            <select
              id="invite-site"
              className={styles.select}
              value={site}
              onChange={(event) => {
                setPicked(event.target.value);
              }}
            >
              <option value="">{t("admin.people.person.choose_a_site")}</option>
              {sites.map((id) => (
                <option key={id} value={id}>
                  {names.get(id) ?? t("admin.people.person.a_site_you_manage")}
                </option>
              ))}
              {system ? (
                <option value={EVERY_SITE}>{t("admin.people.person.every_site")}</option>
              ) : null}
            </select>
          </div>
        )}
        <div className={styles.label}>
          <label htmlFor="invite-life">{t("admin.people.invite.the_link_works_for")}</label>
          <select
            id="invite-life"
            className={styles.select}
            value={days}
            onChange={(event) => {
              setDays(event.target.value);
            }}
          >
            {[1, 3, 7, 14].map((d) => (
              <option key={d} value={String(d)}>
                {t("admin.people.invite.n_days", { value: d })}
              </option>
            ))}
          </select>
        </div>
        <div className={styles.actions}>
          <Button
            type="submit"
            variant="primary"
            isDisabled={busy || email.trim() === "" || incomplete}
          >
            {t("admin.people.invite.send_the_invitation")}
          </Button>
        </div>
        <div aria-live="polite">
          {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
        </div>
      </form>
      <TextLink href="/people">{t("admin.people.invite.back_to_people")}</TextLink>
    </>
  );
}
