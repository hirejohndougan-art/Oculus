/**
 * A person's unfinished wizards as a list (S-931b): each with when it was
 * saved, a link that opens it where it was left, and a delete button. The
 * Wizards page lists all of a site's; a screen's "Pick up where you left
 * off" box only its own. The server lists nobody else's.
 */
import { useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import styles from "../records/Records.module.css";
import rows from "../records/Rows.module.css";
import {
  deleteWizardDraft,
  listWizardDrafts,
  readWizardDraft,
  type WizardDraftSummary,
} from "./drafts";
import { wizardEntry, wizardsAt, type WizardHome } from "./registry";
import { t } from "../i18n";

export const draftsKey = (siteId: string) => ["wizard-drafts", siteId] as const;

function when(stamp: string): string {
  const d = new Date(stamp);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** A draft and the site it is kept on. */
export interface SiteDraft extends WizardDraftSummary {
  readonly siteId: string;
}

export function DraftList(props: {
  readonly label: string;
  readonly drafts: readonly SiteDraft[];
}) {
  const client = useQueryClient();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <ul className={rows.lines} aria-label={props.label}>
        {props.drafts.map((d) => {
          const w = wizardEntry(d.wizard);
          return (
            <li key={d.id}>
              {w === undefined ? (
                t("admin.wizard.unfinished_wizards.label_a_wizard_no_longer_offered", {
                  label: d.label,
                })
              ) : (
                <TextLink href={w.path(d.siteId, d.id)}>
                  {w.label}: {d.label}
                </TextLink>
              )}{" "}
              <span className={styles.meta}>
                {t("admin.wizard.unfinished_wizards.saved_updated_at", {
                  updatedAt: when(d.updatedAt),
                })}
              </span>{" "}
              <Button
                variant="link"
                isDisabled={busy}
                aria-label={t(
                  "admin.wizard.unfinished_wizards.delete_the_unfinished_wizard_label",
                  {
                    label: d.label,
                  },
                )}
                onPress={() => {
                  setBusy(true);
                  setProblem(undefined);
                  deleteWizardDraft(d.siteId, d.id, d.version)
                    .then(() => client.invalidateQueries({ queryKey: draftsKey(d.siteId) }))
                    .catch((error: unknown) => {
                      setProblem(problemText(error));
                    })
                    .finally(() => {
                      setBusy(false);
                    });
                }}
              >
                {t("admin.wizard.unfinished_wizards.delete")}
              </Button>
            </li>
          );
        })}
      </ul>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </>
  );
}

/** Whether a draft's answers name `recordId` among its items (Move, Lend and Deaccession keep them so). */
export function namesRecord(answers: Readonly<Record<string, unknown>>, recordId: string): boolean {
  return ["moving", "items", "records"].some((key) => {
    const list = answers[key];
    return (
      Array.isArray(list) &&
      list.some(
        (x: unknown) =>
          typeof x === "object" &&
          x !== null &&
          (x as { readonly recordId?: unknown }).recordId === recordId,
      )
    );
  });
}

/**
 * "Pick up where you left off" (S-931b): the person's unfinished wizards
 * that belong to this screen, quietly at its top. Nothing at all when there
 * are none, while they load or when they can't be read: it never asks for
 * anything, and what isn't finished or deleted stays saved.
 */
export function UnfinishedHere(props: {
  readonly home: WizardHome;
  readonly siteIds: readonly string[];
  /** An item's own page: only the ones that name it. */
  readonly recordId?: string;
}) {
  const { recordId } = props;
  const keys = new Set(wizardsAt(props.home).map((w) => w.key));
  const lists = useQueries({
    queries: props.siteIds.map((siteId) => ({
      queryKey: draftsKey(siteId),
      queryFn: () => listWizardDrafts(siteId),
      retry: false,
    })),
  });
  const here = props.siteIds
    .flatMap((siteId, i) =>
      (lists[i]?.data?.drafts ?? []).map((d): SiteDraft => ({ ...d, siteId })),
    )
    .filter((d) => keys.has(d.wizard));
  // Which item a draft is about is in its answers, so an item's page reads
  // the few that could be about it.
  const contents = useQueries({
    queries: (recordId === undefined ? [] : here).map((d) => ({
      queryKey: ["wizard-draft", d.siteId, d.id, d.version],
      queryFn: () => readWizardDraft(d.siteId, d.id),
      retry: false,
      gcTime: 0,
    })),
  });
  const shown =
    recordId === undefined
      ? here
      : here.filter((_, i) => {
          const answers = contents[i]?.data?.contents.answers;
          return answers !== undefined && namesRecord(answers, recordId);
        });
  if (shown.length === 0) return null;
  const newest = [...shown].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <section className={styles.panel} aria-labelledby={`unfinished-${props.home}`}>
      <h2 id={`unfinished-${props.home}`} className={styles.sectionTitle}>
        {t("wizard.here.pick_up")}
      </h2>
      <DraftList label={t("wizard.here.pick_up")} drafts={newest} />
    </section>
  );
}
