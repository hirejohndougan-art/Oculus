/**
 * Settings › Sign-in rules › Sign in with your organization's accounts
 * (T-156b; T-156a, D-417): the install's OpenID Connect providers. A system
 * manager adds one (name, issuer, client ID, client secret, email domains),
 * turns it on or off, changes or removes it. The server decides who may (a
 * recent sign-in, asked for here when it wants one) and checks everything;
 * the secret is typed once and never shown again (its last four only).
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { t } from "../i18n";
import { Problems } from "./Settings";
import styles from "./Settings.module.css";

export interface SignInProvider {
  readonly id: string;
  readonly label: string;
  readonly issuer: string;
  readonly clientId: string;
  readonly secretHint: string;
  readonly emailDomains: readonly string[];
  readonly trustUnverifiedEmail: boolean;
  readonly enabled: boolean;
  readonly version: number;
}

const KEY = ["sign-in-providers"] as const;

/** Where each provider sends people back to (provider-sign-in.ts). */
export const CALLBACK_PATH = "/api/sign-in/provider/callback";

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <CheckboxField isSelected={props.isSelected} onChange={props.onChange}>
      <CheckboxButton className={styles.check}>
        <span className={styles.box} aria-hidden="true" />
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

export function SignInProviders() {
  const read = useQuery({
    queryKey: KEY,
    queryFn: () =>
      api<{ providers: readonly SignInProvider[]; max: number }>("/api/system/sign-in-providers"),
    refetchOnWindowFocus: false,
  });
  // `undefined`: no form open; `null`: adding; else the provider being changed.
  const [editing, setEditing] = useState<SignInProvider | null>();
  const providers = read.data?.providers ?? [];
  return (
    <section className={records.panel} aria-labelledby="sign-in-providers">
      <h2 id="sign-in-providers" className={records.sectionTitle}>
        {t("settings.providers.title")}
      </h2>
      <p className={records.lead}>{t("settings.providers.lead")}</p>
      <Note tone="blue">
        {t("settings.providers.callback", {
          address: `${window.location.origin}${CALLBACK_PATH}`,
        })}
      </Note>
      {read.data === undefined ? (
        read.error === null ? (
          <p role="status">{t("settings.providers.loading")}</p>
        ) : (
          <Problems error={read.error} />
        )
      ) : providers.length === 0 ? (
        <p className={records.meta}>{t("settings.providers.none")}</p>
      ) : (
        <ul aria-label={t("settings.providers.title")}>
          {providers.map((p) => (
            <ProviderRow
              key={`${p.id}-${String(p.version)}`}
              provider={p}
              onEdit={() => {
                setEditing(p);
              }}
            />
          ))}
        </ul>
      )}
      {editing === undefined ? (
        <div className={records.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setEditing(null);
            }}
          >
            {t("settings.providers.add")}
          </Button>
        </div>
      ) : (
        <ProviderForm
          key={editing === null ? "new" : `${editing.id}-${String(editing.version)}`}
          provider={editing}
          onDone={() => {
            setEditing(undefined);
          }}
        />
      )}
    </section>
  );
}

function ProviderRow(props: { readonly provider: SignInProvider; readonly onEdit: () => void }) {
  const { provider } = props;
  const queries = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const remove = useMutation({
    mutationFn: () => api(`/api/system/sign-in-providers/${provider.id}`, { method: "DELETE" }),
    onSuccess: () => queries.invalidateQueries({ queryKey: KEY }),
  });
  const reauth = useReauthenticated(t("settings.providers.reauth"));
  return (
    <li>
      <strong>{provider.label}</strong>{" "}
      <span className={records.meta}>
        {provider.enabled ? t("settings.providers.on") : t("settings.providers.off")} ·{" "}
        {t("settings.providers.domains", { domains: provider.emailDomains.join(", ") })} ·{" "}
        {provider.issuer}
      </span>{" "}
      <Button variant="link" onPress={props.onEdit}>
        {t("settings.providers.edit")}
      </Button>{" "}
      {confirming ? (
        <>
          <Button
            variant="link"
            isDisabled={remove.isPending}
            onPress={() => {
              void reauth
                .run(async () => {
                  await remove.mutateAsync();
                })
                .catch(() => undefined);
            }}
          >
            {t("settings.providers.remove_confirm", { label: provider.label })}
          </Button>{" "}
          <Button
            variant="link"
            onPress={() => {
              setConfirming(false);
              remove.reset();
              // A removal waiting for "Confirm it's you" is dropped with it (S-1533).
              reauth.cancel();
            }}
          >
            {t("settings.providers.cancel")}
          </Button>
        </>
      ) : (
        <Button
          variant="link"
          onPress={() => {
            setConfirming(true);
          }}
        >
          {t("settings.providers.remove")}
        </Button>
      )}
      <Problems error={remove.error} />
      {reauth.form}
    </li>
  );
}

function ProviderForm(props: {
  readonly provider: SignInProvider | null;
  readonly onDone: () => void;
}) {
  const before = props.provider;
  const queries = useQueryClient();
  const [label, setLabel] = useState(before?.label ?? "");
  const [issuer, setIssuer] = useState(before?.issuer ?? "");
  const [clientId, setClientId] = useState(before?.clientId ?? "");
  const [secret, setSecret] = useState("");
  const [domains, setDomains] = useState(before?.emailDomains.join(", ") ?? "");
  const [enabled, setEnabled] = useState(before?.enabled ?? true);
  const [trust, setTrust] = useState(before?.trustUnverifiedEmail ?? false);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        label,
        issuer,
        clientId,
        emailDomains: domains.split(/[\s,]+/).filter((d) => d !== ""),
        trustUnverifiedEmail: trust,
        enabled,
        ...(secret === "" ? {} : { clientSecret: secret }),
      };
      return before === null
        ? api<SignInProvider>("/api/system/sign-in-providers", { method: "POST", body })
        : api<SignInProvider>(`/api/system/sign-in-providers/${before.id}`, {
            method: "PUT",
            body,
            ifMatch: before.version,
          });
    },
    onSuccess: async () => {
      setSecret("");
      await queries.invalidateQueries({ queryKey: KEY });
      props.onDone();
    },
    onError: async (error) => {
      // Someone else changed it first: the list says how it is now (S-1533).
      if (error instanceof ApiError && error.status === 412) {
        await queries.invalidateQueries({ queryKey: KEY });
      }
    },
  });
  const reauth = useReauthenticated(t("settings.providers.reauth"));
  function submit(event: SubmitEvent) {
    event.preventDefault();
    void reauth
      .run(async () => {
        await save.mutateAsync();
      })
      .catch(() => undefined);
  }
  return (
    <>
      <form onSubmit={submit} aria-label={before?.label ?? t("settings.providers.add")} noValidate>
        <div className={records.grid}>
          <TextInput
            label={t("settings.providers.label")}
            value={label}
            onChange={setLabel}
            maxLength={80}
            isRequired
          />
          <TextInput
            label={t("settings.providers.issuer")}
            value={issuer}
            onChange={setIssuer}
            maxLength={500}
            isRequired
            help={t("settings.providers.issuer_help")}
          />
          <TextInput
            label={t("settings.providers.client_id")}
            value={clientId}
            onChange={setClientId}
            maxLength={500}
            isRequired
          />
          <TextInput
            label={
              before === null ? t("settings.providers.secret") : t("settings.providers.secret_new")
            }
            value={secret}
            onChange={setSecret}
            maxLength={1000}
            isRequired={before === null}
            help={
              before === null
                ? t("settings.providers.secret_help")
                : t("settings.providers.secret_kept", { hint: before.secretHint })
            }
          />
          <TextInput
            label={t("settings.providers.domains_label")}
            value={domains}
            onChange={setDomains}
            maxLength={2000}
            isRequired
            help={t("settings.providers.domains_help")}
          />
        </div>
        <Check label={t("settings.providers.enabled")} isSelected={enabled} onChange={setEnabled} />
        <Check label={t("settings.providers.trust")} isSelected={trust} onChange={setTrust} />
        {trust ? <Note tone="amber">{t("settings.providers.trust_warning")}</Note> : null}
        <Problems error={save.error} />
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("settings.providers.save")}
          </Button>
          <Button variant="secondary" onPress={props.onDone}>
            {t("settings.providers.cancel")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}
