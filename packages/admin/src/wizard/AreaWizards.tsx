/**
 * The wizards on the screen for their area (S-931a, b, c): what starts
 * them, then the person's unfinished ones that belong here ("Pick up where
 * you left off"). Each is shown only to people the server says may do it;
 * the wizard and its save check again.
 *
 * A job with both a wizard and a full form has one main button, which opens
 * whichever way the person last picked (`way.ts`). Screens of the whole
 * organization (loans, donations, the team) name no site: their wizards
 * open on the site last worked on (the frame's, `workingSite.ts`) where the
 * person may do them, and their
 * unfinished ones are gathered from every site of theirs.
 */
import { useQueries } from "@tanstack/react-query";
import { Link as AriaLink } from "react-aria-components";
import { api } from "../api";
import ui from "../components/ui.module.css";
import { useMe } from "../frame/useMe";
import { keptSiteId } from "../frame/workingSite";
import type { SiteAbilities } from "../records/model";
import styles from "../records/Records.module.css";
import { UnfinishedHere } from "./DraftList";
import { wizardEntry, wizardsAt, type WizardHome } from "./registry";
import { keepWay, mayCatalog, readWay } from "./way";
import { t } from "../i18n";

/** Changing records there; an older server doesn't say, so from what they may make. */
const edits = (a: SiteAbilities) => a.edit ?? mayCatalog(a.createKinds);
const donors = (a: SiteAbilities) => a.donors !== false;
const lends = (a: SiteAbilities) => edits(a) && a.createKinds.length > 0;

/** Who may do what each wizard does, by its key. */
const MAY: Readonly<Record<string, (a: SiteAbilities) => boolean>> = {
  "import-spreadsheet": (a) =>
    a.createKinds.includes("object") || a.createKinds.includes("archival_unit"),
  "add-person": (a) => a.createKinds.includes("agent"),
  "add-item": (a) => mayCatalog(a.createKinds),
  "add-loan": lends,
  "add-borrow": lends,
  "loan-send": edits,
  "loan-receive": edits,
  "loan-return": edits,
  reconcile: edits,
  "add-object-entry": donors,
  "add-object-exit": donors,
  "move-objects": edits,
  deaccession: edits,
  "add-donation": donors,
  "deed-of-gift": donors,
  "add-deed-form": donors,
  // The People screen says who manages people; it only shows the button to them.
  "add-team-member": () => true,
};

/** The full form of each job that has one of its own, by its wizard's key. */
const FORMS: Readonly<Record<string, (siteId: string | undefined) => string | undefined>> = {
  "add-person": (site) =>
    site === undefined ? undefined : `/sites/${site}/records/new?kind=agent`,
  "add-donation": () => "/accessions/new",
  "add-object-entry": () => "/intakes/new",
  "add-object-exit": () => "/exits/new",
  deaccession: () => "/deaccessions/new",
  "add-team-member": () => "/people/invite",
};

export function mayStart(key: string, abilities: SiteAbilities): boolean {
  return MAY[key]?.(abilities) === true;
}

/** The person's sites in the organization they work in, and where each wizard may be started. */
export function useWizardSites(siteId?: string): {
  readonly userId: string | undefined;
  readonly siteIds: readonly string[];
  readonly pending: boolean;
  readonly siteFor: (key: string) => string | undefined;
} {
  const me = useMe().data;
  const siteIds =
    siteId !== undefined
      ? [siteId]
      : (me?.sites ?? [])
          .filter((s) => s.organizationId === me?.organizationId)
          .map((s) => s.siteId);
  const abilities = useQueries({
    queries: siteIds.map((id) => ({
      // The same question and answer as `useSiteAbilities`.
      queryKey: ["site", id, "abilities"],
      queryFn: () => api<SiteAbilities>("/api/working-site", { site: id }),
    })),
  });
  return {
    userId: me?.userId,
    siteIds,
    pending: me === undefined || abilities.some((a) => a.isPending),
    siteFor: (key) => {
      const may = siteIds.filter((_, i) => {
        const a = abilities[i]?.data;
        return a !== undefined && mayStart(key, a);
      });
      const last = me === undefined ? undefined : keptSiteId(me.userId);
      return last !== undefined && may.includes(last) ? last : may[0];
    },
  };
}

export function AreaWizards(props: {
  readonly home: WizardHome;
  /** A site's own screen: only that site. */
  readonly siteId?: string;
  /** The screen's main job: its wizard's key, and the button's words when not the wizard's own. */
  readonly main?: {
    readonly key: string;
    readonly label?: string;
    /** Without the "+" (it goes on with what is on the screen, rather than adding something). */
    readonly noPlus?: boolean;
  };
  /** The person may not use the main job's full form. */
  readonly noForm?: boolean;
  /** Wizards of this screen that it starts from somewhere else itself. */
  readonly skip?: readonly string[];
}) {
  const { main } = props;
  const { userId, siteIds, pending, siteFor } = useWizardSites(props.siteId);
  /** Where a job's button goes: the way last picked; only the form when the wizard isn't theirs. */
  const wayInto = (key: string): string | undefined => {
    const site = siteFor(key);
    const wizard = site === undefined ? undefined : wizardEntry(key)?.path(site);
    const form =
      key === main?.key && props.noForm === true ? undefined : FORMS[key]?.(site ?? props.siteId);
    if (wizard === undefined) return key === main?.key ? form : undefined;
    return form !== undefined && readWay(userId, key) === "form" ? form : wizard;
  };
  const mainHref = main === undefined ? undefined : wayInto(main.key);
  const others = wizardsAt(props.home).flatMap((w) => {
    const href = w.key === main?.key || props.skip?.includes(w.key) ? undefined : wayInto(w.key);
    return href === undefined ? [] : [{ key: w.key, label: w.label, href }];
  });
  return (
    <>
      {pending || (mainHref === undefined && others.length === 0) ? null : (
        <div className={styles.actions}>
          {main === undefined || mainHref === undefined ? null : (
            <AriaLink className={`${ui.button} ${ui.primary}`} href={mainHref}>
              {main.noPlus === true ? "" : "+ "}
              {main.label ?? wizardEntry(main.key)?.label}
            </AriaLink>
          )}
          {others.map((o) => (
            <AriaLink key={o.key} className={`${ui.button} ${ui.secondary}`} href={o.href}>
              {o.label}
            </AriaLink>
          ))}
        </div>
      )}
      <UnfinishedHere home={props.home} siteIds={siteIds} />
    </>
  );
}

/** "Use the wizard", at the top of a job's full form (S-931a), for those who may. */
export function UseWizard(props: { readonly job: string; readonly siteId?: string }) {
  const { job } = props;
  const { userId, siteFor } = useWizardSites(props.siteId);
  const site = siteFor(job);
  const href = site === undefined ? undefined : wizardEntry(job)?.path(site);
  if (href === undefined) return null;
  return (
    <p>
      <AriaLink
        className={ui.link}
        href={href}
        onPress={() => {
          keepWay(userId, job, "wizard");
        }}
      >
        {t("wizard.here.use_the_wizard")}
      </AriaLink>
    </p>
  );
}
