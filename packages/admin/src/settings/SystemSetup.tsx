/**
 * System settings › Check my setup (T-189, D-407): system managers walk
 * through what Oculus needs from this server, one step at a time, each
 * thing shown as passed, warning or failed with a plain fix: the
 * organization, what is set on the server (the secret key, the public
 * reader, email with a test message to yourself, and the host check:
 * files, scanning, backups and the rest), every site's public address, the
 * sign-in rules, a second system manager and updates; then "Set up your
 * first site", which opens site setup (T-190a).
 *
 * Server settings stay in the server's environment: the screen says what
 * to change, it never asks for a setting's value or writes one. The checks
 * are made again on each visit.
 *
 * T-144b7 (D-549): the server step pushes for a second storage location
 * (John's answer 1 to T-144a): the host check's "Second storage location"
 * stays a warning until one is set, and a line under the checks says why.
 *
 * T-189b (D-534): the organization step keeps the organization's postal
 * address and contact email; the sign-in step shows the sign-in rules'
 * current values; "Finish setup" on the last step stops the admin offering
 * the check above every screen.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { ME_KEY, useMe } from "../frame/useMe";
import { t } from "../i18n";
import { useReauthenticated } from "../people/Reauth";
import { TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems as Refusals, SETTINGS_KEY, type StoredSettings } from "./Settings";
import type { SavedHostCheck } from "./SystemHealth";

export interface SetupFacts {
  readonly secretKeySet: boolean;
  readonly previousSecretKeySet: boolean;
  readonly publicReaderSet: boolean;
  readonly mailAvailable: boolean;
  readonly systemManagers: number;
  readonly organizationName: string;
  /** The organization's postal address and contact email, null when not given (T-189b). */
  readonly contactAddress?: string | null;
  readonly contactEmail?: string | null;
  /** When a system manager finished the setup, or null (T-189b). */
  readonly setupFinishedAt?: string | null;
}

export type CheckState = "passed" | "warning" | "failed";

export interface SetupCheck {
  readonly key: string;
  readonly label: string;
  readonly state: CheckState;
  readonly detail: string;
  readonly fix?: string;
}

/** The server's own facts as checks (the host check's come with their own words). */
export function factChecks(facts: SetupFacts): readonly SetupCheck[] {
  const out: SetupCheck[] = [
    {
      key: "secret-key",
      label: t("setup.secret_key"),
      state: facts.secretKeySet ? "passed" : "failed",
      detail: t(facts.secretKeySet ? "setup.secret_key_ok" : "setup.secret_key_missing"),
    },
    {
      key: "public-reader",
      label: t("setup.public_reader"),
      state: facts.publicReaderSet ? "passed" : "failed",
      detail: t(facts.publicReaderSet ? "setup.public_reader_ok" : "setup.public_reader_missing"),
    },
    {
      key: "email",
      label: t("setup.email"),
      state: facts.mailAvailable ? "passed" : "warning",
      detail: t(facts.mailAvailable ? "setup.email_ok" : "setup.email_missing"),
    },
  ];
  if (facts.previousSecretKeySet) {
    out.push({
      key: "old-key",
      label: t("setup.old_key"),
      state: "warning",
      detail: t("setup.old_key_set"),
    });
  }
  return out;
}

/** The host check's results as setup checks: a stop fails, a warning warns. */
export function hostChecks(saved: readonly SavedHostCheck[]): readonly SetupCheck[] {
  return saved.map((c) => ({
    key: `host-${c.feature}`,
    label: c.label,
    state: c.status === "stop" ? "failed" : c.status === "warning" ? "warning" : "passed",
    detail: `${c.using}. ${c.detail}`,
    ...(c.fix === undefined ? {} : { fix: c.fix }),
  }));
}

/** Each site's public address as a check: a site without one fails (T-189). */
export function siteChecks(
  sites: readonly { siteId: string; siteName: string; publicOrigin?: string | null }[],
): readonly SetupCheck[] {
  return sites.map((s) => {
    const home = publicHomeAddress(s.publicOrigin);
    return home === undefined
      ? {
          key: `site-${s.siteId}`,
          label: s.siteName,
          state: "failed",
          detail: t("setup.site_missing", { site: s.siteName }),
          fix: t("setup.site_fix"),
        }
      : {
          key: `site-${s.siteId}`,
          label: s.siteName,
          state: "passed",
          detail: t("setup.site_ok", { site: s.siteName, address: home }),
        };
  });
}

/** The organization's contact details as checks: each a warning while it is missing (T-189b). */
export function contactChecks(facts: SetupFacts): readonly SetupCheck[] {
  const address = facts.contactAddress ?? null;
  const email = facts.contactEmail ?? null;
  return [
    address === null
      ? {
          key: "org-address",
          label: t("setup.org_address"),
          state: "warning",
          detail: t("setup.org_address_missing"),
        }
      : {
          key: "org-address",
          label: t("setup.org_address"),
          state: "passed",
          detail: address.split("\n").join(", "),
        },
    email === null
      ? {
          key: "org-email",
          label: t("setup.org_email"),
          state: "warning",
          detail: t("setup.org_email_missing"),
        }
      : { key: "org-email", label: t("setup.org_email"), state: "passed", detail: email },
  ];
}

/** The sign-in methods a stored rule allows (core's signInMethodsOf, S-309, D-342). */
export function allowedMethods(rule: unknown): readonly string[] {
  if (rule === "authenticator" || rule === "email") return [rule];
  if (!Array.isArray(rule)) return ["email", "authenticator"];
  const listed = (rule as readonly unknown[]).filter(
    (m): m is string => m === "password" || m === "email" || m === "authenticator",
  );
  return listed.length === 0 ? ["email", "authenticator"] : listed;
}

/** The sign-in rules' current values as checks: the password alone is a warning. */
export function signInChecks(stored: StoredSettings["settings"]): readonly SetupCheck[] {
  const methods = allowedMethods(stored.secondStepMethods);
  const passwordAlone = methods.includes("password");
  return [
    {
      key: "sign-in-methods",
      label: t("setup.sign_in_methods"),
      state: passwordAlone ? "warning" : "passed",
      detail: passwordAlone ? t("setup.sign_in_password_alone") : t("setup.sign_in_two_step"),
      ...(passwordAlone ? { fix: t("setup.sign_in_password_fix") } : {}),
    },
    {
      key: "sign-in-idle",
      label: t("setup.sign_in_idle"),
      state: "passed",
      detail: t("setup.sign_in_minutes", { minutes: stored.sessionIdleMinutes }),
    },
    {
      key: "sign-in-absolute",
      label: t("setup.sign_in_absolute"),
      state: "passed",
      detail: t("setup.sign_in_minutes", { minutes: stored.sessionAbsoluteMinutes }),
    },
  ];
}

const STATE_WORD: Readonly<Record<CheckState, string>> = {
  passed: "setup.passed",
  warning: "setup.warning",
  failed: "setup.failed",
};

function CheckList(props: { readonly checks: readonly SetupCheck[] }) {
  return (
    <ul className={records.parts}>
      {props.checks.map((c) => (
        <li key={c.key}>
          <strong>{c.label}</strong>: {t(STATE_WORD[c.state])}
          <div>{c.detail}</div>
          {c.fix === undefined ? null : (
            <div className={records.meta}>{t("setup.fix", { fix: c.fix })}</div>
          )}
        </li>
      ))}
    </ul>
  );
}

const STEPS = [
  "welcome",
  "organization",
  "server",
  "sites",
  "sign-in",
  "managers",
  "updates",
  "finish",
] as const;
type Step = (typeof STEPS)[number];

export function SystemSetup() {
  const me = useMe();
  const queries = useQueryClient();
  const [at, setAt] = useState(0);
  const [address, setAddress] = useState<string>();
  const [email, setEmail] = useState<string>();
  const step: Step = STEPS[at] ?? "welcome";
  const heading = useRef<HTMLHeadingElement>(null);
  const facts = useQuery({
    queryKey: ["system-setup"],
    queryFn: () => api<SetupFacts>("/api/system/setup"),
  });
  const zone = useQuery({
    queryKey: ["organization-time-zone"],
    queryFn: () => api<{ timeZone: string; today: string }>("/api/organization/time-zone"),
  });
  // The host check, run now (as Health's "Check now"), once the person reaches it.
  const host = useMutation({
    mutationFn: () =>
      api<{ checks: readonly SavedHostCheck[] }>("/api/system/health", { method: "POST" }),
  });
  const rules = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => api<StoredSettings>("/api/system-settings"),
  });
  const contact = useMutation({
    mutationFn: (body: { contactAddress: string; contactEmail: string }) =>
      api("/api/system/setup/organization", { method: "PUT", body }),
    onSuccess: async () => {
      setAddress(undefined);
      setEmail(undefined);
      await facts.refetch();
    },
  });
  const reauth = useReauthenticated(t("setup.reauth"));
  const finish = useMutation({
    mutationFn: () => api("/api/system/setup/finish", { method: "POST", body: {} }),
    onSuccess: async () => {
      await Promise.all([facts.refetch(), queries.invalidateQueries({ queryKey: ME_KEY })]);
    },
  });
  const test = useMutation({
    mutationFn: () => api("/api/system/setup/test-email", { method: "POST", body: {} }),
  });
  const hostRun = host.mutate;
  const hostIdle = host.isIdle;
  useEffect(() => {
    if (step === "server" && hostIdle) hostRun();
  }, [step, hostIdle, hostRun]);
  useEffect(() => {
    if (at > 0) heading.current?.focus();
  }, [at]);

  // Only when they never came: a later reading that fails keeps what is typed.
  if (facts.error !== null && facts.data === undefined) return <Refusals error={facts.error} />;
  if (facts.data === undefined || me.data === undefined) {
    return <p role="status">{t("common.loading")}</p>;
  }
  const f = facts.data;
  const sites = me.data.sites.filter((s) => s.organizationId === me.data.organizationId);
  const server = [...factChecks(f), ...hostChecks(host.data?.checks ?? [])];
  const addresses = siteChecks(sites);
  const managers: SetupCheck = {
    key: "managers",
    label: t("setup.managers_title"),
    state: f.systemManagers >= 2 ? "passed" : "warning",
    detail:
      f.systemManagers >= 2
        ? t("setup.managers_ok", { count: f.systemManagers })
        : t("setup.managers_one"),
  };
  const zoneName = zone.data?.timeZone;
  const zoneCheck: SetupCheck = {
    key: "time-zone",
    label: t("setup.org_time_zone", { zone: zoneName ?? "UTC" }),
    state: zoneName === undefined || zoneName === "UTC" ? "warning" : "passed",
    detail:
      zoneName === undefined || zoneName === "UTC"
        ? t("setup.org_time_zone_unset")
        : t("setup.org_time_zone", { zone: zoneName }),
    ...(zoneName === undefined || zoneName === "UTC" ? { fix: t("setup.org_time_zone_fix") } : {}),
  };
  const contactNow = contactChecks(f);
  const signIn = rules.data === undefined ? [] : signInChecks(rules.data.settings);
  const all = [zoneCheck, ...contactNow, ...server, ...addresses, ...signIn, managers];
  /** Whether a check hasn't come back or couldn't be made: then nothing says "all passed" (S-1533). */
  const unchecked = host.data === undefined || rules.data === undefined || zone.data === undefined;
  const needing = all.filter((c) => c.state !== "passed").length;

  const titles: Readonly<Record<Step, string>> = {
    welcome: t("setup.welcome_title"),
    organization: t("setup.org_title"),
    server: t("setup.server_title"),
    sites: t("setup.sites_title"),
    "sign-in": t("setup.sign_in_title"),
    managers: t("setup.managers_title"),
    updates: t("setup.updates_title"),
    finish: t("setup.finish_title"),
  };

  let body: ReactNode;
  switch (step) {
    case "welcome":
      body = <p className={records.lead}>{t("setup.welcome_lead")}</p>;
      break;
    case "organization":
      body = (
        <>
          <p>{t("setup.org_name", { name: f.organizationName })}</p>
          <CheckList checks={[zoneCheck, ...contactNow]} />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const body = {
                contactAddress: address ?? f.contactAddress ?? "",
                contactEmail: email ?? f.contactEmail ?? "",
              };
              // The server wants a recent sign-in for these (S-1530).
              void reauth
                .run(async () => {
                  await contact.mutateAsync(body);
                })
                .catch(() => undefined);
            }}
          >
            <TextInput
              label={t("setup.org_address")}
              name="contactAddress"
              multiline
              maxLength={500}
              value={address ?? f.contactAddress ?? ""}
              onChange={setAddress}
              help={t("setup.org_address_help")}
            />
            <TextInput
              label={t("setup.org_email")}
              name="contactEmail"
              maxLength={254}
              value={email ?? f.contactEmail ?? ""}
              onChange={setEmail}
              help={t("setup.org_email_help")}
            />
            <p>
              <Button variant="secondary" type="submit" isDisabled={contact.isPending}>
                {t("setup.org_save")}
              </Button>
            </p>
          </form>
          {reauth.form}
          {contact.isSuccess ? <p role="status">{t("setup.org_saved")}</p> : null}
          <Refusals error={contact.error} />
          <p className={records.meta}>{t("setup.org_more")}</p>
        </>
      );
      break;
    case "server":
      body = (
        <>
          <p className={records.meta}>{t("setup.server_lead")}</p>
          <CheckList checks={factChecks(f)} />
          {f.mailAvailable ? (
            <p>
              <Button
                variant="secondary"
                onPress={() => {
                  test.mutate();
                }}
                isDisabled={test.isPending}
              >
                {t("setup.email_send")}
              </Button>
            </p>
          ) : null}
          {test.isSuccess ? <p role="status">{t("setup.email_sent")}</p> : null}
          <Refusals error={test.error} />
          <h3>{t("setup.host_checks")}</h3>
          {host.isPending ? <p role="status">{t("setup.checking")}</p> : null}
          <Refusals error={host.error} />
          <CheckList checks={hostChecks(host.data?.checks ?? [])} />
          <p className={records.meta}>{t("setup.backups_reminder")}</p>
          <p className={records.meta}>{t("setup.second_location_reminder")}</p>
        </>
      );
      break;
    case "sites":
      body = (
        <>
          <p className={records.meta}>{t("setup.sites_lead")}</p>
          {addresses.length === 0 ? <p>{t("setup.no_sites")}</p> : <CheckList checks={addresses} />}
        </>
      );
      break;
    case "sign-in":
      body = (
        <>
          <p>{t("setup.sign_in_lead")}</p>
          <Refusals error={rules.error} />
          <CheckList checks={signIn} />
          <p>
            <Link to="/settings/sign-in">{t("setup.sign_in_link")}</Link>
          </p>
        </>
      );
      break;
    case "managers":
      body = (
        <>
          <CheckList checks={[managers]} />
          <p>
            <Link to="/people">{t("setup.managers_link")}</Link>
          </p>
        </>
      );
      break;
    case "updates":
      body = (
        <>
          <p>{t("setup.updates_lead")}</p>
          <p>
            <Link to="/settings/updates">{t("setup.updates_link")}</Link>
          </p>
        </>
      );
      break;
    case "finish":
      body = (
        <>
          {unchecked ? <Note tone="amber">{t("setup.finish_unchecked")}</Note> : null}
          {needing === 0 ? (
            unchecked ? null : (
              <Note tone="green">{t("setup.finish_ok")}</Note>
            )
          ) : (
            <Note tone="amber">{t("setup.finish_problems", { count: needing })}</Note>
          )}
          {f.setupFinishedAt === null || f.setupFinishedAt === undefined ? (
            <p>
              <Button
                variant="primary"
                onPress={() => {
                  finish.mutate();
                }}
                isDisabled={finish.isPending}
              >
                {t("setup.finish_button")}
              </Button>
            </p>
          ) : (
            <p role="status">
              {t("setup.finished_on", { when: new Date(f.setupFinishedAt).toLocaleString() })}
            </p>
          )}
          <Refusals error={finish.error} />
          <p>
            <Link to="/settings/site-setup">{t("setup.first_site")}</Link>
          </p>
        </>
      );
      break;
  }

  return (
    <section aria-labelledby="setup-step">
      <h2 className={records.sectionTitle}>{t("setup.title")}</h2>
      <p className={records.meta}>{t("setup.step", { step: at + 1, steps: STEPS.length })}</p>
      <h3 id="setup-step" ref={heading} tabIndex={-1}>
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
        {at < STEPS.length - 1 ? (
          <Button
            variant="primary"
            onPress={() => {
              setAt(at + 1);
            }}
          >
            {at === 0 ? t("setup.start") : t("setup.next")}
          </Button>
        ) : (
          <Button
            variant="secondary"
            onPress={() => {
              host.reset();
              test.reset();
              void facts.refetch();
              setAt(0);
            }}
          >
            {t("setup.again")}
          </Button>
        )}
      </div>
    </section>
  );
}
