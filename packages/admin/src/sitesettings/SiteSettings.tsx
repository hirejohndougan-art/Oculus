/**
 * A site's own settings (T-080f4, D-152), for its managers and system
 * managers (the server decides: anyone else's `GET
 * /api/sites/:id/public-access` is 404, and the page says so). Today one
 * setting: who may see the site's public pages.
 *
 * - **Open:** anyone.
 * - **Password:** visitors enter the site's password (the one staff use,
 *   D-128, set by a system manager in System settings › Sites). With no
 *   password set the site is closed to visitors, and the page says so.
 * - **Restricted:** closed to the public: every page says the site is
 *   restricted, never what is on it.
 *
 * A change needs the person's password entered in the last 10 minutes (the
 * re-entry form appears in place) and starts from the version read; it is
 * in the audit trail.
 *
 * And "Rights choices" (T-112, D-223): which rights statements and licenses
 * the site's editors are offered (RightsChoicesSection.tsx).
 *
 * And "Visitor groups" and "Cultural protocols" (T-172d, D-507):
 * CulturalProtocolsSection.tsx, loaded when the screen opens, outside the
 * admin's first load (S-508 on S-546).
 *
 * And "Show 'Powered by Oculus' in the footer" (T-108, D-218): on by
 * default, live when saved, in the audit trail. It needs no password again
 * (it changes only one line of the footer).
 *
 * And "Advanced design" (T-131f, D-247): AdvancedDesignSection.tsx.
 *
 * And a link to "Set up this site step by step" (T-190b2, D-617).
 *
 * And "Languages" (T-139a4b, D-611): which languages the public site offers
 * and its default, SiteLanguagesSection.tsx, its own chunk.
 */
import { NoPublicAddressNote } from "../frame/ViewPublicSite";
import { Fragment, Suspense, useState, type SubmitEvent } from "react";
import { Link, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { useReauthenticated } from "../people/Reauth";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import { RightsChoicesSection } from "./RightsChoicesSection";
import { AdvancedDesignSection } from "./AdvancedDesignSection";
import styles from "../settings/Settings.module.css";
import { t } from "../i18n";
import {
  publicAccessKey,
  usePublicAccess,
  type Access,
  type PublicAccessState,
} from "./publicAccess";
import { lazyPart } from "../lazyScreen";

/** A site's languages (T-139a4b): its own chunk, loaded with Site settings' page. */
const SiteLanguagesSection = lazyPart(() =>
  import("./SiteLanguagesSection").then((m) => ({ default: m.SiteLanguagesSection })),
);

const CulturalProtocolsSection = lazyPart(() =>
  import("./CulturalProtocolsSection").then((m) => ({ default: m.CulturalProtocolsSection })),
);

/** Picture size and watermark (T-158b2): its own chunk, loaded with Site settings' page. */
const ImageRightsPanel = lazyPart(() =>
  import("../records/ImageRightsPanel").then((m) => ({ default: m.ImageRightsPanel })),
);

const CHOICES: readonly { readonly id: Access; readonly label: string; readonly help: string }[] = [
  {
    id: "open",
    get label() {
      return t("admin.sitesettings.site_settings.open");
    },
    get help() {
      return t("admin.sitesettings.site_settings.anyone_can_see_the_site_s");
    },
  },
  {
    id: "password",
    get label() {
      return t("admin.sitesettings.site_settings.password");
    },
    get help() {
      return t("admin.sitesettings.site_settings.visitors_enter_the_site_s_password");
    },
  },
  {
    id: "restricted",
    get label() {
      return t("admin.sitesettings.site_settings.restricted");
    },
    get help() {
      return t("admin.sitesettings.site_settings.closed_to_the_public_every_page");
    },
  },
];

/** Sites › Site settings. */
export function SiteSettings() {
  const { me } = useOutletContext<FrameContext>();
  const { siteId = "" } = useParams();
  const site = me.sites.find((s) => s.siteId === siteId);
  const state = usePublicAccess(siteId);
  const heading = (
    <div>
      <h1 className={records.pageTitle}>
        {t("admin.sitesettings.site_settings.site_settings_what", {
          what: site === undefined ? "" : `: ${site.siteName}`,
        })}
      </h1>
      <p className={records.lead}>
        {t("admin.sitesettings.site_settings.settings_for_this_site_alone")}
      </p>
    </div>
  );
  if (state.error instanceof ApiError && state.error.status === 404) {
    return (
      <>
        {heading}
        <Note tone="blue">{t("admin.sitesettings.site_settings.only_this_site_s_managers")}</Note>
      </>
    );
  }
  return (
    <>
      {heading}
      {site === undefined ? null : (
        <NoPublicAddressNote publicOrigin={site.publicOrigin} systemManager={me.systemAdmin} />
      )}
      {/* What is chosen for one site is never carried to another (the route's element stays mounted). */}
      <Fragment key={siteId}>
        {state.data === undefined ? (
          state.error === null ? (
            <p role="status">{t("admin.sitesettings.site_settings.loading")}</p>
          ) : (
            <Note tone="amber" alert>
              {problemText(state.error)}
            </Note>
          )
        ) : (
          <>
            <p>
              <Link to={`/sites/${siteId}/setup`}>{t("site_setup.site_link")}</Link>
            </p>
            <p>
              <Link to={`/sites/${siteId}/settings/partners`}>{t("partners.link")}</Link>
            </p>
            <PublicAccessForm siteId={siteId} current={state.data} />
          </>
        )}
        {state.data === undefined ? null : <FooterCreditSection siteId={siteId} />}
        {state.data === undefined ? null : (
          <Suspense fallback={null}>
            <SiteLanguagesSection siteId={siteId} />
          </Suspense>
        )}
        {state.data === undefined ? null : <RightsChoicesSection siteId={siteId} />}
        {state.data === undefined ? null : <AdvancedDesignSection siteId={siteId} />}
        {state.data === undefined ? null : (
          <Suspense fallback={null}>
            <CulturalProtocolsSection siteId={siteId} />
          </Suspense>
        )}
        {/* Picture size and watermark (T-158b2, D-436). */}
        {state.data === undefined ? null : (
          <Suspense fallback={null}>
            <ImageRightsPanel siteId={siteId} target={{ siteId }} />
          </Suspense>
        )}
      </Fragment>
    </>
  );
}

interface FooterCreditState {
  readonly shown: boolean;
  readonly version: number;
}

export function footerCreditKey(siteId: string) {
  return ["site", siteId, "footer-credit"] as const;
}

/** Whether the site's footer shows "Powered by Oculus" (T-108). */
export function useFooterCredit(siteId: string | undefined) {
  return useQuery({
    queryKey: footerCreditKey(siteId ?? ""),
    queryFn: () =>
      api<FooterCreditState>(`/api/sites/${encodeURIComponent(siteId ?? "")}/footer-credit`),
    enabled: siteId !== undefined && siteId !== "",
  });
}

function FooterCreditSection(props: { readonly siteId: string }) {
  const state = useFooterCredit(props.siteId);
  if (state.data === undefined) {
    return state.error === null ? null : (
      <Note tone="amber" alert>
        {problemText(state.error)}
      </Note>
    );
  }
  return <FooterCreditForm siteId={props.siteId} current={state.data} />;
}

function FooterCreditForm(props: { readonly siteId: string; readonly current: FooterCreditState }) {
  const { siteId, current } = props;
  const queries = useQueryClient();
  // Only what is chosen here: until then it shows what was read last.
  const [picked, setPicked] = useState<boolean>();
  const shown = picked ?? current.shown;
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (value: boolean) =>
      api<FooterCreditState>(`/api/sites/${encodeURIComponent(siteId)}/footer-credit`, {
        method: "PUT",
        body: { shown: value },
        ...(current.version === 0 ? { ifNoneMatch: true } : { ifMatch: current.version }),
      }),
    onSuccess: (reply, sent) => {
      queries.setQueryData(footerCreditKey(siteId), reply);
      setPicked((old) => (old === sent ? undefined : old));
      setSaved(true);
    },
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    save.mutate(shown);
  }

  return (
    <form className={records.panel} onSubmit={submit} aria-labelledby="footer-credit-title">
      <h2 id="footer-credit-title" className={records.sectionTitle}>
        {t("admin.sitesettings.site_settings.footer")}
      </h2>
      <label className={styles.check}>
        <input
          type="checkbox"
          name="footer-credit"
          checked={shown}
          aria-describedby="footer-credit-help"
          onChange={(event) => {
            setPicked(event.currentTarget.checked);
            setSaved(false);
          }}
        />
        <span>
          {t("admin.sitesettings.site_settings.show_powered_by_oculus_in_the")}
          <span id="footer-credit-help" className={records.meta}>
            {" "}
            {t("admin.sitesettings.site_settings.a_small_line_at_the_end")}
          </span>
        </span>
      </label>
      <Problems error={save.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">
            {t("admin.sitesettings.site_settings.saved_visitors_see_the_change")}
          </Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button
          type="submit"
          variant="primary"
          isDisabled={save.isPending || shown === current.shown}
        >
          {t("admin.sitesettings.site_settings.save_footer")}
        </Button>
      </div>
    </form>
  );
}

function PublicAccessForm(props: { readonly siteId: string; readonly current: PublicAccessState }) {
  const { siteId, current } = props;
  const queries = useQueryClient();
  // Only what is chosen here: until then it shows what was read last.
  const [picked, setPicked] = useState<Access>();
  const choice = picked ?? current.access;
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (access: Access) =>
      api<PublicAccessState>(`/api/sites/${encodeURIComponent(siteId)}/public-access`, {
        method: "PUT",
        body: { access },
        ...(current.version === 0 ? { ifNoneMatch: true } : { ifMatch: current.version }),
      }),
    onSuccess: (reply, sent) => {
      setSaved(true);
      setPicked((old) => (old === sent ? undefined : old));
      queries.setQueryData(publicAccessKey(siteId), reply);
    },
  });
  const reauth = useReauthenticated(
    t("admin.sitesettings.site_settings.for_changes_to_who_may_see"),
  );

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setSaved(false);
    const access = choice;
    void reauth
      .run(async () => {
        await save.mutateAsync(access);
      })
      .catch(() => undefined);
  }

  return (
    <>
      <PublicAccessFields
        choice={choice}
        current={current}
        saved={saved}
        error={save.error}
        pending={save.isPending}
        onChoose={(c) => {
          setPicked(c);
          setSaved(false);
        }}
        onSubmit={submit}
      />
      {/* Outside the form: the re-entry form is a form of its own. */}
      {reauth.form}
    </>
  );
}

function PublicAccessFields(props: {
  readonly choice: Access;
  readonly current: PublicAccessState;
  readonly saved: boolean;
  readonly error: unknown;
  readonly pending: boolean;
  readonly onChoose: (choice: Access) => void;
  readonly onSubmit: (event: SubmitEvent) => void;
}) {
  const { choice, current, saved } = props;
  return (
    <form className={records.panel} onSubmit={props.onSubmit} aria-labelledby="public-access-title">
      <h2 id="public-access-title" className={records.sectionTitle}>
        {t("admin.sitesettings.site_settings.who_can_see_the_public")}
      </h2>
      <fieldset className={records.fieldset}>
        <legend className={records.legend}>
          {t("admin.sitesettings.site_settings.public_access")}
        </legend>
        {CHOICES.map((c) => (
          <label key={c.id} className={styles.check}>
            <input
              type="radio"
              name="public-access"
              value={c.id}
              checked={choice === c.id}
              aria-describedby={`public-access-${c.id}-help`}
              onChange={() => {
                props.onChoose(c.id);
              }}
            />
            <span>
              {c.label}
              <span id={`public-access-${c.id}-help`} className={records.meta}>
                {" "}
                {c.help}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      {choice === "password" && !current.passwordSet ? (
        <Note tone="amber">{t("admin.sitesettings.site_settings.this_site_has_no_password")}</Note>
      ) : null}
      <Problems error={props.error} />
      {saved ? (
        <div aria-live="polite">
          <Note tone="green">
            {t("admin.sitesettings.site_settings.saved_visitors_see_the_change")}
          </Note>
        </div>
      ) : null}
      <div className={records.actions}>
        <Button
          type="submit"
          variant="primary"
          isDisabled={props.pending || choice === current.access}
        >
          {t("admin.sitesettings.site_settings.save")}
        </Button>
      </div>
    </form>
  );
}
