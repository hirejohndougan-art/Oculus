/**
 * What waits to be published, and its two buttons (T-084b): publish it, or
 * throw it away. The accessibility check's warnings (T-083, D-027) are
 * shown and then confirmed. The site's own design has one (SiteDesign.tsx),
 * and each exhibit its own (ExhibitBar.tsx, T-207b).
 */
import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";
import { confirmationOf, issuesOf, type Confirmation } from "../settings/templateForm";
import styles from "./SiteDesign.module.css";

/** Publishing, with the accessibility check's warnings kept until they are accepted or left. */
export function usePublishing(props: {
  readonly publish: (confirm?: Confirmation["confirm"]) => Promise<unknown>;
  /** What is said once it is published. */
  readonly published: string;
  readonly refresh: () => Promise<unknown>;
}) {
  const [done, setDone] = useState<string>();
  const [warnings, setWarnings] = useState<Confirmation>();
  const publish = useMutation({
    mutationFn: props.publish,
    onSuccess: async () => {
      setWarnings(undefined);
      setDone(props.published);
      await props.refresh();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "confirmation_required") {
        const asked = confirmationOf(issuesOf(error.body));
        setWarnings(asked.confirm.length > 0 ? asked : undefined);
      } else {
        setWarnings(undefined);
      }
    },
  });
  return {
    done,
    say: setDone,
    warnings,
    pending: publish.isPending,
    error:
      publish.error instanceof ApiError && publish.error.code === "confirmation_required"
        ? null
        : publish.error,
    press: () => {
      setDone(undefined);
      publish.mutate(undefined);
    },
    back: () => {
      setWarnings(undefined);
      publish.reset();
    },
    anyway: () => {
      if (warnings !== undefined) publish.mutate(warnings.confirm);
    },
  };
}

/** Where a blank still to fill in is changed (S-3740): its page, or the header and footer. */
function blankPlace(
  siteId: string | undefined,
  found: Confirmation["confirm"][number] | undefined,
) {
  if (siteId === undefined || found?.code !== "blank_left") return undefined;
  const design = `/sites/${encodeURIComponent(siteId)}/design`;
  const page = /^pages\/([0-9a-f-]{36})\/blanks$/.exec(found.key)?.[1];
  return page === undefined
    ? { href: `${design}/headers-footers`, words: t("design.blanks_open_part") }
    : { href: `${design}/pages/${page}`, words: t("design.blanks_open_page") };
}

/** The warnings, and publishing all the same. */
export function PublishWarnings(props: { readonly of: ReturnType<typeof usePublishing> }) {
  const { warnings, pending, back, anyway } = props.of;
  const { siteId } = useParams();
  if (warnings === undefined) return null;
  const blanks = warnings.confirm.some((c) => c.code === "blank_left");
  const others = warnings.confirm.some((c) => c.code !== "blank_left");
  return (
    <div role="alert">
      <Note tone="amber">
        {blanks && !others
          ? t("design.blanks_lead")
          : t("admin.sitedesign.site_design.the_accessibility_check_found_things")}
        <ul className={records.issues}>
          {warnings.messages.map((line, i) => {
            const to = blankPlace(siteId, warnings.confirm[i]);
            return (
              <li key={i}>
                {line}
                {to === undefined ? null : (
                  <>
                    {" "}
                    <TextLink href={to.href}>{to.words}</TextLink>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </Note>
      <div className={settings.row}>
        <Button variant="secondary" onPress={back}>
          {t("admin.sitedesign.site_design.go_back_and_fix_them")}
        </Button>
        <Button variant="primary" isDisabled={pending} onPress={anyway}>
          {t("admin.sitedesign.site_design.publish_anyway")}
        </Button>
      </div>
    </div>
  );
}

export function PublishBar(props: {
  /** What waits; undefined when nothing does. */
  readonly text: string | undefined;
  /** Said in its place when there is nothing to publish. */
  readonly note?: string | undefined;
  readonly publish: (confirm?: Confirmation["confirm"]) => Promise<unknown>;
  /** What is said once it is published, and once it is thrown away. */
  readonly published: string;
  readonly discarded?: string;
  readonly discard: () => Promise<unknown>;
  /** Reads again what publishing or throwing away changed. */
  readonly refresh: () => Promise<unknown>;
  /** Called once they were thrown away and `refresh` is done. */
  readonly onDiscarded?: () => void;
  /** The words of its buttons, where they aren't the site's. */
  readonly words?: {
    readonly publish: string;
    readonly sure: string;
    /** Throwing them away, and saying yes to that. */
    readonly discard?: string;
    readonly discardYes?: string;
  };
  /** Beside the buttons, or alone when nothing waits. */
  readonly more?: ReactNode;
}) {
  const publishing = usePublishing(props);
  const { done, say: setDone, warnings } = publishing;
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const discard = useMutation({
    mutationFn: props.discard,
    onSuccess: async () => {
      setConfirmDiscard(false);
      setDone(
        props.discarded ?? t("admin.sitedesign.site_design.your_changes_were_thrown_away_the"),
      );
      await props.refresh();
      props.onDiscarded?.();
    },
  });
  if (props.text === undefined) {
    return (
      <div aria-live="polite">
        {done === undefined ? null : <Note tone="green">{done}</Note>}
        {props.note === undefined ? null : <p className={records.meta}>{props.note}</p>}
        {props.more}
      </div>
    );
  }
  return (
    <div aria-live="polite">
      <div className={styles.draftBar}>
        <p className={styles.draftText}>{props.text}</p>
        {confirmDiscard ? (
          <div className={settings.row}>
            <span>
              {props.words?.sure ?? t("admin.sitedesign.site_design.throw_these_changes_away")}
            </span>
            <Button
              variant="primary"
              isDisabled={discard.isPending}
              onPress={() => {
                discard.mutate();
              }}
            >
              {props.words?.discardYes ?? t("admin.sitedesign.site_design.throw_them_away")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setConfirmDiscard(false);
              }}
            >
              {t("admin.sitedesign.site_design.keep_them")}
            </Button>
          </div>
        ) : warnings !== undefined ? (
          <PublishWarnings of={publishing} />
        ) : (
          <div className={settings.row}>
            <Button variant="primary" isDisabled={publishing.pending} onPress={publishing.press}>
              {props.words?.publish ?? t("admin.sitedesign.site_design.publish_changes")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setDone(undefined);
                setConfirmDiscard(true);
              }}
            >
              {props.words?.discard ?? t("admin.sitedesign.site_design.discard_changes")}
            </Button>
            {props.more}
          </div>
        )}
        <Problems error={publishing.error ?? discard.error} />
      </div>
    </div>
  );
}
