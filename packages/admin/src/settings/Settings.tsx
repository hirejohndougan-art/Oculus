/**
 * System settings (T-048a, D-019, D-025, D-072): the install-wide settings
 * only system managers change, separate from each site's own settings.
 *
 * - **Sites:** every site of the install by organization; add a site to an
 *   organization; rename one (`POST /api/sites`, `PUT /api/sites/:id`);
 *   set, change or remove the password of a site of the session's
 *   organization (SitePassword.tsx, T-019d3).
 * - **Templates:** the session organization's templates and their fields
 *   (TemplateEditor.tsx).
 * - **ID numbers:** the session organization's identifier types
 *   (IdentifierTypes.tsx, T-047a).
 * - **Custom roles:** the session organization's own roles (CustomRoles.tsx, T-041g1).
 * - **Sign-in rules:** how long a session may sit unused and how long it
 *   lasts at most (`/api/system-settings`, with the version it started from).
 * - **Finding aids:** the session organization's EAD settings: its agency
 *   and country codes, its name and the language of its descriptions
 *   (EadSettings.tsx, S-071c).
 * - **Virus scanning:** whether uploads are scanned, and scanning every
 *   file again (FileScans.tsx, S-040).
 *
 * The server decides who may (system managers only) and needs a recent
 * sign-in for every change; these screens only hide themselves from anyone
 * else and say plainly what the server answered. Email, backups and updates
 * join as their tasks build them (T-040, T-051).
 */
import { Suspense, lazy, useState, type SubmitEvent } from "react";
import { Link, NavLink, Outlet, useOutletContext } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button as AriaButton, CheckboxButton, CheckboxField } from "react-aria-components";
import { Button, Note } from "../components/ui";
import ui from "../components/ui.module.css";
import type { FrameContext } from "../frame/Frame";
import { t } from "../i18n";
import { ME_KEY } from "../frame/useMe";
import { ViewPublicSite } from "../frame/ViewPublicSite";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import type { Me, SiteChoice } from "../types";
import { useReauthenticated } from "../people/Reauth";
import { issueLine, issuesOf } from "./templateForm";
import { SitePassword } from "./SitePassword";
import { PUBLIC_PATHS_KEY, SitePublicPath, type PublicPaths } from "./SitePublicPath";
import styles from "./Settings.module.css";

/** Single sign-on providers (T-156b): its own chunk, loaded with the Sign-in rules. */
const SignInProviders = lazy(() =>
  import("./SignInProviders").then((m) => ({ default: m.SignInProviders })),
);

/** A refusal as plain sentences: the checks' own messages for `422 invalid`. */
export function refusalText(error: unknown): readonly string[] {
  if (error instanceof ApiError) {
    if (error.code === "not_permitted") return ["Only system managers can change this."];
    if (error.code === "invalid") {
      const lines = issuesOf(error.body).map((i) => issueLine(i, []));
      if (lines.length > 0) return lines;
    }
    if (error.code === "not_found") return ["That isn't there any more. Reload the page."];
  }
  return [problemText(error)];
}

export function Problems(props: { readonly error: unknown }) {
  if (props.error === null || props.error === undefined) return null;
  // The password re-entry form answers this one (useReauthenticated).
  if (props.error instanceof ApiError && props.error.code === "reauthentication_required") {
    return null;
  }
  const lines = refusalText(props.error);
  return (
    <div role="alert">
      <Note tone="amber">
        {lines.length === 1 ? (
          lines[0]
        ) : (
          <>
            {"These need fixing:"}
            <ul className={records.issues}>
              {lines.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          </>
        )}
      </Note>
    </div>
  );
}

export interface SettingsContext {
  readonly me: Me;
}

/** The frame of System settings: its title, its tabs and the page under them. */
export function SettingsLayout() {
  const { me } = useOutletContext<FrameContext>();
  if (!me.systemAdmin) {
    return (
      <>
        <h1 className={records.pageTitle}>{t("admin.settings.settings.system_settings")}</h1>
        <Note tone="blue">{t("admin.settings.settings.only_system_managers_can_see")}</Note>
      </>
    );
  }
  const context: SettingsContext = { me };
  return (
    <>
      <div>
        <h1 className={records.pageTitle}>{t("admin.settings.settings.system_settings")}</h1>
        <p className={records.lead}>{t("admin.settings.settings.settings_for_the_whole_of")}</p>
      </div>
      <nav aria-label={t("admin.settings.settings.system_settings")}>
        <ul className={styles.tabs}>
          <li>
            <NavLink className={styles.tab} to="/settings/sites">
              {t("admin.settings.settings.sites")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/templates">
              {t("admin.settings.settings.templates")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/identifier-types">
              {t("admin.settings.settings.id_numbers")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/relationship-types">
              {t("admin.settings.settings.relationships")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/work-stages">
              {t("stages.settings_tab")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/roles">
              {t("admin.settings.settings.custom_roles")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/record-types">
              {t("admin.settings.settings.record_types")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/sign-in">
              {t("admin.settings.settings.sign_in_rules")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/publishing">
              {t("admin.settings.settings.publishing")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/maps">
              {t("admin.settings.settings.maps")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/api-keys">
              {t("admin.settings.settings.api_keys")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/portal">
              {t("settings.tab.portal")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/sync-conflicts">
              {t("settings.tab.sync_conflicts")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/time-zone">
              {t("admin.settings.settings.time_zone")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/finding-aids">
              {t("admin.settings.settings.finding_aids")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/files">
              {t("admin.settings.settings.virus_scanning")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/updates">
              {t("admin.settings.settings.updates")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/removed-files">
              {t("admin.settings.settings.removed_files")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/preservation">
              {t("preservation.formats.tab")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/fixity">
              {t("preservation.fixity.tab")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/bags">
              {t("preservation.bags.tab")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/archivematica">
              {t("preservation.archivematica.tab")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/profiles">
              {t("admin.settings.profiles.tab")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/omeka-import">
              {t("omeka_import.tab")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/backups">
              {t("admin.settings.settings.backups")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/claude">
              {t("admin.settings.settings.claude")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/problems">
              {t("admin.settings.settings.problems")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/health">
              {t("admin.settings.settings.health")}
            </NavLink>
          </li>
          <li>
            <NavLink className={styles.tab} to="/settings/setup">
              {t("setup.menu")}
            </NavLink>
          </li>
        </ul>
      </nav>
      <Outlet context={context} />
    </>
  );
}

/**
 * A secondary button whose accessible name says what it acts on ("Rename
 * Invented archive site") while it shows only the verb.
 */
export function RowButton(props: {
  readonly label: string;
  readonly children: string;
  readonly isDisabled?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <AriaButton
      className={`${ui.button} ${ui.secondary}`}
      aria-label={props.label}
      isDisabled={props.isDisabled ?? false}
      onPress={props.onPress}
    >
      {props.children}
    </AriaButton>
  );
}

/** The organizations a system manager can add a site to: those with sites, and the current one. */
export function organizationsOf(me: Me): readonly { id: string; name: string }[] {
  const out = new Map<string, string>();
  out.set(me.organizationId, me.organizationName);
  for (const s of me.sites)
    if (!out.has(s.organizationId)) out.set(s.organizationId, s.organizationName);
  return [...out].map(([id, name]) => ({ id, name }));
}

function SiteRow(props: {
  readonly site: SiteChoice;
  readonly here: string;
  readonly desktopOpen: boolean;
  /** Sites at a path on the admin's address (S-197): shown when this install serves them. */
  readonly paths?: PublicPaths | undefined;
}) {
  const { site } = props;
  const queries = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(site.siteName);
  const [done, setDone] = useState(false);
  const rename = useMutation({
    mutationFn: (value: string) =>
      api(`/api/sites/${encodeURIComponent(site.siteId)}`, {
        method: "PUT",
        body: { organizationId: site.organizationId, name: value },
      }),
    onSuccess: async () => {
      setEditing(false);
      setDone(true);
      await queries.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  const reauth = useReauthenticated("For changes to sites");
  function submit(event: SubmitEvent) {
    event.preventDefault();
    setDone(false);
    const value = name.trim();
    void reauth
      .run(async () => {
        await rename.mutateAsync(value);
      })
      .catch(() => undefined);
  }
  return (
    <tr>
      <td>
        {editing ? (
          <form onSubmit={submit} className={styles.row}>
            <TextInput
              className={styles.grow}
              label={`New name for ${site.siteName}`}
              value={name}
              onChange={setName}
              maxLength={200}
              isRequired
            />
            <Button type="submit" variant="primary" isDisabled={rename.isPending}>
              {t("admin.settings.settings.save_name")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setEditing(false);
                setName(site.siteName);
                rename.reset();
              }}
            >
              {t("admin.settings.settings.cancel")}
            </Button>
          </form>
        ) : (
          site.siteName
        )}
        {reauth.form}
        <Problems error={rename.error} />
        {done ? <span className={styles.muted}> Renamed.</span> : null}
      </td>
      <td>{site.organizationName}</td>
      {props.paths?.base == null ? null : (
        <td>
          <SitePublicPath site={site} data={props.paths} />
        </td>
      )}
      <td>
        <ViewPublicSite
          siteId={site.siteId}
          siteName={site.siteName}
          publicOrigin={site.publicOrigin}
          place="settings"
          desktopOpen={props.desktopOpen}
          how={props.paths?.base == null}
        />
      </td>
      <td>
        {site.organizationId === props.here ? (
          <SitePassword site={site} />
        ) : (
          <span className={styles.muted}>Switch to {site.organizationName} to manage it</span>
        )}
      </td>
      <td>
        {/* A site's own settings, from here now the settings button goes
            straight to System settings (John, 2026-12-07). */}
        {site.organizationId === props.here ? (
          <Link className={styles.rowLink} to={`/sites/${site.siteId}/settings`}>
            Site settings<span className="visually-hidden">{` for ${site.siteName}`}</span>
          </Link>
        ) : null}{" "}
        {editing ? null : (
          <RowButton
            label={`Rename ${site.siteName}`}
            onPress={() => {
              setEditing(true);
              setDone(false);
            }}
          >
            {t("admin.settings.settings.rename")}
          </RowButton>
        )}
      </td>
    </tr>
  );
}

/** Settings › Sites. */
export function SitesSettings() {
  const { me } = useOutletContext<SettingsContext>();
  const queries = useQueryClient();
  const organizations = organizationsOf(me);
  const [name, setName] = useState("");
  const [organizationId, setOrganizationId] = useState(me.organizationId);
  const [made, setMade] = useState<{ name: string; publicPath: string | null }>();
  const [publicPath, setPublicPath] = useState("");
  // Sites at a path on the admin's address (S-197): one request for the whole list.
  const paths = useQuery({
    queryKey: PUBLIC_PATHS_KEY,
    queryFn: () => api<PublicPaths>("/api/sites/public-paths"),
  });
  const pathBase = paths.data?.base ?? null;
  const create = useMutation({
    mutationFn: (body: { organizationId: string; name: string; publicPath?: string }) =>
      api<{ site: { name: string; publicPath?: string | null } }>("/api/sites", { body }),
    onSuccess: async (reply) => {
      setMade({ name: reply.site.name, publicPath: reply.site.publicPath ?? null });
      setName("");
      setPublicPath("");
      await queries.invalidateQueries({ queryKey: ME_KEY });
      await queries.invalidateQueries({ queryKey: PUBLIC_PATHS_KEY });
    },
  });
  const reauth = useReauthenticated("For changes to sites");
  function submit(event: SubmitEvent) {
    event.preventDefault();
    setMade(undefined);
    const body = {
      organizationId,
      name: name.trim(),
      // Left out: the server makes one from the site's name (S-197).
      ...(publicPath.trim() === "" ? {} : { publicPath: publicPath.trim() }),
    };
    void reauth
      .run(async () => {
        await create.mutateAsync(body);
      })
      .catch(() => undefined);
  }
  return (
    <>
      <section className={records.panel} aria-labelledby="sites-list">
        <h2 id="sites-list" className={records.sectionTitle}>
          {t("admin.settings.settings.sites")}
        </h2>
        <p className={records.meta}>{t("admin.settings.settings.each_site_keeps_its_own")}</p>
        {me.sites.length === 0 ? (
          <p className={records.meta}>{t("admin.settings.settings.there_are_no_sites_yet")}</p>
        ) : (
          <div className={records.tableWrap}>
            <table className={records.table}>
              <thead>
                <tr>
                  <th scope="col">{t("admin.settings.settings.site")}</th>
                  <th scope="col">{t("admin.settings.settings.organization")}</th>
                  {pathBase === null ? null : (
                    <th scope="col">{t("admin.settings.settings.public_address")}</th>
                  )}
                  <th scope="col">{t("admin.settings.settings.public_site")}</th>
                  <th scope="col">{t("admin.settings.settings.password")}</th>
                  <th scope="col">
                    <span className="visually-hidden">{t("admin.settings.settings.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {me.sites.map((site) => (
                  <SiteRow
                    key={site.siteId}
                    site={site}
                    here={me.organizationId}
                    desktopOpen={me.opensPublicSites === "desktop"}
                    paths={paths.data}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <form className={records.panel} onSubmit={submit} aria-labelledby="sites-add">
        <h2 id="sites-add" className={records.sectionTitle}>
          {t("admin.settings.settings.add_a_site")}
        </h2>
        <div className={records.grid}>
          <TextInput
            label={t("admin.settings.settings.site_name")}
            value={name}
            onChange={setName}
            maxLength={200}
            isRequired
            help={t("admin.settings.settings.for_example_digital_archive_you")}
          />
          {pathBase === null ? null : (
            <TextInput
              label={t("admin.settings.settings.public_address_name")}
              value={publicPath}
              onChange={setPublicPath}
              maxLength={40}
              help={`The site's public pages will be at ${pathBase}${publicPath.trim() === "" ? "…" : publicPath.trim()}/. Lower-case letters, digits and single hyphens. Leave it empty to have one made from the site's name. You can change it later.`}
            />
          )}
          {organizations.length > 1 ? (
            <fieldset className={records.fieldset}>
              <legend className={records.legend}>
                {t("admin.settings.settings.organization")}
              </legend>
              {organizations.map((o) => (
                <label key={o.id} className={styles.check}>
                  <input
                    type="radio"
                    name="organization"
                    value={o.id}
                    checked={organizationId === o.id}
                    onChange={() => {
                      setOrganizationId(o.id);
                    }}
                  />
                  {o.name}
                </label>
              ))}
            </fieldset>
          ) : (
            <p className={records.meta}>It will belong to {me.organizationName}.</p>
          )}
        </div>
        <Problems error={create.error} />
        {made === undefined ? null : (
          <div aria-live="polite">
            <Note tone="green">
              Added the site “{made.name}”.{" "}
              {pathBase === null
                ? ""
                : made.publicPath === null
                  ? t("admin.settings.settings.it_has_no_public_address")
                  : `Its public pages are at ${pathBase}${made.publicPath}/. `}
              It starts with draft pages (About, Our Collections, Research, Contact and more), menus
              and a footer: fill in the wording in brackets in Site Design, then publish. Give
              people a role on it next.
            </Note>
          </div>
        )}
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={create.isPending}>
            {t("admin.settings.settings.add_site")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}

export interface StoredSettings {
  readonly settings: {
    sessionIdleMinutes: number;
    sessionAbsoluteMinutes: number;
    /** The map tile provider (T-086b1): not edited here, sent back as read. */
    mapTiles?: unknown;
    /** The two-step rule (T-104a): not edited here, sent back as read. */
    secondStepMethods?: unknown;
    /** Resetting a lost code by email link (S-422): on unless `false`. */
    lostCodeByEmail?: unknown;
  };
  readonly version: number;
}

/** The settings this form doesn't edit, sent back exactly as they were read (T-086b1). */
function kept(stored: StoredSettings): Record<string, unknown> {
  // Every key but the two this form edits (T-104a: the two-step rule too, so
  // saving the session limits never resets it).
  return Object.fromEntries(
    Object.entries(stored.settings).filter(
      ([key]) =>
        key !== "sessionIdleMinutes" &&
        key !== "sessionAbsoluteMinutes" &&
        key !== "secondStepMethods" &&
        key !== "lostCodeByEmail",
    ),
  );
}

export const SETTINGS_KEY = ["system-settings"] as const;

/** Settings › Sign-in rules. */
export function SignInSettings() {
  const [savedVersion, setSavedVersion] = useState<number>();
  const read = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => api<StoredSettings>("/api/system-settings"),
    // The form starts fresh for each version: a background refetch would drop typed edits.
    refetchOnReconnect: false,
  });
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.settings.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  return (
    <SignInForm
      key={read.data.version}
      stored={read.data}
      justSaved={savedVersion === read.data.version}
      onSaved={setSavedVersion}
    />
  );
}

function SignInForm(props: {
  readonly stored: StoredSettings;
  /** The version shown is the one this person just saved (the form is new for each version). */
  readonly justSaved: boolean;
  readonly onSaved: (version: number) => void;
}) {
  const { stored } = props;
  const queries = useQueryClient();
  const [idle, setIdleValue] = useState(String(stored.settings.sessionIdleMinutes));
  const [absolute, setAbsoluteValue] = useState(String(stored.settings.sessionAbsoluteMinutes));
  // The sign-in rule (T-104c, D-215; S-309, D-342): which ways of signing
  // in are allowed, the password alone among them.
  const [methods, setMethodsValue] = useState<readonly SignInMethod[]>(() =>
    methodsOf(stored.settings.secondStepMethods),
  );
  const [methodsProblem, setMethodsProblem] = useState(false);
  // S-422 (D-414): "Lost your code?" by email link, on unless turned off.
  const [lostCode, setLostCodeValue] = useState(stored.settings.lostCodeByEmail !== false);
  const toggle = (method: SignInMethod, on: boolean) => {
    setEdited(true);
    setMethodsProblem(false);
    setMethodsValue((now) => SIGN_IN_METHODS.filter((m) => (m === method ? on : now.includes(m))));
  };
  const [edited, setEdited] = useState(false);
  const saved = props.justSaved && !edited;
  const setIdle = (v: string) => {
    setEdited(true);
    setIdleValue(v);
  };
  const setAbsolute = (v: string) => {
    setEdited(true);
    setAbsoluteValue(v);
  };
  const save = useMutation({
    mutationFn: () =>
      // Version 0 has never been changed: the first change says so.
      stored.version === 0
        ? api<StoredSettings>("/api/system-settings", {
            method: "PUT",
            body: {
              settings: {
                ...kept(stored),
                ...settingsBody(idle, absolute),
                ...methodsBody(stored, methods),
                ...lostCodeBody(stored, lostCode),
              },
            },
            ifNoneMatch: true,
          })
        : api<StoredSettings>("/api/system-settings", {
            method: "PUT",
            body: {
              settings: {
                ...kept(stored),
                ...settingsBody(idle, absolute),
                ...methodsBody(stored, methods),
                ...lostCodeBody(stored, lostCode),
              },
            },
            ifMatch: stored.version,
          }),
    onSuccess: (reply) => {
      props.onSaved(reply.version);
      queries.setQueryData(SETTINGS_KEY, reply);
    },
  });
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  const reauth = useReauthenticated("For changes to the sign-in rules");
  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (methods.length === 0) {
      setMethodsProblem(true);
      return;
    }
    void reauth
      .run(async () => {
        await save.mutateAsync();
      })
      .catch(() => undefined);
  }
  return (
    <>
      <form className={records.panel} onSubmit={submit} aria-labelledby="sign-in-rules">
        <h2 id="sign-in-rules" className={records.sectionTitle}>
          {t("admin.settings.settings.sign_in_rules")}
        </h2>
        <p className={records.meta}>
          {t("admin.settings.settings.these_apply_to_sessions_started")}
        </p>
        <div className={records.grid}>
          <TextInput
            label={t("admin.settings.settings.sign_out_after_this_many")}
            value={idle}
            onChange={setIdle}
            isRequired
            help={t("admin.settings.settings.5_to_720_minutes_30")}
          />
          <TextInput
            label={t("admin.settings.settings.sign_out_after_this_many_2")}
            value={absolute}
            onChange={setAbsolute}
            isRequired
            help={t("admin.settings.settings.60_to_1_440_minutes")}
          />
        </div>
        <fieldset className={records.fieldset} aria-describedby="sign-in-ways-help">
          <legend className={records.legend}>
            {t("admin.settings.settings.ways_people_may_sign_in")}
          </legend>
          {SIGN_IN_METHODS.map((method) => (
            <CheckboxField
              key={method}
              isSelected={methods.includes(method)}
              onChange={(on) => {
                toggle(method, on);
              }}
            >
              <CheckboxButton className={styles.check}>
                <span className={styles.box} aria-hidden="true" />
                {METHOD_LABELS[method]}
              </CheckboxButton>
            </CheckboxField>
          ))}
        </fieldset>
        <p id="sign-in-ways-help" className={records.meta}>
          {t("admin.settings.settings.an_emailed_code_is_easier")}
        </p>
        <CheckboxField
          isSelected={lostCode}
          onChange={(on) => {
            setEdited(true);
            setLostCodeValue(on);
          }}
          aria-describedby="lost-code-help"
        >
          <CheckboxButton className={styles.check}>
            <span className={styles.box} aria-hidden="true" />
            {t("settings.sign_in.lost_code")}
          </CheckboxButton>
        </CheckboxField>
        <p id="lost-code-help" className={records.meta}>
          {t("settings.sign_in.lost_code_help")}
        </p>
        {lostCode ? <Note tone="amber">{t("settings.sign_in.lost_code_warning")}</Note> : null}
        {methods.includes("password") ? (
          <Note tone="amber">{t("admin.settings.settings.with_password_only_allowed_anyone")}</Note>
        ) : null}
        {methodsProblem ? (
          <div role="alert">
            <Note tone="amber">{t("admin.settings.settings.choose_at_least_one_way")}</Note>
          </div>
        ) : null}
        {conflict ? (
          <div role="alert">
            <Note tone="amber">
              {t("admin.settings.settings.someone_else_changed_these_rules")}{" "}
              <Button
                variant="link"
                onPress={() => {
                  void queries.invalidateQueries({ queryKey: SETTINGS_KEY });
                }}
              >
                {t("admin.settings.settings.load_their_version")}
              </Button>
            </Note>
          </div>
        ) : (
          <Problems error={save.error} />
        )}
        {saved ? (
          <div aria-live="polite">
            <Note tone="green">{t("admin.settings.settings.saved")}</Note>
          </div>
        ) : null}
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("admin.settings.settings.save_sign_in_rules")}
          </Button>
        </div>
      </form>
      {reauth.form}
      {/* Single sign-on providers (T-156b, D-417). */}
      <Suspense fallback={null}>
        <SignInProviders />
      </Suspense>
    </>
  );
}

type SignInMethod = "password" | "email" | "authenticator";

/** Every way of signing in, in the order the server keeps them (S-309). */
const SIGN_IN_METHODS: readonly SignInMethod[] = ["password", "email", "authenticator"];

const METHOD_LABELS: Readonly<Record<SignInMethod, string>> = {
  password:
    "Password only (no code for people who haven't set one up, or whose method is unticked)",
  email: "Password and an emailed code",
  authenticator: "Password and a code from an authenticator app",
};

/**
 * The stored rule as the methods it allows (S-309, D-342): the older words
 * (T-104a) never allow the password alone; left out, `either`.
 */
function methodsOf(stored: unknown): readonly SignInMethod[] {
  if (stored === "authenticator") return ["authenticator"];
  if (stored === "email") return ["email"];
  if (Array.isArray(stored)) {
    const listed = stored as unknown[];
    return SIGN_IN_METHODS.filter((m) => listed.includes(m));
  }
  return ["email", "authenticator"];
}

/**
 * The rule as sent: left out while it is the default and was never stored
 * (T-104c), the stored value itself while the choice is unchanged (so saving
 * the session limits never rewrites it), else the list (S-309).
 */
function methodsBody(
  stored: StoredSettings,
  methods: readonly SignInMethod[],
): Record<string, unknown> {
  const before = stored.settings.secondStepMethods;
  const same = methodsOf(before).join() === methods.join();
  if (same) return before === undefined ? {} : { secondStepMethods: before };
  return { secondStepMethods: methods };
}

/**
 * "Lost your code?" as sent (S-422): left out while unchanged and never
 * stored (on by default), the stored value while unchanged, else the choice.
 */
function lostCodeBody(stored: StoredSettings, on: boolean): Record<string, unknown> {
  const before = stored.settings.lostCodeByEmail;
  if ((before !== false) === on) return before === undefined ? {} : { lostCodeByEmail: before };
  return { lostCodeByEmail: on };
}

/** Whole numbers as numbers; anything else as typed, so the server says what's wrong with it. */
function settingsBody(idle: string, absolute: string) {
  const number = (value: string): number | string =>
    /^[0-9]{1,6}$/.test(value.trim()) ? Number(value.trim()) : value;
  return { sessionIdleMinutes: number(idle), sessionAbsoluteMinutes: number(absolute) };
}
