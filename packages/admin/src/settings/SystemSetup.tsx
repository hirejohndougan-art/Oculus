/**
 * System settings › Check my setup (T-189, D-407): system managers walk
 * through what Oculus needs from this server, one step at a time, each
 * thing shown as passed, warning or failed with a plain fix: the
 * organization, what is set on the server (the secret key, the public
 * reader, email with a test message to yourself, and the host check:
 * files, scanning, backups and the rest), every site's public address, the
 * sign-in rules, a second system manager and updates; then "Set up your
 * first site".
 *
 * Server settings stay in the server's environment: the screen says what
 * to change, it never asks for a setting's value or writes one. Nothing
 * here is kept between visits; it checks again each time.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { errorText } from "../storage/Storage";
import { Problems as Refusals } from "./Settings";
import type { SavedHostCheck } from "./SystemHealth";

export interface SetupFacts {
  readonly secretKeySet: boolean;
  readonly previousSecretKeySet: boolean;
  readonly publicReaderSet: boolean;
  readonly mailAvailable: boolean;
  readonly systemManagers: number;
  readonly organizationName: string;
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
  const [at, setAt] = useState(0);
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

  if (facts.error !== null) return <Refusals error={facts.error} />;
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
  const all = [zoneCheck, ...server, ...addresses, managers];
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
          <CheckList checks={[zoneCheck]} />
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
          {test.error === null ? null : (
            <Note tone="amber" alert>
              {errorText(test.error)}
            </Note>
          )}
          <h3>{t("setup.host_checks")}</h3>
          {host.isPending ? <p role="status">{t("setup.checking")}</p> : null}
          {host.error === null ? null : (
            <Note tone="amber" alert>
              {errorText(host.error)}
            </Note>
          )}
          <CheckList checks={hostChecks(host.data?.checks ?? [])} />
          <p className={records.meta}>{t("setup.backups_reminder")}</p>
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
          {needing === 0 ? (
            <Note tone="green">{t("setup.finish_ok")}</Note>
          ) : (
            <Note tone="amber">{t("setup.finish_problems", { count: needing })}</Note>
          )}
          <p>
            <Link to="/settings/sites">{t("setup.first_site")}</Link>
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
