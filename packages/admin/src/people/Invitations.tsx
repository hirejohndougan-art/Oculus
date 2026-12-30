/** "Invited, not here yet" on People, Manage (S-3330): sent again, or withdrawn. */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { inviteProblem } from "./inviteProblem";
import styles from "./People.module.css";
import { useReauthenticated } from "./Reauth";
import { Confirm, INVITATIONS_KEY, grantText, useRoleNames } from "./shared";
import { when, type WaitingInvitation } from "./types";

export function Invitations(props: { readonly sites: ReadonlyMap<string, string> }) {
  const queries = useQueryClient();
  const reauth = useReauthenticated();
  const roleNames = useRoleNames();
  const [asking, setAsking] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ tone: "green" | "amber"; text: string }>();
  const list = useQuery({
    queryKey: INVITATIONS_KEY,
    queryFn: () => api<{ invitations: readonly WaitingInvitation[] }>("/api/invitations"),
  }).data?.invitations;
  if (list === undefined || (list.length === 0 && said === undefined)) return null;

  async function act(change: () => Promise<string>) {
    setBusy(true);
    setSaid(undefined);
    try {
      await reauth.run(async () => {
        try {
          const text = await change();
          setAsking(undefined);
          setSaid({ tone: "green", text });
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setSaid({
            tone: "amber",
            text:
              error instanceof ApiError && error.status === 404
                ? t("people.waiting.gone")
                : inviteProblem(error),
          });
        }
        await queries.invalidateQueries({ queryKey: INVITATIONS_KEY });
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="waiting-title">
      <h2 id="waiting-title" className={styles.panelTitle}>
        {t("people.waiting.title")}
      </h2>
      <div aria-live="polite">
        {said === undefined ? null : <Note tone={said.tone}>{said.text}</Note>}
      </div>
      {reauth.form}
      <ul className={styles.list}>
        {list.map((i) => (
          <li key={i.invitationId} className={styles.listItem}>
            <span>
              <strong>{i.email}</strong>{" "}
              {i.grant === null
                ? t("admin.people.people_list.no_role")
                : grantText(i.grant, props.sites, roleNames)}
            </span>
            <span className={styles.muted}>
              {t("people.waiting.until", { name: i.invitedBy, when: when(i.expiresAt) })}
            </span>
            <Button
              variant="secondary"
              isDisabled={busy}
              aria-label={t("people.waiting.again_to", { email: i.email })}
              onPress={() =>
                void act(async () => {
                  await api("/api/invitations", {
                    body: {
                      email: i.email,
                      expiresInDays: 7,
                      ...(i.grant === null ? {} : { grant: i.grant }),
                    },
                  });
                  return t("people.waiting.sent_again", { email: i.email });
                })
              }
            >
              {t("people.waiting.again")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              aria-label={t("people.waiting.withdraw_from", { email: i.email })}
              onPress={() => {
                setAsking(i.invitationId);
              }}
            >
              {t("people.waiting.withdraw")}
            </Button>
            {asking === i.invitationId ? (
              <Confirm
                id={`withdraw-${i.invitationId}`}
                title={t("people.waiting.ask", { email: i.email })}
                confirmLabel={t("people.waiting.withdraw")}
                isDisabled={busy}
                onCancel={() => {
                  setAsking(undefined);
                }}
                onConfirm={() =>
                  void act(async () => {
                    await api(`/api/invitations/${encodeURIComponent(i.invitationId)}`, {
                      method: "DELETE",
                    });
                    return t("people.waiting.withdrawn", { email: i.email });
                  })
                }
              >
                <p>{t("people.waiting.ask_help")}</p>
              </Confirm>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
