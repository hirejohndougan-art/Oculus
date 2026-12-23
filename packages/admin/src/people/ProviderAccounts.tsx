/**
 * The accounts at the sign-in providers a person is tied to (S-444, D-742):
 * which provider and since when, with a way to untie one when their account
 * there changed or the first sign-in tied the wrong one. System managers
 * only; shown only for someone who has one.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "./People.module.css";
import { Confirm } from "./shared";
import { when } from "./types";

interface Account {
  readonly providerId: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly linkedAt: string;
}

export function ProviderAccounts(props: {
  /** `/api/people/<id>`. */
  readonly path: string;
  /** Runs a change and says what happened (Person's), asking for re-entry when needed. */
  readonly act: (change: () => Promise<string>) => Promise<void>;
  readonly isBusy: boolean;
}) {
  const queries = useQueryClient();
  const key = ["person-provider-accounts", props.path] as const;
  const accounts = useQuery({
    queryKey: key,
    queryFn: () => api<{ accounts: readonly Account[] }>(`${props.path}/sign-in-accounts`),
  });
  const [open, setOpen] = useState<string>();
  const list = accounts.data?.accounts ?? [];
  if (list.length === 0) return null;
  return (
    <section className={styles.panel} aria-labelledby="provider-accounts-title">
      <h2 id="provider-accounts-title" className={styles.panelTitle}>
        {t("people.provider_accounts.title")}
      </h2>
      <p className={styles.muted}>{t("people.provider_accounts.lead")}</p>
      <ul className={styles.list}>
        {list.map((a) => (
          <li key={a.providerId} className={styles.listItem}>
            <span>{a.label}</span>
            <span className={styles.muted}>
              {t("people.provider_accounts.tied", { when: when(a.linkedAt) })}
              {a.enabled ? null : <> · {t("people.provider_accounts.off")}</>}
            </span>
            <Button
              variant="secondary"
              onPress={() => {
                setOpen(a.providerId);
              }}
            >
              {t("people.provider_accounts.untie")}
            </Button>
            {open === a.providerId ? (
              <Confirm
                id={`untie-${a.providerId}`}
                title={t("people.provider_accounts.untie_title", { label: a.label })}
                confirmLabel={t("people.provider_accounts.untie_label")}
                isDisabled={props.isBusy}
                onCancel={() => {
                  setOpen(undefined);
                }}
                onConfirm={() =>
                  void props.act(async () => {
                    await api(
                      `${props.path}/sign-in-accounts/${encodeURIComponent(a.providerId)}/untie`,
                      { body: {} },
                    );
                    setOpen(undefined);
                    await queries.invalidateQueries({ queryKey: key });
                    return t("people.provider_accounts.untied", { label: a.label });
                  })
                }
              >
                <p>{t("people.provider_accounts.untie_body", { label: a.label })}</p>
              </Confirm>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
