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
import { tx } from "../tx";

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

export const ACCESS_CHOICES: readonly { id: Access; label: string; help: string }[] = [
  {
    id: "read",
    get label() {
      return t("admin.assistant.connections.read_only");
    },
    get help() {
      return t("admin.assistant.connections.search_and_read_records_sites_files");
    },
  },
  {
    id: "build",
    get label() {
      return t("admin.assistant.connections.read_and_make_changes");
    },
    get help() {
      return t("admin.assistant.connections.also_create_and_edit_records_and");
    },
  },
  {
    id: "full",
    get label() {
      return t("admin.assistant.connections.everything_my_claude_level_allows");
    },
    get help() {
      return t("admin.assistant.connections.also_publish_withdraw_delete_and_change");
    },
  },
];

const PROBLEMS: Readonly<Record<string, string>> = {
  get unknown_app() {
    return t("admin.assistant.connections.oculus_doesn_t_know_the_app");
  },
  get wrong_address() {
    return t("admin.assistant.connections.the_app_asked_to_send_you");
  },
  get bad_request() {
    return t("admin.assistant.connections.the_app_s_request_was_incomplete");
  },
};

function levelText(level: ConnectRequest["level"]): string {
  if (level.reach === "system")
    return t("admin.assistant.connections.everything_you_may_do_yourself");
  if (level.reach === "sites") {
    return t("admin.assistant.connections.n_chosen_sites_with_the_abilities", {
      sites: level.sites.length,
    });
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
  const reauth = useReauthenticated(
    t("admin.assistant.connections.to_connect_claude_to_your_account"),
  );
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
          {tx("admin.assistant.connections.name_wants_to_work_in_oculus", {
            name: <strong>{r.clientName}</strong>,
            name2: <strong>{r.returnsTo}</strong>,
          })}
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
              {t("admin.assistant.connections.what_level_sites_with_a_site", {
                what: t("admin.assistant.connections.claude_can_never_do_more"),
                level: levelText(r.level),
              })}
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
                  t("admin.assistant.connections.ended_to_locale_date_string", {
                    toLocaleDateString: new Date(c.endedAt).toLocaleDateString(),
                  })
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
