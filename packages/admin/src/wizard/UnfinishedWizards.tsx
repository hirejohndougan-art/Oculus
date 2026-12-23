/**
 * Unfinished wizards (T-179, D-385): the person's own wizards on this site
 * that were stopped before saving, newest first, each to pick up where it
 * was left or to delete. Only their names are listed; the answers are read
 * when one is opened. Nobody else sees them.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import styles from "../records/Records.module.css";
import { deleteWizardDraft, listWizardDrafts } from "./drafts";
import { WIZARDS, wizardEntry } from "./registry";
import { t } from "../i18n";

function when(stamp: string): string {
  const d = new Date(stamp);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function UnfinishedWizards(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const client = useQueryClient();
  const key = ["wizard-drafts", siteId];
  const drafts = useQuery({ queryKey: key, queryFn: () => listWizardDrafts(siteId) });
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  return (
    <div>
      <div className={styles.header}>
        <div>
          <TextLink href={`/sites/${siteId}`}>
            {"← "}
            {t("admin.wizard.unfinished_wizards.item_records")}
          </TextLink>
          <h1 className={styles.pageTitle}>{t("admin.wizard.unfinished_wizards.wizards")}</h1>
          <p className={styles.lead}>
            {t("admin.wizard.unfinished_wizards.guided_one_question_at_a_time", {
              siteName: props.siteName,
            })}
          </p>
        </div>
      </div>
      {WIZARDS().length === 0 ? null : (
        <section className={styles.panel} aria-labelledby="wizards-start">
          <h2 id="wizards-start" className={styles.sectionTitle}>
            {t("admin.wizard.unfinished_wizards.start_one")}
          </h2>
          <ul>
            {WIZARDS().map((w) => (
              <li key={w.key}>
                <TextLink href={w.path(siteId)}>{w.label}</TextLink>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={styles.panel} aria-labelledby="wizards-unfinished">
        <h2 id="wizards-unfinished" className={styles.sectionTitle}>
          {t("admin.wizard.unfinished_wizards.unfinished_wizards")}
        </h2>
        {drafts.isPending ? (
          <p role="status">{t("admin.wizard.unfinished_wizards.loading")}</p>
        ) : drafts.isError ? (
          <Note tone="amber">{problemText(drafts.error)}</Note>
        ) : drafts.data.drafts.length === 0 ? (
          <p className={styles.meta}>
            {t("admin.wizard.unfinished_wizards.none_wizards_you_stop_before")}
          </p>
        ) : (
          <ul aria-label={t("admin.wizard.unfinished_wizards.unfinished_wizards")}>
            {drafts.data.drafts.map((d) => {
              const w = wizardEntry(d.wizard);
              return (
                <li key={d.id}>
                  {w === undefined ? (
                    <>
                      {t("admin.wizard.unfinished_wizards.label_a_wizard_no_longer_offered", {
                        label: d.label,
                      })}
                    </>
                  ) : (
                    <TextLink href={w.path(siteId, d.id)}>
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
                      { label: d.label },
                    )}
                    onPress={() => {
                      setBusy(true);
                      setProblem(undefined);
                      deleteWizardDraft(siteId, d.id, d.version)
                        .then(() => client.invalidateQueries({ queryKey: key }))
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
        )}
      </section>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}
