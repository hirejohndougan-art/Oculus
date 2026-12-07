/**
 * What waits on this phone to be sent (T-145c, D-337): each photo and draft,
 * whether it waits or the server refused it, with "Try again" and "Delete",
 * and "Send now".
 */
import { Button, Note } from "../components/ui";
import type { QueueEntry } from "./captureQueue";
import type { CaptureQueue } from "./useCaptureQueue";
import styles from "./Records.module.css";

function what(entry: QueueEntry): string {
  if (entry.kind === "draft") return `New draft: ${entry.title}`;
  return `Photo ${entry.name}, for ${entry.targetTitle}`;
}

function stateText(entry: QueueEntry, queue: CaptureQueue): string {
  if (entry.state === "refused") return entry.message ?? "The server didn't take it.";
  if (entry.kind === "photo" && "draftKey" in entry.target) {
    const draft = queue.entries.find(
      (e) => e.key === (entry.target as { draftKey: number }).draftKey,
    );
    if (draft?.state === "refused") return "Waits for its draft, which the server didn't take.";
  }
  return queue.sending ? "Sending…" : "Waiting to be sent";
}

export function CaptureQueuePanel(props: { readonly queue: CaptureQueue }) {
  const { queue } = props;
  if (queue.entries.length === 0) return null;
  const waiting = queue.entries.filter((e) => e.state === "waiting").length;
  return (
    <section className={styles.panel} aria-labelledby="queue-title">
      <h2 id="queue-title" className={styles.sectionTitle}>
        Waiting on this phone
      </h2>
      <p className={styles.meta} role="status">
        {waiting === 0
          ? "Nothing waits to be sent."
          : `${String(waiting)} ${waiting === 1 ? "thing waits" : "things wait"} to be sent.`}
        {queue.offline && waiting > 0
          ? " The server can't be reached just now: they are sent when the signal is back."
          : ""}
      </p>
      <Note tone="blue">
        These are kept only in this browser until the server has them. Signing out deletes anything
        not yet sent, and anything still here after 7 days.
      </Note>
      <ul className={styles.uploads} aria-label="Waiting to be sent">
        {queue.entries.map((e) => (
          <li key={e.key} className={styles.upload}>
            <span className={styles.uploadName}>
              {what(e)}
              {e.siteId === queue.siteId ? "" : " (another site)"}
            </span>
            <span className={styles.meta}>{stateText(e, queue)}</span>
            {e.state === "refused" ? (
              <Button variant="secondary" onPress={() => void queue.retry(e.key)}>
                Try again
              </Button>
            ) : null}
            <Button variant="link" onPress={() => void queue.discard(e.key)}>
              {`Delete ${e.kind === "draft" ? "this draft" : "this photo"}`}
            </Button>
          </li>
        ))}
      </ul>
      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={queue.sending || waiting === 0}
          onPress={() => void queue.send()}
        >
          Send now
        </Button>
      </div>
    </section>
  );
}
