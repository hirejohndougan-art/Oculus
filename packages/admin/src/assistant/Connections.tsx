/**
 * The Claude connector in the admin (T-128, D-240).
 *
 * - `ConnectClaude` (`/connect-claude/:requestId`): "Sign in with Oculus".
 *   Claude's app sent the person here; they choose how much Claude may do
 *   (read, build or full, never more than their Claude level), confirm
 *   it's them if their sign-in isn't recent, and are sent back to Claude's
 *   app with a one-time code (Allow) or a refusal (Cancel). Without a
 *   request (`/connect-claude?problem=`), what went wrong.
 * - `ConnectionsList`: connections with a Disconnect button: the person's
 *   own (`/claude-connections`) or everyone's (System settings › Claude).
 * - The sign-in return: someone who isn't signed in is sent to sign in
 *   first; `rememberConnectReturn` keeps where to come back to, and the
 *   home page (`connectReturn`) brings them back.
 */
import { useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Label, RadioButton, RadioField, RadioGroup } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import frame from "../frame/Frame.module.css";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import styles from "../settings/Settings.module.css";
import { t } from "../i18n";

type Access = "read" | "build" | "full";

interface ConnectRequest {
  readonly requestId: string;
  readonly clientName: string;
  readonly returnsTo: string;
  readonly connector: boolean;
  readonly level:
    | { readonly reach: "none" }
    | { readonly reach: "system" }
    | {
        readonly reach: "sites";
        readonly sites: readonly string[];
        readonly abilities: readonly string[];
      };
}

export interface Connection {
  readonly id: string;
  readonly displayName: string;
  readonly clientName: string;
  readonly access: Access;
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  readonly endedAt: string | null;
}

const RETURN_KEY = "oculus.connectReturn";
const RETURN_PATH = /^\/connect-claude\/[0-9a-f-]{36}$/;

/** Keeps `path` to come back to after signing in (a connect page only). */
export function rememberConnectReturn(path: string): void {
  if (!RETURN_PATH.test(path)) return;
  try {
    sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // No storage (a private window): the person opens the link from Claude again.
  }
}

/** The connect page to go back to after signing in, once; or undefined. */
export function connectReturn(): string | undefined {
  try {
    const path = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return path !== null && RETURN_PATH.test(path) ? path : undefined;
  } catch {
    return undefined;
  }
}

export const ACCESS_CHOICES: readonly { id: Access; label: string; help: string }[] = [
  {
    id: "read",
    label: "Read only",
    help: "Search and read records, sites, files and Problems. No changes.",
  },
  {
    id: "build",
    label: "Read and make changes",
    help: "Also create and edit records and drafts. Nothing is published or deleted.",
  },
  {
    id: "full",
    label: "Everything my Claude level allows",
    help: "Also publish, withdraw, delete and change site settings. Claude asks you before each of these.",
  },
];

const PROBLEMS: Readonly<Record<string, string>> = {
  unknown_app:
    "Oculus doesn't know the app that sent you here. Remove the Oculus connector in Claude and add it again.",
  wrong_address:
    "The app asked to send you back somewhere it didn't register. Nothing was connected.",
  bad_request:
    "The app's request was incomplete or used a sign-in method Oculus doesn't allow. Nothing was connected.",
};

function levelText(level: ConnectRequest["level"]): string {
  if (level.reach === "system") return "everything you may do yourself";
  if (level.reach === "sites") {
    return `${String(level.sites.length)} chosen site${level.sites.length === 1 ? "" : "s"}, with the abilities your system manager ticked`;
  }
  return "nothing";
}

export function ConnectClaude() {
  const { requestId = "" } = useParams();
  const [search] = useSearchParams();
  const problem = search.get("problem");
  const [access, setAccess] = useState<Access>("build");
  const [leaving, setLeaving] = useState(false);
  const read = useQuery({
    queryKey: ["connect-claude", requestId],
    queryFn: () => api<ConnectRequest>(`/api/connector/requests/${requestId}`),
    enabled: requestId !== "",
    retry: false,
    refetchOnWindowFocus: false,
  });
  const reauth = useReauthenticated("To connect Claude to your account");
  const decide = useMutation({
    mutationFn: (allow: boolean) =>
      api<{ redirect: string }>(
        `/api/connector/requests/${requestId}/${allow ? "allow" : "refuse"}`,
        { method: "POST", body: allow ? { access } : {} },
      ),
    onSuccess: (reply) => {
      // Back to Claude's app, which finishes connecting (only an address the
      // app registered, checked by the server; never one from this page).
      setLeaving(true);
      window.location.assign(reply.redirect);
    },
  });

  if (requestId === "") {
    return (
      <div>
        <h1 className={frame.pageTitle}>{t("admin.assistant.connections.connect_claude")}</h1>
        <Note tone="amber">
          {PROBLEMS[problem ?? ""] ??
            t("admin.assistant.connections.there_is_no_connection_request")}
        </Note>
      </div>
    );
  }
  if (read.data === undefined) {
    return (
      <div>
        <h1 className={frame.pageTitle}>{t("admin.assistant.connections.connect_claude")}</h1>
        {read.error === null ? (
          <p role="status">{t("admin.assistant.connections.loading")}</p>
        ) : (
          <Note tone="amber">
            {read.error instanceof ApiError && read.error.status === 404
              ? t("admin.assistant.connections.this_request_has_expired_or")
              : problemText(read.error)}
          </Note>
        )}
      </div>
    );
  }
  const r = read.data;
  const off = !r.connector;
  const noLevel = r.level.reach === "none";
  return (
    <>
      <div>
        <h1 className={frame.pageTitle}>
          {t("admin.assistant.connections.connect_claude_to_oculus")}
        </h1>
        <p className={frame.lead}>
          <strong>{r.clientName}</strong> wants to work in Oculus as you. When you allow it, you go
          back to <strong>{r.returnsTo}</strong>.
        </p>
      </div>
      <section className={records.panel} aria-labelledby="connect-access">
        <h2 id="connect-access" className={records.sectionTitle}>
          {t("admin.assistant.connections.what_claude_may_do")}
        </h2>
        {off ? (
          <Note tone="amber">{t("admin.assistant.connections.the_claude_connector_is_off")}</Note>
        ) : noLevel ? (
          <Note tone="amber">{t("admin.assistant.connections.you_don_t_have_a")}</Note>
        ) : (
          <>
            <p className={records.lead}>
              {t("admin.assistant.connections.claude_can_never_do_more")} {levelText(r.level)}.
              Sites with a site password stay locked to it. Everything it does is in the Claude
              action log.
            </p>
            <RadioGroup
              value={access}
              onChange={(v) => {
                setAccess(v as Access);
              }}
              className={styles.fieldList}
            >
              <Label className={records.sectionTitle}>
                {t("admin.assistant.connections.access")}
              </Label>
              {ACCESS_CHOICES.map((c) => (
                <RadioField key={c.id} value={c.id}>
                  <RadioButton className={styles.check}>
                    <span className={styles.box} aria-hidden="true" />
                    <span>
                      <strong>{c.label}</strong>
                      <br />
                      <span className={records.meta}>{c.help}</span>
                    </span>
                  </RadioButton>
                </RadioField>
              ))}
            </RadioGroup>
          </>
        )}
        {decide.error === null ? null : (
          <Note tone="amber" alert>
            {problemText(decide.error)}
          </Note>
        )}
        <div className={records.actions}>
          {off || noLevel ? null : (
            <Button
              variant="primary"
              isDisabled={decide.isPending || leaving}
              onPress={() => {
                void reauth
                  .run(async () => {
                    await decide.mutateAsync(true);
                  })
                  .catch(() => undefined);
              }}
            >
              {t("admin.assistant.connections.allow")}
            </Button>
          )}
          <Button
            variant="secondary"
            isDisabled={decide.isPending || leaving}
            onPress={() => {
              decide.mutate(false);
            }}
          >
            {t("admin.assistant.connections.cancel")}
          </Button>
        </div>
        {leaving ? (
          <p role="status">{t("admin.assistant.connections.going_back_to_claude")}</p>
        ) : null}
      </section>
      {reauth.form}
    </>
  );
}

/** Connections with Disconnect: the person's own, or (`everyone`) the organization's. */
export function ConnectionsList(props: { readonly everyone?: boolean }) {
  const everyone = props.everyone === true;
  const key = ["claude-connections", everyone] as const;
  const queries = useQueryClient();
  const read = useQuery({
    queryKey: key,
    queryFn: () =>
      api<{ connections: readonly Connection[] }>(
        `/api/connector/connections${everyone ? "?everyone=1" : ""}`,
      ),
  });
  const end = useMutation({
    mutationFn: (id: string) => api(`/api/connector/connections/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ["claude-connections"] });
    },
  });
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.assistant.connections.loading")}</p>
    ) : (
      <Note tone="amber">{problemText(read.error)}</Note>
    );
  }
  if (read.data.connections.length === 0)
    return <p>{t("admin.assistant.connections.no_connections")}</p>;
  return (
    <>
      <table className={records.table}>
        <thead>
          <tr>
            {everyone ? <th scope="col">{t("admin.assistant.connections.person")}</th> : null}
            <th scope="col">{t("admin.assistant.connections.app")}</th>
            <th scope="col">{t("admin.assistant.connections.access")}</th>
            <th scope="col">{t("admin.assistant.connections.connected")}</th>
            <th scope="col">{t("admin.assistant.connections.last_used")}</th>
            <th scope="col" aria-label={t("admin.assistant.connections.disconnect")} />
          </tr>
        </thead>
        <tbody>
          {read.data.connections.map((c) => (
            <tr key={c.id}>
              {everyone ? <td>{c.displayName}</td> : null}
              <td>{c.clientName}</td>
              <td>{ACCESS_CHOICES.find((a) => a.id === c.access)?.label ?? c.access}</td>
              <td>{new Date(c.createdAt).toLocaleString()}</td>
              <td>
                {c.lastUsedAt === null
                  ? t("admin.assistant.connections.never")
                  : new Date(c.lastUsedAt).toLocaleString()}
              </td>
              <td>
                {c.endedAt === null ? (
                  <Button
                    variant="secondary"
                    isDisabled={end.isPending}
                    onPress={() => {
                      end.mutate(c.id);
                    }}
                  >
                    {t("admin.assistant.connections.disconnect")}
                  </Button>
                ) : (
                  `Ended ${new Date(c.endedAt).toLocaleDateString()}`
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {end.error === null ? null : <Note tone="amber">{problemText(end.error)}</Note>}
    </>
  );
}

/** `/claude-connections`: the person's own. */
export function MyConnections() {
  return (
    <>
      <div>
        <h1 className={frame.pageTitle}>{t("admin.assistant.connections.claude_connections")}</h1>
        <p className={frame.lead}>
          {t("admin.assistant.connections.claude_apps_you_connected_to")}
        </p>
      </div>
      <section
        className={records.panel}
        aria-label={t("admin.assistant.connections.your_connections")}
      >
        <ConnectionsList />
      </section>
    </>
  );
}
