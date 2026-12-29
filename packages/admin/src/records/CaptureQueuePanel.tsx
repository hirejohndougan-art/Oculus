/**
 * What waits on this phone to be sent (T-145c, D-337): each photo and draft,
 * whether it waits or the server refused it, with "Try again" and "Delete",
 * and "Send now". Deleting asks first: what waits here is nowhere else, and
 * a draft takes its photos with it (S-1730).
 */
import { useState } from "react";
import { Button, Note } from "../components/ui";
import type { QueueEntry } from "./captureQueue";
import type { CaptureQueue } from "./useCaptureQueue";
import { ConfirmPanel } from "./controls";
import styles from "./Records.module.css";
import { t } from "../i18n";

function what(entry: QueueEntry): string {
  if (entry.kind === "draft")
    return t("admin.records.capture_queue_panel.new_draft_title", { title: entry.title });
  return t("admin.records.capture_queue_panel.photo_entry_for_target_title", {
    entry: entry.name,
    targetTitle: entry.targetTitle,
  });
}

function stateText(entry: QueueEntry, queue: CaptureQueue): string {
  if (entry.state === "refused")
    return entry.message ?? t("admin.records.capture_queue_panel.the_server_didn_t_take_it");
  if (entry.kind === "photo" && "draftKey" in entry.target) {
    const draft = queue.entries.find(
      (e) => e.key === (entry.target as { draftKey: number }).draftKey,
    );
    if (draft?.state === "refused")
      return t("admin.records.capture_queue_panel.waits_for_its_draft_which_the");
  }
  return queue.sending
    ? t("admin.records.capture_queue_panel.sending")
    : t("admin.records.capture_queue_panel.waiting_to_be_sent");
}

export function CaptureQueuePanel(props: { readonly queue: CaptureQueue }) {
  const { queue } = props;
  const [asked, setAsked] = useState<number>();
  const deleting = queue.entries.find((e) => e.key === asked);
  const photosWithIt = queue.entries.filter(
    (e) => e.kind === "photo" && "draftKey" in e.target && e.target.draftKey === deleting?.key,
  ).length;
  if (queue.entries.length === 0) return null;
  const waiting = queue.entries.filter((e) => e.state === "waiting").length;
  return (
    <section className={styles.panel} aria-labelledby="queue-title">
      <h2 id="queue-title" className={styles.sectionTitle}>
        {t("admin.records.capture_queue_panel.waiting_on_this_phone")}
      </h2>
      <p className={styles.meta} role="status">
        {waiting === 0
          ? t("admin.records.capture_queue_panel.nothing_waits_to_be_sent")
          : t("admin.records.capture_queue_panel.n_things_wait_to_be_sent", { waiting })}
        {queue.offline && waiting > 0
          ? t("admin.records.capture_queue_panel.the_server_can_t_be")
          : ""}
      </p>
      <Note tone="blue">{t("admin.records.capture_queue_panel.these_are_kept_only_in")}</Note>
      <ul
        className={styles.uploads}
        aria-label={t("admin.records.capture_queue_panel.waiting_to_be_sent")}
      >
        {queue.entries.map((e) => (
          <li key={e.key} className={styles.upload}>
            <span className={styles.uploadName}>
              {what(e)}
              {e.siteId === queue.siteId ? "" : t("admin.records.capture_queue_panel.another_site")}
            </span>
            <span className={styles.meta}>{stateText(e, queue)}</span>
            {e.state === "refused" ? (
              <Button variant="secondary" onPress={() => void queue.retry(e.key)}>
                {t("admin.records.capture_queue_panel.try_again")}
              </Button>
            ) : null}
            <Button
              variant="link"
              onPress={() => {
                setAsked(e.key);
              }}
            >
              {t("admin.records.capture_queue_panel.delete_what", {
                what:
                  e.kind === "draft"
                    ? t("admin.records.capture_queue_panel.this_draft")
                    : t("admin.records.capture_queue_panel.this_photo"),
              })}
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmPanel
        isOpen={deleting !== undefined}
        title={t("admin.records.capture_queue_panel.delete_it_title", {
          what: deleting === undefined ? "" : what(deleting),
        })}
        confirmLabel={t("admin.records.capture_queue_panel.delete_it")}
        danger
        onCancel={() => {
          setAsked(undefined);
        }}
        onConfirm={() => {
          setAsked(undefined);
          if (deleting !== undefined) void queue.discard(deleting.key);
        }}
      >
        <p>{t("admin.records.capture_queue_panel.only_on_this_phone", { photos: photosWithIt })}</p>
      </ConfirmPanel>
      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={queue.sending || waiting === 0}
          onPress={() => void queue.send()}
        >
          {t("admin.records.capture_queue_panel.send_now")}
        </Button>
      </div>
    </section>
  );
}
