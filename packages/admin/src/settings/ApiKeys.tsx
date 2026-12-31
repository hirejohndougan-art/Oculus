/**
 * System settings › API keys (T-162b2, D-350): read-only keys for other
 * people's projects. Make one (named for who it is for, at a scale of the
 * public routes' limits; its secret is shown this once and never again),
 * list them (never a secret), and revoke one. System managers only, after
 * a recent sign-in; the server checks every step.
 */
import { useState, type SubmitEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";
import { tx } from "../tx";

interface ApiKey {
  readonly id: string;
  readonly name: string;
  readonly hint: string;
  readonly rateScale: number;
  readonly createdAt: string;
  readonly revokedAt: string | null;
}

const KEYS = ["api-keys"] as const;

export function ApiKeys() {
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: KEYS,
    queryFn: () => api<{ keys: ApiKey[] }>("/api/system/api-keys"),
  });
  const reauth = useReauthenticated(t("admin.settings.api_keys.to_make_or_revoke_api_keys"));
  const [name, setName] = useState("");
  const [scale, setScale] = useState("1");
  const [secret, setSecret] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function send(work: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await reauth.run(async () => {
        try {
          await work();
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setProblem(problemText(error));
        } finally {
          await queries.invalidateQueries({ queryKey: KEYS });
        }
      });
    } finally {
      setBusy(false);
    }
  }

  function make(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    setSecret(undefined);
    const body = { name: name.trim(), rateScale: Number(scale), confirm: true };
    void send(async () => {
      const made = await api<{ secret: string }>("/api/system/api-keys", {
        method: "POST",
        body,
      });
      setSecret(made.secret);
      setName("");
    });
  }

  function revoke(key: ApiKey) {
    void send(async () => {
      await api(`/api/system/api-keys/${encodeURIComponent(key.id)}/revoke`, {
        method: "POST",
        body: { confirm: true },
      });
    });
  }

  return (
    <>
      <SettingsTitle>{t("admin.settings.api_keys.api_keys")}</SettingsTitle>
      <p>
        {tx("admin.settings.api_keys.a_key_lets_another_project_read", {
          name: <code> {t("admin.settings.api_keys.x_oculus_api_key")} </code>,
        })}
      </p>
      {list.isPending ? (
        <p role="status">{t("admin.settings.api_keys.loading_keys")}</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          {t("admin.settings.api_keys.the_keys_couldn_t_be_loaded", {
            problem: problemText(list.error),
          })}
        </Note>
      ) : list.data.keys.length === 0 ? (
        <p>{t("admin.settings.api_keys.no_keys_yet")}</p>
      ) : (
        <div className={records.tableWrap}>
          <table className={records.table}>
            <caption>{t("admin.settings.api_keys.api_keys_newest_first")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.settings.api_keys.for")}</th>
                <th scope="col">{t("admin.settings.api_keys.ends_in")}</th>
                <th scope="col">{t("admin.settings.api_keys.limits")}</th>
                <th scope="col">{t("admin.settings.api_keys.made")}</th>
                <th scope="col">{t("admin.settings.api_keys.state")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.keys.map((k) => (
                <tr key={k.id}>
                  <td>{k.name}</td>
                  <td>…{k.hint}</td>
                  <td>
                    {t("admin.settings.api_keys.n_times_an_address", { rateScale: k.rateScale })}
                  </td>
                  <td>{k.createdAt.slice(0, 10)}</td>
                  <td>
                    {k.revokedAt === null ? (
                      <Button
                        variant="secondary"
                        isDisabled={busy}
                        onPress={() => {
                          revoke(k);
                        }}
                      >
                        {t("admin.settings.api_keys.revoke_the_key_for_name", { name: k.name })}
                      </Button>
                    ) : (
                      t("admin.settings.api_keys.revoked_revoked_at", {
                        revokedAt: k.revokedAt.slice(0, 10),
                      })
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form onSubmit={make} aria-labelledby="new-api-key">
        <h3 id="new-api-key">{t("admin.settings.api_keys.make_a_key")}</h3>
        <TextInput
          label={t("admin.settings.api_keys.who_it_is_for")}
          value={name}
          onChange={setName}
          isRequired
        />
        <Choice
          label={t("admin.settings.api_keys.its_limits")}
          value={scale}
          onChange={setScale}
          options={[1, 2, 5, 10].map((n) => ({
            id: String(n),
            label: t("admin.settings.api_keys.n_times_one_address", { n }),
          }))}
        />
        <Button variant="primary" type="submit" isDisabled={busy || name.trim() === ""}>
          {busy ? t("admin.settings.api_keys.making") : t("admin.settings.api_keys.make_the_key")}
        </Button>
      </form>
      <div role="status">
        {secret === undefined ? null : (
          <Note tone="green">
            {tx("admin.settings.api_keys.the_new_key_shown_this_once", {
              name: <code>{secret}</code>,
            })}
          </Note>
        )}
      </div>
      <div role="alert">{problem === undefined ? null : <Note tone="amber">{problem}</Note>}</div>
      {reauth.form}
    </>
  );
}
