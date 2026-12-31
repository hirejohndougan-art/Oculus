/**
 * Site settings › Google and Microsoft accounts (S-655, D-801): the site's
 * managers let visitors sign in with one, or stop it; a system manager
 * enters the organization's own details for each first (a recent sign-in,
 * asked for here when the server wants one). The secret is typed once and
 * never shown again. The server decides who may do what.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";

interface Provider {
  readonly provider: "google" | "microsoft";
  readonly ready: boolean;
  readonly on: boolean;
  /** The address to register with it for this site; null when the site has none. */
  readonly callback: string | null;
  readonly details?: {
    readonly clientId: string;
    readonly secretHint: string;
    readonly version: number;
  };
}

interface Providers {
  readonly providers: readonly Provider[];
  readonly canEdit: boolean;
}

const NAMES = { google: "Google", microsoft: "Microsoft" } as const;
const keyOf = (siteId: string) => ["site", siteId, "visitor-providers"] as const;

export function VisitorProvidersPanel(props: { readonly siteId: string }) {
  const { siteId } = props;
  const read = useQuery({
    queryKey: keyOf(siteId),
    queryFn: () =>
      api<Providers>(`/api/sites/${encodeURIComponent(siteId)}/visitor-providers`, {
        site: siteId,
      }),
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (read.data === undefined) {
    return read.error === null ? null : (
      <Note tone="amber" alert>
        {problemText(read.error)}
      </Note>
    );
  }
  return (
    <section className={records.panel} aria-labelledby="visitor-providers-title">
      <h2 id="visitor-providers-title" className={records.sectionTitle}>
        {t("visitor_providers.title")}
      </h2>
      <p className={records.meta}>{t("visitor_providers.help")}</p>
      <p className={records.meta}>{t("visitor_providers.site_off")}</p>
      {read.data.providers.map((p) => (
        <OneProvider key={p.provider} siteId={siteId} provider={p} canEdit={read.data.canEdit} />
      ))}
    </section>
  );
}

function OneProvider(props: {
  readonly siteId: string;
  readonly provider: Provider;
  readonly canEdit: boolean;
}) {
  const { siteId, canEdit } = props;
  const p = props.provider;
  const provider = NAMES[p.provider];
  const queries = useQueryClient();
  const [open, setOpen] = useState<"details" | "remove">();
  const change = useMutation({
    mutationFn: (on: boolean) =>
      api<Providers>(`/api/sites/${encodeURIComponent(siteId)}/visitor-providers/${p.provider}`, {
        method: "PUT",
        body: { on },
        site: siteId,
      }),
    onSuccess: (reply) => {
      queries.setQueryData(keyOf(siteId), reply);
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/system/visitor-providers/${p.provider}`, { method: "DELETE" }),
    onSuccess: async () => {
      setOpen(undefined);
      await queries.invalidateQueries({ queryKey: keyOf(siteId) });
    },
  });
  const reauth = useReauthenticated(t("visitor_providers.reauth"));
  return (
    <div role="group" aria-label={provider}>
      <p aria-live="polite">
        {t(
          p.on
            ? "visitor_providers.on"
            : p.ready
              ? "visitor_providers.off"
              : "visitor_providers.not_ready",
          { provider },
        )}
      </p>
      <Problems error={change.error ?? remove.error} />
      <div className={records.actions}>
        {p.ready ? (
          <Button
            variant={p.on ? "secondary" : "primary"}
            isDisabled={change.isPending}
            onPress={() => {
              change.mutate(!p.on);
            }}
          >
            {t(p.on ? "visitor_providers.turn_off" : "visitor_providers.turn_on", { provider })}
          </Button>
        ) : null}
        {canEdit && open === undefined ? (
          <Button
            variant="link"
            onPress={() => {
              setOpen("details");
            }}
          >
            {t(p.ready ? "visitor_providers.change" : "visitor_providers.enter", { provider })}
          </Button>
        ) : null}
        {canEdit && p.ready && open === undefined ? (
          <Button
            variant="link"
            onPress={() => {
              setOpen("remove");
            }}
          >
            {t("visitor_providers.remove", { provider })}
          </Button>
        ) : null}
        {open === "remove" ? (
          <>
            <Button
              variant="secondary"
              isDisabled={remove.isPending}
              onPress={() => {
                void reauth
                  .run(async () => {
                    await remove.mutateAsync();
                  })
                  .catch(() => undefined);
              }}
            >
              {t("visitor_providers.remove_confirm", { provider })}
            </Button>
            <Button
              variant="link"
              onPress={() => {
                setOpen(undefined);
              }}
            >
              {t("visitor_providers.cancel")}
            </Button>
          </>
        ) : null}
      </div>
      {reauth.form}
      {open === "details" ? (
        <Details
          siteId={siteId}
          provider={p}
          onDone={() => {
            setOpen(undefined);
          }}
        />
      ) : null}
    </div>
  );
}

function Details(props: {
  readonly siteId: string;
  readonly provider: Provider;
  readonly onDone: () => void;
}) {
  const p = props.provider;
  const provider = NAMES[p.provider];
  const queries = useQueryClient();
  const [clientId, setClientId] = useState(p.details?.clientId ?? "");
  const [secret, setSecret] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api(`/api/system/visitor-providers/${p.provider}`, {
        method: "PUT",
        body: {
          clientId,
          version: p.details?.version ?? 0,
          ...(secret === "" ? {} : { clientSecret: secret }),
        },
      }),
    onSuccess: async () => {
      setSecret("");
      await queries.invalidateQueries({ queryKey: keyOf(props.siteId) });
      props.onDone();
    },
  });
  const reauth = useReauthenticated(t("visitor_providers.reauth"));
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
      <form onSubmit={submit} aria-label={t("visitor_providers.form", { provider })} noValidate>
        <p className={records.meta}>{t("visitor_providers.shared")}</p>
        <Note tone={p.callback === null ? "amber" : "blue"}>
          {p.callback === null
            ? t("visitor_providers.no_callback")
            : t("visitor_providers.callback", { provider, address: p.callback })}
        </Note>
        {p.provider === "microsoft" ? (
          <Note tone="blue">{t("visitor_providers.microsoft_claims")}</Note>
        ) : null}
        <TextInput
          label={t("visitor_providers.client_id")}
          value={clientId}
          onChange={setClientId}
          maxLength={200}
          isRequired
        />
        <TextInput
          label={t("visitor_providers.secret")}
          value={secret}
          onChange={setSecret}
          maxLength={1000}
          isRequired={p.details === undefined}
          help={
            p.details === undefined
              ? t("visitor_providers.secret_help")
              : t("visitor_providers.secret_kept", { hint: p.details.secretHint })
          }
        />
        <Problems error={save.error} />
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("visitor_providers.save")}
          </Button>
          <Button variant="secondary" onPress={props.onDone}>
            {t("visitor_providers.cancel")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}
