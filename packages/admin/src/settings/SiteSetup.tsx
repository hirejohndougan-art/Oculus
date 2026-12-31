/**
 * System settings › Sites › "Set up a site step by step" (T-190a, D-613):
 * a system manager makes a new site with guidance, one decision per step:
 *
 * 1. what kind of site (archive, library, museum, exhibit only), with a
 *    sentence on what each sets up; the kind only suggests the next steps'
 *    choices, nothing is kept from it;
 * 2. its name and, on shared hosting, its public address name (S-197): the
 *    site is made here, through `POST /api/sites` as "Add a site" does, with
 *    the same starter draft pages, menus and footer;
 * 3. what you'll catalog: T-177's collection profiles (`/api/profiles`),
 *    the kind's suggestion ticked, each with its record types; adding one
 *    only adds what the organization lacks;
 * 4. who can see the public site: open, password, or staff only for now
 *    (restricted, the suggestion while its pages are drafts), through the
 *    site's own `PUT /api/sites/:id/public-access`;
 * 5. check and open: what was done, where to change each part later, "View
 *    public site" and "Catalog your first item".
 *
 * T-190b1 (D-615, SiteSetupSteps.tsx) adds ID numbers (after the name),
 * rights and publishing (after what you'll catalog) and the look (after who
 * can see it).
 *
 * Every change goes through the same routes, permission checks, recent
 * sign-in and change log as the matching settings screens; this screen
 * decides nothing the server doesn't. Steps left for T-190b2 (who works
 * here, the starting pages' wording, the address answering, the path for a
 * site manager) point to where each is set today.
 * Fetched when opened (SiteSetupLazy.tsx), outside the admin's first load.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { ME_KEY, useMe } from "../frame/useMe";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { PROFILES_KEY, applyBody, type ProfileRow, type ProfilesView } from "./Profiles";
import { Problems } from "./Settings";
import { IdNumbersStep, LookStep, PublishingStep } from "./SiteSetupSteps";
import { AddressCheck, PagesStep, PeopleStep } from "./SiteSetupMore";
import styles from "./Settings.module.css";

export const SITE_KINDS = ["archive", "library", "museum", "exhibit"] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

/** The collection profiles each kind of site suggests (T-177's keys). */
const KIND_PROFILES: Readonly<Record<SiteKind, readonly string[]>> = {
  archive: ["local-history"],
  library: ["small-library"],
  museum: ["local-history"],
  exhibit: [],
};

/**
 * The profiles to tick for a kind of site: its suggestion, less what the
 * organization already has whole (adding it again would change nothing).
 */
export function suggestedProfiles(kind: SiteKind, rows: readonly ProfileRow[]): Set<string> {
  const wanted = new Set(KIND_PROFILES[kind]);
  return new Set(rows.filter((r) => wanted.has(r.key) && r.state !== "applied").map((r) => r.key));
}

export type SiteAccess = "open" | "password" | "restricted";
const ACCESS_CHOICES: readonly SiteAccess[] = ["restricted", "password", "open"];

interface PublicPaths {
  readonly base: string | null;
}

interface MadeSite {
  readonly id: string;
  readonly name: string;
  readonly publicPath: string | null;
}

interface AccessState {
  readonly access: SiteAccess;
  readonly version: number;
  readonly passwordSet: boolean;
}

const STEPS = [
  "kind",
  "name",
  "ids",
  "catalog",
  "publishing",
  "access",
  "look",
  "pages",
  "people",
  "finish",
] as const;
type Step = (typeof STEPS)[number];

/**
 * The steps for a site that already exists (T-190b2, D-617): a site
 * manager given a site, or a system manager coming back to one. What
 * belongs to the whole organization (ID numbers, profiles, the approval
 * step) is left to the system managers' path.
 */
const SITE_STEPS: readonly Step[] = ["publishing", "access", "look", "pages", "people", "finish"];

/** Whether the person may go on from a step: the site must exist after "name". */
export function mayGoOn(step: Step, made: boolean): boolean {
  return step !== "name" || made;
}

export function SiteSetup(props: { readonly siteId?: string } = {}) {
  const me = useMe();
  const existingId = props.siteId;
  const steps: readonly Step[] = existingId === undefined ? STEPS : SITE_STEPS;
  const queries = useQueryClient();
  const [at, setAt] = useState(0);
  const [kind, setKind] = useState<SiteKind>("archive");
  const [name, setName] = useState("");
  const [publicPath, setPublicPath] = useState("");
  const [madeHere, setMade] = useState<MadeSite>();
  const existing =
    existingId === undefined ? undefined : me.data?.sites.find((s) => s.siteId === existingId);
  const made: MadeSite | undefined =
    existing === undefined
      ? madeHere
      : { id: existing.siteId, name: existing.siteName, publicPath: null };
  const [chosen, setChosen] = useState<ReadonlySet<string>>();
  const [added, setAdded] = useState<{ templates: number; types: number }>();
  const [picked, setAccess] = useState<SiteAccess>();
  const [accessSaved, setAccessSaved] = useState<SiteAccess>();
  const [look, setLook] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const step: Step = steps[at] ?? "finish";
  const reauth = useReauthenticated(t("site_setup.reauth"));

  const paths = useQuery({
    queryKey: ["site-setup", "public-paths"],
    queryFn: () => api<PublicPaths>("/api/sites/public-paths"),
    enabled: existingId === undefined,
  });
  const profiles = useQuery({
    queryKey: PROFILES_KEY,
    queryFn: () => api<ProfilesView>("/api/profiles"),
    enabled: step === "catalog",
    retry: false,
  });
  const accessNow = useQuery({
    queryKey: ["site", made?.id ?? "", "public-access"],
    queryFn: () =>
      api<AccessState>(`/api/sites/${encodeURIComponent(made?.id ?? "")}/public-access`),
    enabled: made !== undefined && step === "access",
  });

  const create = useMutation({
    mutationFn: (body: { organizationId: string; name: string; publicPath?: string }) =>
      api<{ site: MadeSite }>("/api/sites", { body }),
    onSuccess: async (reply) => {
      setMade({
        id: reply.site.id,
        name: reply.site.name,
        publicPath: reply.site.publicPath ?? null,
      });
      await queries.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  const addProfiles = useMutation({
    mutationFn: (body: { profiles: string[] }) =>
      api<{ createdTemplates: readonly string[]; createdRecordTypes: readonly string[] }>(
        "/api/profiles",
        { method: "POST", body },
      ),
    onSuccess: async (reply) => {
      setAdded({
        templates: reply.createdTemplates.length,
        types: reply.createdRecordTypes.length,
      });
      setChosen(new Set());
      await queries.invalidateQueries({ queryKey: PROFILES_KEY });
      await queries.invalidateQueries({ queryKey: ["templates"] });
      await queries.invalidateQueries({ queryKey: ["record-types"] });
      await queries.invalidateQueries({ queryKey: ["saved-reports"] });
    },
  });
  const saveAccess = useMutation({
    mutationFn: (args: { siteId: string; access: SiteAccess; version: number }) =>
      api<AccessState>(`/api/sites/${encodeURIComponent(args.siteId)}/public-access`, {
        method: "PUT",
        body: { access: args.access },
        ...(args.version === 0 ? { ifNoneMatch: true } : { ifMatch: args.version }),
      }),
    onSuccess: async (reply, args) => {
      setAccessSaved(reply.access);
      queries.setQueryData(["site", args.siteId, "public-access"], reply);
      await queries.invalidateQueries({ queryKey: ["site", args.siteId, "public-access"] });
    },
    onError: async (error, args) => {
      // Changed by someone else first: read again, so saving can work.
      if (error instanceof ApiError && error.status === 412) {
        await queries.invalidateQueries({ queryKey: ["site", args.siteId, "public-access"] });
      }
    },
  });

  useEffect(() => {
    if (at > 0) heading.current?.focus();
  }, [at]);
  // The current answer, once read, is the screen's starting choice, unless
  // the site is new (version 0): then "staff only for now" is suggested.
  const readAccess = accessNow.data;
  const access: SiteAccess =
    picked ??
    (readAccess !== undefined && readAccess.version > 0 ? readAccess.access : "restricted");

  if (me.data === undefined) return <p role="status">{t("common.loading")}</p>;
  const organizationId = me.data.organizationId;
  const base = paths.data?.base ?? null;
  const site = made === undefined ? undefined : me.data.sites.find((s) => s.siteId === made.id);
  const home = publicHomeAddress(site?.publicOrigin);
  const rows = profiles.data?.profiles ?? [];
  const ticked = chosen ?? suggestedProfiles(kind, rows);

  function createSite() {
    const body = {
      organizationId,
      name: name.trim(),
      ...(publicPath.trim() === "" ? {} : { publicPath: publicPath.trim() }),
    };
    void reauth
      .run(async () => {
        await create.mutateAsync(body);
      })
      .catch(() => undefined);
  }

  function toggle(key: string, on: boolean) {
    const next = new Set(ticked);
    if (on) next.add(key);
    else next.delete(key);
    setChosen(next);
  }

  function addChosen() {
    if (ticked.size === 0) return;
    const body = applyBody(rows, ticked);
    if (body.profiles.length === 0) return;
    void reauth
      .run(async () => {
        await addProfiles.mutateAsync(body);
      })
      .catch(() => undefined);
  }

  function keepAccess() {
    if (made === undefined || accessNow.data === undefined) return;
    const args = { siteId: made.id, access, version: accessNow.data.version };
    void reauth
      .run(async () => {
        await saveAccess.mutateAsync(args);
      })
      .catch(() => undefined);
  }

  const titles: Readonly<Record<Step, string>> = {
    kind: t("site_setup.kind_title"),
    name: t("site_setup.name_title"),
    ids: t("site_setup.ids_title"),
    catalog: t("site_setup.catalog_title"),
    publishing: t("site_setup.publishing_title"),
    look: t("site_setup.look_title"),
    pages: t("site_setup.pages_title"),
    people: t("site_setup.people_title"),
    access: t("site_setup.access_title"),
    finish: t("site_setup.finish_title"),
  };

  let body: ReactNode;
  switch (step) {
    case "kind":
      body = (
        <fieldset className={records.fieldset}>
          <legend className={records.legend}>{t("site_setup.kind_legend")}</legend>
          {SITE_KINDS.map((k) => (
            <div key={k}>
              <label className={styles.check}>
                <input
                  type="radio"
                  name="site-kind"
                  value={k}
                  checked={kind === k}
                  disabled={made !== undefined}
                  onChange={() => {
                    setKind(k);
                    setChosen(undefined);
                  }}
                />
                {t(`site_setup.kind.${k}`)}
              </label>
              <p className={records.meta}>{t(`site_setup.kind.${k}_help`)}</p>
            </div>
          ))}
          <p className={records.meta}>{t("site_setup.kind_later")}</p>
        </fieldset>
      );
      break;
    case "name":
      body =
        made === undefined ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              createSite();
            }}
          >
            <TextInput
              label={t("admin.settings.settings.site_name")}
              value={name}
              onChange={setName}
              maxLength={200}
              isRequired
              help={t("admin.settings.settings.for_example_digital_archive_you")}
            />
            {base === null ? (
              <p className={records.meta}>{t("site_setup.address_own_host")}</p>
            ) : (
              <TextInput
                label={t("admin.settings.settings.public_address_name")}
                value={publicPath}
                onChange={setPublicPath}
                maxLength={40}
                help={t("site_setup.address_help", {
                  address: `${base}${publicPath.trim() === "" ? "…" : publicPath.trim()}/`,
                })}
              />
            )}
            <p className={records.meta}>
              {t("site_setup.belongs_to", { organization: me.data.organizationName })}
            </p>
            <Problems error={create.error} />
            <div className={records.actions}>
              <Button
                type="submit"
                variant="primary"
                isDisabled={create.isPending || name.trim() === ""}
              >
                {t("site_setup.create")}
              </Button>
            </div>
          </form>
        ) : (
          <div aria-live="polite">
            <Note tone="green">
              {t("site_setup.created", { name: made.name })}{" "}
              {base === null
                ? ""
                : made.publicPath === null
                  ? t("admin.settings.settings.it_has_no_public_address")
                  : t("site_setup.created_at", { address: `${base}${made.publicPath}/` })}
            </Note>
            <p className={records.meta}>{t("site_setup.name_later")}</p>
          </div>
        );
      break;
    case "ids":
      body = <IdNumbersStep organizationId={organizationId} />;
      break;
    case "publishing":
      body =
        made === undefined ? null : (
          <PublishingStep siteId={made.id} systemManager={me.data.systemAdmin} />
        );
      break;
    case "look":
      body =
        made === undefined ? null : (
          <LookStep siteId={made.id} systemManager={me.data.systemAdmin} onChosen={setLook} />
        );
      break;
    case "pages":
      body =
        made === undefined ? null : (
          <PagesStep siteId={made.id} passwordAccess={(accessSaved ?? access) === "password"} />
        );
      break;
    case "people":
      body = made === undefined ? null : <PeopleStep siteId={made.id} />;
      break;
    case "catalog":
      body = (
        <>
          <p>{t("site_setup.catalog_lead")}</p>
          <Problems error={profiles.error} />
          {profiles.data === undefined && profiles.error === null ? (
            <p role="status">{t("common.loading")}</p>
          ) : null}
          {rows.length === 0 ? null : (
            <ul className={styles.setupList}>
              {rows.map((p) => (
                <li key={p.key}>
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={ticked.has(p.key)}
                      disabled={p.state === "applied"}
                      onChange={(event) => {
                        toggle(p.key, event.currentTarget.checked);
                      }}
                    />
                    {p.state === "applied"
                      ? t("site_setup.profile_has", { profile: p.label })
                      : p.label}
                  </label>
                  <p className={records.meta}>{p.description}</p>
                  <p className={records.meta}>
                    {t("admin.settings.profiles.record_types", {
                      types: p.recordTypes.map((r) => r.label).join(", "),
                    })}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <Problems error={addProfiles.error} />
          {added === undefined ? null : (
            <p role="status">
              {t("site_setup.profiles_added", { templates: added.templates, types: added.types })}
            </p>
          )}
          <div className={records.actions}>
            <Button
              variant="secondary"
              isDisabled={addProfiles.isPending || ticked.size === 0}
              onPress={addChosen}
            >
              {t("site_setup.add_profiles")}
            </Button>
          </div>
          <p className={records.meta}>{t("site_setup.catalog_later")}</p>
        </>
      );
      break;
    case "access":
      body = (
        <>
          <Problems error={accessNow.error} />
          <fieldset className={records.fieldset}>
            <legend className={records.legend}>{t("site_setup.access_legend")}</legend>
            {ACCESS_CHOICES.map((a) => (
              <div key={a}>
                <label className={styles.check}>
                  <input
                    type="radio"
                    name="site-access"
                    value={a}
                    checked={access === a}
                    onChange={() => {
                      setAccess(a);
                    }}
                  />
                  {t(`site_setup.access.${a}`)}
                </label>
                <p className={records.meta}>{t(`site_setup.access.${a}_help`)}</p>
              </div>
            ))}
          </fieldset>
          {access === "password" && accessNow.data?.passwordSet === false ? (
            <Note tone="amber">{t("site_setup.access_no_password")}</Note>
          ) : null}
          <Problems error={saveAccess.error} />
          {/* Kept while another choice is looked at: the last step says what was saved (S-1534). */}
          {accessSaved === undefined || accessSaved !== access ? null : (
            <p role="status">
              {t("site_setup.access_saved", { choice: t(`site_setup.access.${accessSaved}`) })}
            </p>
          )}
          <div className={records.actions}>
            <Button
              variant="secondary"
              isDisabled={saveAccess.isPending || accessNow.data === undefined}
              onPress={keepAccess}
            >
              {t("site_setup.access_save")}
            </Button>
          </div>
          <p className={records.meta}>{t("site_setup.access_later")}</p>
        </>
      );
      break;
    case "finish":
      body =
        made === undefined ? null : (
          <>
            <Note tone="green">{t("site_setup.finish_lead", { name: made.name })}</Note>
            <ul className={styles.setupList}>
              {existingId === undefined ? (
                <li>
                  {added === undefined
                    ? t("site_setup.finish_no_profiles")
                    : t("site_setup.profiles_added", {
                        templates: added.templates,
                        types: added.types,
                      })}
                </li>
              ) : null}
              <li>
                {accessSaved === undefined
                  ? t("site_setup.finish_access_unchanged")
                  : t("site_setup.access_saved", {
                      choice: t(`site_setup.access.${accessSaved}`),
                    })}
              </li>
              <li>
                {look === undefined
                  ? t("site_setup.finish_look_unchanged")
                  : t("site_setup.look_saved", { name: look })}
              </li>
              <li>{t("site_setup.finish_drafts")}</li>
            </ul>
            <h4>{t("site_setup.later_title")}</h4>
            <ul className={styles.setupList}>
              <li>
                <Link to={`/sites/${made.id}/design`}>{t("site_setup.later_design")}</Link>
              </li>
              <li>
                <Link to={`/sites/${made.id}/settings`}>{t("site_setup.later_settings")}</Link>
              </li>
              {me.data.systemAdmin ? (
                <>
                  <li>
                    <Link to="/settings/identifier-types">{t("site_setup.later_ids")}</Link>
                  </li>
                  <li>
                    <Link to="/settings/publishing">{t("site_setup.later_publishing")}</Link>
                  </li>
                </>
              ) : null}
              <li>
                <Link to="/people">{t("site_setup.later_people")}</Link>
              </li>
            </ul>
            <div className={records.actions}>
              {home === undefined ? (
                <p className={records.meta}>{t("site_setup.no_address_yet")}</p>
              ) : (
                <>
                  <a href={home} target="_blank" rel="noopener noreferrer">
                    {t("site_setup.view_public_site")}
                  </a>
                  <AddressCheck home={home} />
                </>
              )}
              <Link to={`/sites/${made.id}/wizards/add-item`}>{t("site_setup.first_item")}</Link>
            </div>
          </>
        );
      break;
  }

  const goOn = mayGoOn(step, made !== undefined);
  return (
    <section className={records.stack} aria-labelledby="site-setup-step">
      <h2 className={records.sectionTitle}>
        {made !== undefined && existingId !== undefined
          ? t("site_setup.title_site", { name: made.name })
          : t("site_setup.title")}
      </h2>
      <p className={records.meta}>{t("setup.step", { step: at + 1, steps: steps.length })}</p>
      <h3 id="site-setup-step" ref={heading} tabIndex={-1}>
        {titles[step]}
      </h3>
      {body}
      <div className={records.actions}>
        {at > 0 ? (
          <Button
            variant="secondary"
            onPress={() => {
              setAt(at - 1);
            }}
          >
            {t("setup.back")}
          </Button>
        ) : null}
        {at < steps.length - 1 ? (
          <Button
            variant="primary"
            isDisabled={!goOn}
            onPress={() => {
              setAt(at + 1);
            }}
          >
            {at === 0 ? t("setup.start") : t("setup.next")}
          </Button>
        ) : null}
      </div>
      {reauth.form}
    </section>
  );
}

/**
 * Sites › Site settings › "Set up this site step by step" (T-190b2, D-617):
 * the steps for a site that exists, for its managers and system managers.
 * The server decides who may: anyone else's `GET
 * /api/sites/:id/public-access` is 404, and the page says so.
 */
export function SiteSetupForSite() {
  const { siteId = "" } = useParams();
  const gate = useQuery({
    queryKey: ["site", siteId, "public-access"],
    queryFn: () => api<AccessState>(`/api/sites/${encodeURIComponent(siteId)}/public-access`),
    enabled: siteId !== "",
  });
  if (gate.error instanceof ApiError && gate.error.status === 404) {
    return <Note tone="blue">{t("site_setup.site_managers_only")}</Note>;
  }
  if (gate.data === undefined) {
    return gate.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Problems error={gate.error} />
    );
  }
  // One set of answers per site: another site's choices are never shown or sent (S-1534).
  return <SiteSetup key={siteId} siteId={siteId} />;
}
