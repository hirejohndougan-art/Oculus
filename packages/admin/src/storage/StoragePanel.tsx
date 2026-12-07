/**
 * A record's storage on its page (T-133f3, D-290): where it is now (with
 * its folder or position) and "Calculate extent", which adds up the boxes
 * it and everything filed under it sit in, as a draft for the extent field.
 * Staff-only; shown only when the server answers (it decides who may see).
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import styles from "../records/Records.module.css";
import { containerPath } from "./Container";
import { errorText } from "./Storage";

interface RecordStorage {
  readonly whereabouts: {
    readonly current: { readonly id: string };
    readonly currentLabel: string;
    readonly position: string | null;
    readonly since: string;
    readonly away: boolean;
  } | null;
}

interface ExtentFound {
  readonly containers: number;
  readonly withoutProfile: number;
  readonly cubicFeet: number;
  readonly notInContainers: number;
  readonly draft: string | null;
}

export function StoragePanel(props: { readonly recordId: string }) {
  const enc = encodeURIComponent(props.recordId);
  const where = useQuery({
    queryKey: ["record-storage", props.recordId],
    queryFn: () => api<RecordStorage>(`/api/records/${enc}/storage`),
    retry: false,
  });
  const [extent, setExtent] = useState<ExtentFound | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (where.data === undefined) return null;
  const w = where.data.whereabouts;

  async function calculate() {
    setBusy(true);
    setProblem(null);
    try {
      setExtent(await api<ExtentFound>(`/api/records/${enc}/extent`));
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="storage-title">
      <h2 id="storage-title" className={styles.sectionTitle}>
        Storage
      </h2>
      {w === null ? (
        <p className={styles.meta}>No location recorded yet.</p>
      ) : (
        <p>
          <TextLink href={containerPath(w.current.id)}>{w.currentLabel}</TextLink>
          {w.position === null ? "" : `, ${w.position}`} since {w.since}
          {w.away ? " (away from its usual place)" : ""}
        </p>
      )}
      <Button variant="secondary" onPress={() => void calculate()} isDisabled={busy}>
        Calculate extent
      </Button>
      {extent === null ? null : extent.draft === null ? (
        <p role="status">None of this or what is filed under it is in a container yet.</p>
      ) : (
        <p role="status">
          Draft extent: <strong>{extent.draft}</strong>. Copy it into the extent field if it is
          right.
          {extent.notInContainers > 0
            ? ` ${String(extent.notInContainers)} of the records aren't in a container.`
            : ""}
        </p>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}
