/**
 * The steps T-190b1 adds to "Set up a site step by step" (D-615): ID
 * numbers, rights and publishing, and the look. Each calls the route its
 * settings screen calls, so the same permission checks, recent sign-in,
 * versions and change log apply; nothing here decides what the server
 * doesn't. Part of the site-setup chunk, fetched when that screen opens.
 *
 * - **ID numbers** (`GET`/`PUT /api/identifier-types/:key`, as Settings › ID
 *   numbers): the organization's numbering styles with the first number each
 *   gives out, and a new style (a fixed start and a running number, or the
 *   year and a number) with its first number shown as it is typed. A new
 *   type is never reused (`all_time`) and staff only, as a new one made on
 *   the ID numbers screen; its key is made from its name.
 * - **Rights and publishing**: the organization's approval step (`GET`/`PUT
 *   /api/organization/approval-step`, as Settings › Publishing, with a recent
 *   sign-in), the site's rights choices (the Site settings section itself),
 *   and what the accessibility check does.
 * - **The look**: the installed themes and the starter themes not installed
 *   yet; choosing one installs it if needed (`POST
 *   /api/themes/starters/:key`), saves it as the site's theme draft and
 *   publishes just the theme, as the Themes tab's Apply does, with the
 *   accessibility check's warnings shown and confirmed first.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Swatch } from "../sitedesign/Swatch";
import type {
  InstalledTheme,
  SiteDesignDraft,
  SiteThemeView,
  ThemeDraftView,
} from "../sitedesign/types";
import { RightsChoicesSection } from "../sitesettings/RightsChoicesSection";
import { isNewTypeKey, newTypeDraft, typeDraft, typeFromDraft } from "./identifierTypeForm";
import { APPROVAL_STEP_KEY } from "./Publishing";
import { Problems } from "./Settings";
import styles from "./Settings.module.css";
import { confirmationOf, issuesOf, type Confirmation } from "./templateForm";

// ---------------------------------------------------------------------------
// ID numbers

/** The highest number of digits the setup offers (core allows more). */
const MAX_DIGITS = 9;

export type NumberStyle = "prefix" | "year";

/**
 * The first number a style gives out, as the server formats it (core's
 * `formatAutoNumber`): `DPL` and 1 digit is `DPL1`, the year and 3 digits
 * `2026.001`. Undefined while the digits aren't a whole number from 1 to 9.
 */
export function firstNumber(
  style: NumberStyle,
  start: string,
  digits: string,
  year: number,
): string | undefined {
  if (!/^[1-9]$/.test(digits.trim())) return undefined;
  const n = "1".padStart(Number(digits.trim()), "0");
  return style === "year" ? `${String(year)}.${n}` : `${start}${n}`;
}

/** The first number of a stored type, or undefined when it is typed in by staff. */
export function storedFirstNumber(stored: unknown, year: number): string | undefined {
  const draft = typeDraft(stored);
  if (draft.numbering === "none") return undefined;
  if (!/^\d{1,3}$/.test(draft.digits)) return undefined;
  const n = "1".padStart(Number(draft.digits), "0");
  return draft.numbering === "year"
    ? `${String(year)}${draft.separator}${n}`
    : `${draft.prefix}${n}`;
}

/**
 * A key for a new type made from its name (lower-case letters, digits and
 * underscores, starting with a letter: core's key rule), not one of `taken`.
 */
export function keyFromName(name: string, taken: ReadonlySet<string>): string {
  const plain = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .replace(/_+$/, "")
    .slice(0, 50);
  const base = plain === "" ? "number" : plain;
  let key = base;
  for (let i = 2; taken.has(key) || !isNewTypeKey(key); i += 1) key = `${base}_${String(i)}`;
  return key;
}

interface TaggedType {
  readonly type: unknown;
  readonly tag: string;
}

function field(stored: unknown, name: string): string {
  const value =
    typeof stored === "object" && stored !== null
      ? (stored as Record<string, unknown>)[name]
      : undefined;
  return typeof value === "string" ? value : "";
}

export function IdNumbersStep(props: { readonly organizationId: string }) {
  const queries = useQueryClient();
  const key = ["system-identifier-types", props.organizationId] as const;
  const list = useQuery({
    queryKey: key,
    queryFn: async () =>
      (await api<{ identifierTypes: TaggedType[] }>("/api/identifier-types")).identifierTypes,
  });
  const [style, setStyle] = useState<NumberStyle>("prefix");
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [digits, setDigits] = useState("4");
  const [added, setAdded] = useState<string>();
  const year = new Date().getFullYear();
  const preview = firstNumber(style, start.trim(), digits, year);
  const endsInDigit = style === "prefix" && /\p{Nd}$/u.test(start.trim());

  const reauth = useReauthenticated(t("site_setup.reauth"));
  const save = useMutation({
    mutationFn: async (args: { key: string; body: Record<string, unknown> }) =>
      api<TaggedType>(`/api/identifier-types/${args.key}`, {
        method: "PUT",
        body: { identifierType: args.body },
        ifNoneMatch: true,
      }),
    onSuccess: async (_reply, args) => {
      setAdded(field(args.body, "label"));
      setName("");
      setStart("");
      await queries.invalidateQueries({ queryKey: key });
    },
  });

  function add() {
    if (list.data === undefined) return;
    const types = list.data;
    const taken = new Set(types.map((x) => field(x.type, "key")));
    const label = name.trim();
    const draft = {
      ...newTypeDraft(props.organizationId),
      label,
      numbering: style,
      separator: "." as const,
      prefix: start.trim(),
      digits: digits.trim(),
    };
    setAdded(undefined);
    const args = { key: keyFromName(label, taken), body: typeFromDraft(draft) };
    // The server wants a recent sign-in (as Settings › ID numbers should ask too).
    void reauth
      .run(async () => {
        await save.mutateAsync(args);
      })
      .catch(() => undefined);
  }

  const types = list.data ?? [];
  const ready =
    list.data !== undefined &&
    name.trim() !== "" &&
    preview !== undefined &&
    !endsInDigit &&
    (style === "year" || start.trim() !== "");
  return (
    <>
      <p>{t("site_setup.ids_lead")}</p>
      <Problems error={list.error} />
      {list.data === undefined && list.error === null ? (
        <p role="status">{t("common.loading")}</p>
      ) : null}
      {list.data === undefined ? null : types.length === 0 ? (
        <p>{t("site_setup.ids_none")}</p>
      ) : (
        <ul className={styles.setupList} aria-label={t("site_setup.ids_list")}>
          {types.map((x) => {
            const first = storedFirstNumber(x.type, year);
            const label = field(x.type, "label") || field(x.type, "key");
            return (
              <li key={field(x.type, "key")}>
                {first === undefined
                  ? t("site_setup.ids_typed", { name: label })
                  : t("site_setup.ids_auto", { name: label, first })}
              </li>
            );
          })}
        </ul>
      )}
      <form
        className={records.panel}
        aria-labelledby="site-setup-ids-new"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready) add();
        }}
      >
        <h4 id="site-setup-ids-new">{t("site_setup.ids_new")}</h4>
        <TextInput
          label={t("site_setup.ids_name")}
          value={name}
          onChange={setName}
          maxLength={200}
          help={t("site_setup.ids_name_help")}
        />
        <fieldset className={records.fieldset}>
          <legend className={records.legend}>{t("site_setup.ids_style")}</legend>
          {(["prefix", "year"] as const).map((s) => (
            <label key={s} className={styles.check}>
              <input
                type="radio"
                name="site-setup-number-style"
                value={s}
                checked={style === s}
                onChange={() => {
                  setStyle(s);
                }}
              />
              {t(`site_setup.ids_style.${s}`)}
            </label>
          ))}
        </fieldset>
        {style === "prefix" ? (
          <TextInput
            label={t("site_setup.ids_start")}
            value={start}
            onChange={setStart}
            maxLength={40}
            help={t("site_setup.ids_start_help")}
          />
        ) : null}
        <TextInput
          label={t("site_setup.ids_digits")}
          value={digits}
          onChange={setDigits}
          maxLength={1}
          help={t("site_setup.ids_digits_help", { most: MAX_DIGITS })}
        />
        <p role="status" aria-live="polite">
          {endsInDigit
            ? t("site_setup.ids_start_digit")
            : preview === undefined || (style === "prefix" && start.trim() === "")
              ? t("site_setup.ids_preview_waiting")
              : t("site_setup.ids_preview", { first: preview })}
        </p>
        <Problems error={save.error} />
        {added === undefined ? null : (
          <p role="status">{t("site_setup.ids_added", { name: added })}</p>
        )}
        <div className={records.actions}>
          <Button type="submit" variant="secondary" isDisabled={save.isPending || !ready}>
            {t("site_setup.ids_add")}
          </Button>
        </div>
      </form>
      <p className={records.meta}>{t("site_setup.ids_later")}</p>
      {reauth.form}
    </>
  );
}

// ---------------------------------------------------------------------------
// Rights and publishing

interface ApprovalStep {
  readonly required: boolean;
}

export function PublishingStep(props: {
  readonly siteId: string;
  /** The approval step is the organization's: only system managers see it here. */
  readonly systemManager: boolean;
}) {
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("site_setup.reauth"));
  const read = useQuery({
    queryKey: APPROVAL_STEP_KEY,
    queryFn: () => api<ApprovalStep>("/api/organization/approval-step"),
    enabled: props.systemManager,
  });
  const [wanted, setWanted] = useState<boolean>();
  const [saved, setSaved] = useState<boolean>();
  const change = useMutation({
    mutationFn: (required: boolean) =>
      api<ApprovalStep>("/api/organization/approval-step", { method: "PUT", body: { required } }),
    onSuccess: (reply) => {
      setSaved(reply.required);
      queries.setQueryData(APPROVAL_STEP_KEY, reply);
    },
  });
  const required = wanted ?? read.data?.required ?? false;
  return (
    <>
      {props.systemManager ? (
        <section className={records.panel} aria-labelledby="site-setup-approval">
          <h4 id="site-setup-approval">{t("site_setup.approval_title")}</h4>
          <Problems error={read.error} />
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={required}
              disabled={read.data === undefined}
              onChange={(event) => {
                setWanted(event.currentTarget.checked);
                setSaved(undefined);
              }}
            />
            {t("site_setup.approval_on")}
          </label>
          <p className={records.meta}>{t("site_setup.approval_help")}</p>
          <Problems error={change.error} />
          {saved === undefined ? null : (
            <p role="status">
              {saved ? t("site_setup.approval_saved_on") : t("site_setup.approval_saved_off")}
            </p>
          )}
          <div className={records.actions}>
            <Button
              variant="secondary"
              isDisabled={
                change.isPending || read.data === undefined || required === read.data.required
              }
              onPress={() => {
                void reauth
                  .run(async () => {
                    await change.mutateAsync(required);
                  })
                  .catch(() => undefined);
              }}
            >
              {t("site_setup.approval_save")}
            </Button>
          </div>
        </section>
      ) : null}
      <RightsChoicesSection siteId={props.siteId} />
      <p className={records.meta}>{t("site_setup.rights_default")}</p>
      <Note tone="blue">{t("site_setup.accessibility")}</Note>
      <p className={records.meta}>{t("site_setup.publishing_later")}</p>
      {reauth.form}
    </>
  );
}

// ---------------------------------------------------------------------------
// The look

interface Starter {
  readonly key: string;
  readonly name: string;
  readonly description?: string;
  readonly colors?: Readonly<Record<string, string>>;
}

/** A theme the step offers: installed, or a starter installed when chosen. */
export interface LookChoice {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly colors: Readonly<Record<string, string>>;
  readonly installed: boolean;
}

/** The installed themes first, then the starters not installed yet, each key once. */
export function lookChoices(
  installed: readonly InstalledTheme[],
  starters: readonly Starter[],
): LookChoice[] {
  const out: LookChoice[] = installed.map(({ theme }) => ({
    key: theme.key,
    name: theme.name,
    description: theme.description ?? "",
    colors: theme.colors,
    installed: true,
  }));
  const seen = new Set(out.map((c) => c.key));
  for (const s of starters) {
    if (seen.has(s.key)) continue;
    seen.add(s.key);
    out.push({
      key: s.key,
      name: s.name,
      description: s.description ?? "",
      colors: s.colors ?? {},
      installed: false,
    });
  }
  return out;
}

const SWATCH_ROLES = ["page", "surface", "accent", "headerBackground", "text"] as const;

export function LookStep(props: {
  readonly siteId: string;
  /** Only system managers install the starter themes (T-081c). */
  readonly systemManager: boolean;
  readonly onChosen: (name: string) => void;
}) {
  const { siteId } = props;
  const queries = useQueryClient();
  const reauth = useReauthenticated(t("site_setup.reauth"));
  const site = encodeURIComponent(siteId);
  const themes = useQuery({
    queryKey: ["themes"],
    queryFn: async () => (await api<{ themes: InstalledTheme[] }>("/api/themes")).themes,
  });
  const starters = useQuery({
    queryKey: ["themes", "starters"],
    queryFn: async () => (await api<{ starters: Starter[] }>("/api/themes/starters")).starters,
    enabled: props.systemManager,
    retry: false,
  });
  const live = useQuery({
    queryKey: ["site", siteId, "theme"],
    queryFn: () =>
      api<{ settings: (SiteThemeView & { unreadableTheme?: string }) | null }>(
        `/api/sites/${site}/theme`,
      ),
  });
  const [picked, setPicked] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [warnings, setWarnings] = useState<Confirmation>();
  const [done, setDone] = useState<string>();

  const current = live.data?.settings ?? null;
  const currentKey =
    current !== null && current.unreadableTheme === undefined ? current.themeKey : undefined;
  const choices = lookChoices(themes.data ?? [], starters.data ?? []);
  const chosenKey = picked ?? currentKey ?? choices[0]?.key;
  const chosen = choices.find((c) => c.key === chosenKey);

  /** Publishes just the theme's draft, at `version` (read again when not known). */
  async function publish(version: number | undefined, confirm?: Confirmation["confirm"]) {
    if (version === undefined) {
      const draft = await api<{ draft: SiteDesignDraft }>(`/api/sites/${site}/design`);
      version = draft.draft.theme?.settings.version;
    }
    await api<{ published: string[] }>(`/api/sites/${site}/design/publish`, {
      body: confirm === undefined ? { only: ["theme"] } : { only: ["theme"], confirm },
      ifMatchDraft: version === undefined ? "d" : `d-theme.${String(version)}`,
    });
  }

  /** Runs a change with the recent sign-in; any other refusal is shown on the step. */
  function attempt(change: () => Promise<void>, name: string) {
    setError(undefined);
    setWarnings(undefined);
    setDone(undefined);
    setBusy(true);
    // Refreshed inside the change, so a run again after the password form refreshes too.
    const refresh = async () => {
      await Promise.all([
        queries.invalidateQueries({ queryKey: ["themes"] }),
        queries.invalidateQueries({ queryKey: ["site", siteId, "theme"] }),
        queries.invalidateQueries({ queryKey: ["site", siteId, "design"] }),
      ]);
    };
    void reauth
      .run(async () => {
        setBusy(true);
        try {
          await change();
          setDone(name);
          props.onChosen(name);
        } catch (caught) {
          if (caught instanceof ApiError && caught.code === "reauthentication_required") {
            throw caught;
          }
          if (caught instanceof ApiError && caught.code === "confirmation_required") {
            setWarnings(confirmationOf(issuesOf(caught.body)));
          } else {
            setError(caught);
          }
        } finally {
          setBusy(false);
          await refresh();
        }
      })
      .catch(() => undefined);
  }

  function useIt() {
    // The site's own adjustments go with the theme: never sent before they are read (S-1534).
    if (chosen === undefined || live.data === undefined) return;
    const choice = chosen;
    attempt(async () => {
      if (!choice.installed) {
        await api(`/api/themes/starters/${encodeURIComponent(choice.key)}`, { body: {} });
      }
      const draft = await api<{ draft: SiteDesignDraft }>(`/api/sites/${site}/design`);
      const theme = draft.draft.theme;
      const saved = await api<{ theme: ThemeDraftView }>(`/api/sites/${site}/design/theme`, {
        method: "PUT",
        body: { themeKey: choice.key, adjustments: current?.adjustments ?? {} },
        ...(theme === null ? { ifNoneMatch: true } : { ifMatch: theme.settings.version }),
      });
      await publish(saved.theme.settings.version);
    }, choice.name);
  }

  return (
    <>
      <p>{t("site_setup.look_lead")}</p>
      <Problems error={themes.error ?? live.error} />
      {themes.data === undefined && themes.error === null ? (
        <p role="status">{t("common.loading")}</p>
      ) : null}
      {choices.length === 0 ? null : (
        <fieldset className={records.fieldset}>
          <legend className={records.legend}>{t("site_setup.look_legend")}</legend>
          <ul className={styles.setupList}>
            {choices.map((c) => (
              <li key={c.key}>
                <label className={styles.check}>
                  <input
                    type="radio"
                    name="site-setup-look"
                    value={c.key}
                    checked={chosenKey === c.key}
                    onChange={() => {
                      setPicked(c.key);
                      setDone(undefined);
                      setWarnings(undefined);
                    }}
                  />
                  {c.key === currentKey
                    ? t("site_setup.look_current", { name: c.name })
                    : c.installed
                      ? c.name
                      : t("site_setup.look_starter", { name: c.name })}
                </label>
                <span aria-hidden="true">
                  {SWATCH_ROLES.map((r) => (
                    <Swatch key={r} color={c.colors[r] ?? ""} />
                  ))}
                </span>
                {c.description === "" ? null : <p className={records.meta}>{c.description}</p>}
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <Problems error={error} />
      {warnings === undefined ? null : (
        <div role="alert">
          <Note tone="amber">
            {t("site_setup.look_warnings", { name: chosen?.name ?? "" })}
            <ul className={records.issues}>
              {warnings.messages.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </Note>
          <div className={records.actions}>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                const confirm = warnings.confirm;
                attempt(() => publish(undefined, confirm), chosen?.name ?? "");
              }}
            >
              {t("site_setup.look_anyway")}
            </Button>
          </div>
        </div>
      )}
      {done === undefined ? null : (
        <p role="status">{t("site_setup.look_saved", { name: done })}</p>
      )}
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={
            busy || live.data === undefined || chosen === undefined || chosen.key === currentKey
          }
          onPress={useIt}
        >
          {t("site_setup.look_use")}
        </Button>
      </div>
      <p className={records.meta}>{t("site_setup.look_later")}</p>
      {reauth.form}
    </>
  );
}
