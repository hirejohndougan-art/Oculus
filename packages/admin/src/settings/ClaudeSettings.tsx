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
    return read.error === null ? <p role="status">Loading…</p> : <Problems error={read.error} />;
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
          Claude
        </h2>
        <p className={records.lead}>
          Claude, Anthropic&apos;s AI, can help staff catalog records, attach files, publish, set up
          sites and build the public sites, and look into problems Oculus finds in itself. It only
          ever does what the person asking may do, and only what you allow below for that person.
          Changes wait for the person to press Confirm.
        </p>
        <Note tone="amber">
          When Claude is on, what it reads to help someone (records, staff-only fields and, if you
          allow it, donor details) is sent to Anthropic&apos;s service over an encrypted connection.
          Leave out &quot;Donors, accessions and deeds&quot; for anyone whose Claude shouldn&apos;t
          see donors.
        </Note>
        <Check
          label="Claude is on for this organization"
          isSelected={enabled}
          onChange={setEnabled}
        />
        <div className={records.grid}>
          <Choice
            label="Model"
            value={model}
            options={MODELS}
            onChange={(v) => {
              setModel(v as Model);
            }}
          />
          <Choice
            label="Ask the person first"
            value={confirm}
            options={CONFIRMS}
            onChange={(v) => {
              setConfirm(v as Confirm);
            }}
            help="Publishing, withdrawing, deleting, removing files, uploads, site settings and public pages always ask first."
          />
          <TextInput
            label={stored.key === null ? "Anthropic API key" : "Replace the API key"}
            value={apiKey}
            onChange={setApiKey}
            maxLength={500}
            errors={needsKey ? ["Add an API key before turning Claude on."] : []}
            help={
              stored.key === null
                ? "From console.anthropic.com. It is stored encrypted and never shown again."
                : `A key ending in ${stored.key.hint} is stored (since ${new Date(stored.key.setAt).toLocaleDateString()}). Leave this empty to keep it.`
            }
          />
        </div>
        {stored.key === null ? null : (
          <Check
            label="Remove the stored key (turns Claude off)"
            isSelected={removeKey}
            onChange={setRemoveKey}
          />
        )}
        <h3 className={records.sectionTitle}>Claude connector</h3>
        <p className={records.lead}>
          Lets staff connect Claude&apos;s own apps (claude.ai, the desktop and phone apps, Claude
          Code) to Oculus, each signing in with their Oculus account (&quot;Sign in with
          Oculus&quot;). It needs no API key: Claude works on each person&apos;s own Claude plan.
          The same levels below decide what it may do, and each person chooses read-only, changes,
          or everything when they connect.
        </p>
        <Check
          label="Staff can connect Claude's apps to Oculus"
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
        <div aria-live="polite">{save.isSuccess ? <Note tone="green">Saved.</Note> : null}</div>
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            Save Claude settings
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
        Connected Claude apps
      </h2>
      <p className={records.meta}>
        Everyone&apos;s connections. Disconnect one and it stops at once. A password change, a
        disabled account or a removed membership also ends a person&apos;s connections.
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
        Who can use Claude, and for what
      </h2>
      <p className={records.lead}>
        Nobody can use Claude until you give them a level. &quot;Whole system&quot; lets Claude do
        everything that person may do themselves (for a system manager, System settings too).
        &quot;Chosen sites&quot; keeps it to those sites and the abilities you tick; it can always
        read records there.
      </p>
      {read.data === undefined ? (
        read.error === null ? (
          <p role="status">Loading…</p>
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
          {person.systemManager ? " · system manager" : ""}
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
            <legend className={records.legend}>Sites</legend>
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
            <legend className={records.legend}>What Claude may do there (besides reading)</legend>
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
        What Claude has done
      </h2>
      <p className={records.meta}>
        The latest 50 actions, newest first. Records and changes also show in each record&apos;s
        history.
      </p>
      {read.data === undefined ? (
        read.error === null ? (
          <p role="status">Loading…</p>
        ) : (
          <Problems error={read.error} />
        )
      ) : read.data.actions.length === 0 ? (
        <p>Nothing yet.</p>
      ) : (
        <table className={records.table}>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">For</th>
              <th scope="col">What</th>
              <th scope="col">Confirmed</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {read.data.actions.map((a) => (
              <tr key={a.id}>
                <td>{new Date(a.at).toLocaleString()}</td>
                <td>{a.displayName}</td>
                <td>{a.tool.replaceAll("_", " ")}</td>
                <td>{a.confirmed === null ? "not needed" : a.confirmed ? "yes" : "no"}</td>
                <td>{OUTCOMES[a.outcome] ?? a.outcome.replaceAll("_", " ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
