/**
 * System settings › Claude (T-107c; T-107a, D-210): the on/off switch, the
 * Anthropic API key, the model and when Claude asks first; each person's
 * level; and what Claude has done.
 *
 * The server decides who may (system managers, a recent sign-in, asked for
 * here when the server wants one) and checks everything. The key is typed
 * once and never shown again: the page shows only its last four characters.
 */
import { useState, type SubmitEvent } from "react";
import { useOutletContext } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { useReauthenticated } from "../people/Reauth";
import { Problems, type SettingsContext } from "./Settings";
import { ConnectionsList } from "../assistant/Connections";
import styles from "./Settings.module.css";
import { t } from "../i18n";

type Model = "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5";
type Confirm = "every_change" | "risky_only";

interface StoredClaude {
  readonly settings: {
    readonly enabled: boolean;
    readonly model: Model;
    readonly confirm: Confirm;
    readonly connector?: boolean;
  };
  readonly key: { readonly hint: string; readonly setAt: string } | null;
  readonly version: number;
}

export type Level =
  | { readonly reach: "none" }
  | { readonly reach: "system" }
  | {
      readonly reach: "sites";
      readonly sites: readonly string[];
      readonly abilities: readonly string[];
    };

interface PersonLevel {
  readonly userId: string;
  readonly displayName: string;
  readonly email: string;
  readonly systemManager: boolean;
  readonly level: Level;
}

interface Action {
  readonly id: string;
  readonly displayName: string;
  readonly tool: string;
  readonly confirmed: boolean | null;
  readonly outcome: string;
  readonly at: string;
}

const KEY = ["claude-settings"] as const;
const LEVELS_KEY = ["claude-levels"] as const;
const ACTIONS_KEY = ["claude-actions"] as const;

const MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (most capable)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (faster)" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (fastest)" },
];
const CONFIRMS = [
  { id: "every_change", label: "Before every change (safest)" },
  { id: "risky_only", label: "Only before risky changes" },
];
export const ABILITIES: readonly { id: string; label: string }[] = [
  { id: "catalog", label: "Make and change records" },
  { id: "files", label: "Upload and attach files" },
  { id: "publish", label: "Publish and withdraw" },
  { id: "delete", label: "Delete records" },
  { id: "donors", label: "Donors, accessions and deeds" },
  { id: "site_setup", label: "Site settings, design and public pages" },
  { id: "people", label: "People's roles on the site" },
];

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

export function ClaudeSettings() {
  const read = useQuery({
    queryKey: KEY,
    queryFn: () => api<StoredClaude>("/api/system/assistant"),
    refetchOnWindowFocus: false,
  });
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.claude_settings.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  return (
    <>
      <SwitchForm key={read.data.version} stored={read.data} />
      {read.data.settings.enabled || read.data.settings.connector === true ? <Levels /> : null}
      {read.data.settings.connector === true ? <AllConnections /> : null}
      <Activity />
    </>
  );
}

function SwitchForm(props: { readonly stored: StoredClaude }) {
  const { stored } = props;
  const queries = useQueryClient();
  const [enabled, setEnabled] = useState(stored.settings.enabled);
  const [model, setModel] = useState<Model>(stored.settings.model);
  const [confirm, setConfirm] = useState<Confirm>(stored.settings.confirm);
  const [connector, setConnector] = useState(stored.settings.connector === true);
  const [apiKey, setApiKey] = useState("");
  const [removeKey, setRemoveKey] = useState(false);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        settings: { enabled: removeKey ? false : enabled, model, confirm, connector },
        ...(removeKey ? { apiKey: null } : apiKey.trim() === "" ? {} : { apiKey: apiKey.trim() }),
      };
      return stored.version === 0
        ? api<StoredClaude>("/api/system/assistant", { method: "PUT", body, ifNoneMatch: true })
        : api<StoredClaude>("/api/system/assistant", {
            method: "PUT",
            body,
            ifMatch: stored.version,
          });
    },
    onSuccess: (reply) => {
      queries.setQueryData(KEY, reply);
      void queries.invalidateQueries({ queryKey: ["claude-me"] });
    },
  });
  const reauth = useReauthenticated("To change the Claude settings");
  function submit(event: SubmitEvent) {
    event.preventDefault();
    void reauth
      .run(async () => {
        await save.mutateAsync();
      })
      .catch(() => undefined);
  }
  const needsKey = save.error instanceof ApiError && save.error.code === "key_required";
  return (
    <>
      <form
        className={records.panel}
        onSubmit={submit}
        aria-labelledby="claude-settings"
        noValidate
      >
        <h2 id="claude-settings" className={records.sectionTitle}>
          {t("admin.settings.claude_settings.claude")}
        </h2>
        <p className={records.lead}>
          {t("admin.settings.claude_settings.claude_anthropic_s_ai_can")}
        </p>
        <Note tone="amber">{t("admin.settings.claude_settings.when_claude_is_on_what")}</Note>
        <Check
          label={t("admin.settings.claude_settings.claude_is_on_for_this")}
          isSelected={enabled}
          onChange={setEnabled}
        />
        <div className={records.grid}>
          <Choice
            label={t("admin.settings.claude_settings.model")}
            value={model}
            options={MODELS}
            onChange={(v) => {
              setModel(v as Model);
            }}
          />
          <Choice
            label={t("admin.settings.claude_settings.ask_the_person_first")}
            value={confirm}
            options={CONFIRMS}
            onChange={(v) => {
              setConfirm(v as Confirm);
            }}
            help={t(
              "admin.settings.claude_settings.publishing_withdrawing_deleting_removing_files",
            )}
          />
          <TextInput
            label={
              stored.key === null
                ? t("admin.settings.claude_settings.anthropic_api_key")
                : t("admin.settings.claude_settings.replace_the_api_key")
            }
            value={apiKey}
            onChange={setApiKey}
            maxLength={500}
            errors={needsKey ? ["Add an API key before turning Claude on."] : []}
            help={
              stored.key === null
                ? t("admin.settings.claude_settings.from_console_anthropic_com_it")
                : `A key ending in ${stored.key.hint} is stored (since ${new Date(stored.key.setAt).toLocaleDateString()}). Leave this empty to keep it.`
            }
          />
        </div>
        {stored.key === null ? null : (
          <Check
            label={t("admin.settings.claude_settings.remove_the_stored_key_turns")}
            isSelected={removeKey}
            onChange={setRemoveKey}
          />
        )}
        <h3 className={records.sectionTitle}>
          {t("admin.settings.claude_settings.claude_connector")}
        </h3>
        <p className={records.lead}>
          {t("admin.settings.claude_settings.lets_staff_connect_claude_s")}
        </p>
        <Check
          label={t("admin.settings.claude_settings.staff_can_connect_claude_s")}
          isSelected={connector}
          onChange={setConnector}
        />
        {connector ? (
          <Note tone="blue">
            In Claude, open Settings › Connectors › Add custom connector and enter{" "}
            <strong>{`${window.location.origin}/api/mcp`}</strong>. Leave the advanced settings
            empty. What Claude reads to help someone is sent to Anthropic under that person&apos;s
            own Claude account.
          </Note>
        ) : null}
        {needsKey ? null : <Problems error={save.error} />}
        <div aria-live="polite">
          {save.isSuccess ? (
            <Note tone="green">{t("admin.settings.claude_settings.saved")}</Note>
          ) : null}
        </div>
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("admin.settings.claude_settings.save_claude_settings")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}

function AllConnections() {
  return (
    <section className={records.panel} aria-labelledby="claude-connections">
      <h2 id="claude-connections" className={records.sectionTitle}>
        {t("admin.settings.claude_settings.connected_claude_apps")}
      </h2>
      <p className={records.meta}>
        {t("admin.settings.claude_settings.everyone_s_connections_disconnect_one")}
      </p>
      <ConnectionsList everyone />
    </section>
  );
}

function Levels() {
  const read = useQuery({
    queryKey: LEVELS_KEY,
    queryFn: () => api<{ people: readonly PersonLevel[] }>("/api/system/assistant/levels"),
  });
  return (
    <section className={records.panel} aria-labelledby="claude-levels">
      <h2 id="claude-levels" className={records.sectionTitle}>
        {t("admin.settings.claude_settings.who_can_use_claude_and")}
      </h2>
      <p className={records.lead}>
        {t("admin.settings.claude_settings.nobody_can_use_claude_until")}
      </p>
      {read.data === undefined ? (
        read.error === null ? (
          <p role="status">{t("admin.settings.claude_settings.loading")}</p>
        ) : (
          <Problems error={read.error} />
        )
      ) : (
        <ul className={styles.fieldList}>
          {read.data.people.map((p) => (
            <PersonRow key={`${p.userId}:${JSON.stringify(p.level)}`} person={p} />
          ))}
        </ul>
      )}
    </section>
  );
}

function PersonRow(props: { readonly person: PersonLevel }) {
  const { me } = useOutletContext<SettingsContext>();
  const queries = useQueryClient();
  const { person } = props;
  const sites = me.sites.filter((s) => s.organizationId === me.organizationId);
  const [reach, setReach] = useState<Level["reach"]>(person.level.reach);
  const [chosen, setChosen] = useState<readonly string[]>(
    person.level.reach === "sites" ? person.level.sites : [],
  );
  const [abilities, setAbilities] = useState<readonly string[]>(
    person.level.reach === "sites" ? person.level.abilities.filter((a) => a !== "read") : [],
  );
  const save = useMutation({
    mutationFn: () =>
      api<{ level: Level }>(`/api/system/assistant/levels/${person.userId}`, {
        method: "PUT",
        body: {
          level: reach === "sites" ? { reach, sites: chosen, abilities } : { reach },
        },
      }),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: LEVELS_KEY });
    },
  });
  const reauth = useReauthenticated(`To change ${person.displayName}'s Claude level`);
  const toggle = (list: readonly string[], id: string, on: boolean) =>
    on ? [...list.filter((x) => x !== id), id] : list.filter((x) => x !== id);
  return (
    <li className={styles.fieldCard}>
      <div className={styles.fieldHead}>
        <span className={styles.fieldName}>{person.displayName}</span>
        <span className={styles.muted}>
          {person.email}
          {person.systemManager ? t("admin.settings.claude_settings.system_manager") : ""}
        </span>
      </div>
      <Choice
        label={`Claude level for ${person.displayName}`}
        value={reach}
        options={[
          { id: "none", label: "No Claude" },
          { id: "sites", label: "Chosen sites" },
          { id: "system", label: "Whole system" },
        ]}
        onChange={(v) => {
          setReach(v as Level["reach"]);
        }}
      />
      {reach === "sites" ? (
        <>
          <fieldset className={records.fieldset}>
            <legend className={records.legend}>{t("admin.settings.claude_settings.sites")}</legend>
            <div className={styles.checks}>
              {sites.map((s) => (
                <Check
                  key={s.siteId}
                  label={s.siteName}
                  isSelected={chosen.includes(s.siteId)}
                  onChange={(on) => {
                    setChosen((c) => toggle(c, s.siteId, on));
                  }}
                />
              ))}
            </div>
          </fieldset>
          <fieldset className={records.fieldset}>
            <legend className={records.legend}>
              {t("admin.settings.claude_settings.what_claude_may_do_there")}
            </legend>
            <div className={styles.checks}>
              {ABILITIES.map((a) => (
                <Check
                  key={a.id}
                  label={a.label}
                  isSelected={abilities.includes(a.id)}
                  onChange={(on) => {
                    setAbilities((c) => toggle(c, a.id, on));
                  }}
                />
              ))}
            </div>
          </fieldset>
        </>
      ) : null}
      <Problems error={save.error} />
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={save.isPending || (reach === "sites" && chosen.length === 0)}
          onPress={() => {
            void reauth
              .run(async () => {
                await save.mutateAsync();
              })
              .catch(() => undefined);
          }}
        >
          {`Save level for ${person.displayName}`}
        </Button>
      </div>
      {reauth.form}
    </li>
  );
}

const OUTCOMES: Readonly<Record<string, string>> = {
  ok: "done",
  cancelled: "cancelled by the person",
  not_permitted: "refused: not allowed",
  unknown_tool: "refused: no such tool",
  not_uploaded: "upload failed",
};

function Activity() {
  const read = useQuery({
    queryKey: ACTIONS_KEY,
    queryFn: () => api<{ actions: readonly Action[] }>("/api/assistant/actions"),
  });
  return (
    <section className={records.panel} aria-labelledby="claude-activity">
      <h2 id="claude-activity" className={records.sectionTitle}>
        {t("admin.settings.claude_settings.what_claude_has_done")}
      </h2>
      <p className={records.meta}>
        {t("admin.settings.claude_settings.the_latest_50_actions_newest")}
      </p>
      {read.data === undefined ? (
        read.error === null ? (
          <p role="status">{t("admin.settings.claude_settings.loading")}</p>
        ) : (
          <Problems error={read.error} />
        )
      ) : read.data.actions.length === 0 ? (
        <p>{t("admin.settings.claude_settings.nothing_yet")}</p>
      ) : (
        <table className={records.table}>
          <thead>
            <tr>
              <th scope="col">{t("admin.settings.claude_settings.when")}</th>
              <th scope="col">{t("admin.settings.claude_settings.for")}</th>
              <th scope="col">{t("admin.settings.claude_settings.what")}</th>
              <th scope="col">{t("admin.settings.claude_settings.confirmed")}</th>
              <th scope="col">{t("admin.settings.claude_settings.result")}</th>
            </tr>
          </thead>
          <tbody>
            {read.data.actions.map((a) => (
              <tr key={a.id}>
                <td>{new Date(a.at).toLocaleString()}</td>
                <td>{a.displayName}</td>
                <td>{a.tool.replaceAll("_", " ")}</td>
                <td>
                  {a.confirmed === null
                    ? t("admin.settings.claude_settings.not_needed")
                    : a.confirmed
                      ? t("admin.settings.claude_settings.yes")
                      : t("admin.settings.claude_settings.no")}
                </td>
                <td>{OUTCOMES[a.outcome] ?? a.outcome.replaceAll("_", " ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
