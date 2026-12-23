/**
 * Site settings › Visitors' sign-in, and a visitor group's members (T-172c,
 * D-658): the site's managers let the public sign in on the site or stop
 * it, put people in its visitor groups by their email address, and make a
 * member a steward, who then adds and removes members on the public site.
 * Visitors are not staff: nothing here gives anyone access to Oculus.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import styles from "../settings/Settings.module.css";

interface SignIn {
  readonly on: boolean;
  /** Whether this server can email visitors their codes. */
  readonly email: boolean;
}

interface Member {
  readonly visitorId: string;
  readonly email: string;
  readonly steward: boolean;
}

const base = (siteId: string) => `/api/sites/${encodeURIComponent(siteId)}`;
const signInKey = (siteId: string) => ["site", siteId, "visitor-sign-in"] as const;

/** Whether the public may sign in on the site (its managers). */
export function useVisitorSignIn(siteId: string) {
  return useQuery({
    queryKey: signInKey(siteId),
    queryFn: () => api<SignIn>(`${base(siteId)}/visitor-sign-in`, { site: siteId }),
    retry: false,
  });
}

export function VisitorSignInPanel(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const now = useVisitorSignIn(siteId);
  const change = useMutation({
    mutationFn: (on: boolean) =>
      api<SignIn>(`${base(siteId)}/visitor-sign-in`, {
        method: "PUT",
        body: { on },
        site: siteId,
      }),
    onSuccess: (reply) => {
      queries.setQueryData(signInKey(siteId), reply);
    },
  });
  if (now.data === undefined) {
    return now.error === null ? null : (
      <Note tone="amber" alert>
        {problemText(now.error)}
      </Note>
    );
  }
  const { on, email } = now.data;
  return (
    <section className={records.panel} aria-labelledby="visitor-sign-in-title">
      <h2 id="visitor-sign-in-title" className={records.sectionTitle}>
        {t("visitors.title")}
      </h2>
      <p className={records.meta}>{t("visitors.help")}</p>
      <p aria-live="polite">{on ? t("visitors.on") : t("visitors.off")}</p>
      {email ? null : <Note tone="amber">{t("visitors.no_email")}</Note>}
      {on ? <p className={records.meta}>{t("visitors.turn_off_help")}</p> : null}
      <Problems error={change.error} />
      <div className={records.actions}>
        <Button
          variant={on ? "secondary" : "primary"}
          isDisabled={change.isPending}
          onPress={() => {
            change.mutate(!on);
          }}
        >
          {on ? t("visitors.turn_off") : t("visitors.turn_on")}
        </Button>
      </div>
    </section>
  );
}

/** One group's members, read when opened. */
export function GroupMembers(props: {
  readonly siteId: string;
  readonly groupId: string;
  readonly name: string;
}) {
  const { siteId, groupId, name } = props;
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="link"
        aria-expanded={open}
        aria-label={
          open ? t("visitors.hide_members", { name }) : t("visitors.members_of", { name })
        }
        onPress={() => {
          setOpen(!open);
        }}
      >
        {t("visitors.members")}
      </Button>
      {open ? <MemberList siteId={siteId} groupId={groupId} name={name} /> : null}
    </>
  );
}

function MemberList(props: {
  readonly siteId: string;
  readonly groupId: string;
  readonly name: string;
}) {
  const { siteId, groupId, name } = props;
  const address = `${base(siteId)}/visitor-groups/${encodeURIComponent(groupId)}/members`;
  const key = ["site", siteId, "visitor-groups", groupId, "members"] as const;
  const queries = useQueryClient();
  const [email, setEmail] = useState("");
  const members = useQuery({
    queryKey: key,
    queryFn: async () => (await api<{ members: Member[] }>(address, { site: siteId })).members,
    retry: false,
  });
  const change = useMutation({
    mutationFn: (
      wanted:
        | { readonly add: string }
        | { readonly steward: boolean; readonly of: string }
        | { readonly remove: string },
    ) =>
      "add" in wanted
        ? api<{ members: Member[] }>(address, {
            method: "POST",
            body: { email: wanted.add },
            site: siteId,
          })
        : "remove" in wanted
          ? api<{ members: Member[] }>(`${address}/${encodeURIComponent(wanted.remove)}`, {
              method: "DELETE",
              site: siteId,
            })
          : api<{ members: Member[] }>(`${address}/${encodeURIComponent(wanted.of)}`, {
              method: "PUT",
              body: { steward: wanted.steward },
              site: siteId,
            }),
    onSuccess: (reply, wanted) => {
      queries.setQueryData(key, reply.members);
      if ("add" in wanted) setEmail("");
    },
  });
  if (members.data === undefined) {
    return members.error === null ? null : (
      <Note tone="amber" alert>
        {problemText(members.error)}
      </Note>
    );
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    change.mutate({ add: email.trim() });
  }
  return (
    <div role="group" aria-label={t("visitors.members_of", { name })}>
      {members.data.length === 0 ? (
        <p className={records.meta}>{t("visitors.none")}</p>
      ) : (
        <ul className={styles.fieldList}>
          {members.data.map((m) => (
            <li key={m.visitorId}>
              {m.email}
              {m.steward ? <span className={records.meta}> · {t("visitors.steward")}</span> : null}
              <div className={records.actions}>
                <Button
                  variant="link"
                  isDisabled={change.isPending}
                  onPress={() => {
                    change.mutate({ steward: !m.steward, of: m.visitorId });
                  }}
                >
                  {t(m.steward ? "visitors.end_steward" : "visitors.make_steward", {
                    email: m.email,
                  })}
                </Button>
                <Button
                  variant="link"
                  isDisabled={change.isPending}
                  onPress={() => {
                    change.mutate({ remove: m.visitorId });
                  }}
                >
                  {t("visitors.remove", { email: m.email })}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit}>
        <Field
          label={t("visitors.email")}
          help={t("visitors.email_help")}
          name="member-email"
          type="email"
          value={email}
          onChange={setEmail}
          maxLength={254}
          isRequired
        />
        <Problems error={change.error} />
        {change.isSuccess ? (
          <div aria-live="polite">
            <Note tone="green">{t("visitors.saved")}</Note>
          </div>
        ) : null}
        <Button type="submit" isDisabled={change.isPending || email.trim() === ""}>
          {t("visitors.add")}
        </Button>
      </form>
    </div>
  );
}
