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
          <TextLink href={`/sites/${siteId}`}>← Item records</TextLink>
          <h1 className={styles.pageTitle}>Wizards</h1>
          <p className={styles.lead}>
            Guided, one question at a time, for {props.siteName}. Every answer is saved as you go,
            so you can stop and pick it up here later. Only you see your unfinished wizards.
          </p>
        </div>
      </div>
      {WIZARDS.length === 0 ? null : (
        <section className={styles.panel} aria-labelledby="wizards-start">
          <h2 id="wizards-start" className={styles.sectionTitle}>
            Start one
          </h2>
          <ul>
            {WIZARDS.map((w) => (
              <li key={w.key}>
                <TextLink href={w.path(siteId)}>{w.label}</TextLink>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={styles.panel} aria-labelledby="wizards-unfinished">
        <h2 id="wizards-unfinished" className={styles.sectionTitle}>
          Unfinished wizards
        </h2>
        {drafts.isPending ? (
          <p role="status">Loading…</p>
        ) : drafts.isError ? (
          <Note tone="amber">{problemText(drafts.error)}</Note>
        ) : drafts.data.drafts.length === 0 ? (
          <p className={styles.meta}>None. Wizards you stop before saving are kept here.</p>
        ) : (
          <ul aria-label="Unfinished wizards">
            {drafts.data.drafts.map((d) => {
              const w = wizardEntry(d.wizard);
              return (
                <li key={d.id}>
                  {w === undefined ? (
                    <>{d.label} (a wizard no longer offered)</>
                  ) : (
                    <TextLink href={w.path(siteId, d.id)}>
                      {w.label}: {d.label}
                    </TextLink>
                  )}{" "}
                  <span className={styles.meta}>saved {when(d.updatedAt)}</span>{" "}
                  <Button
                    variant="link"
                    isDisabled={busy}
                    aria-label={`Delete the unfinished wizard ${d.label}`}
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
                    Delete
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
