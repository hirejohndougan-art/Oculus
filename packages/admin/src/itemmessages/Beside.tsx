/**
 * A message from the public beside the photo tagger on a record's page
 * (T-196c4): opened from the message's card on the Item messages screen
 * (`?itemMessage=` on the record's address). It shows what the visitor
 * wrote and how they know, by their name only; a tag added while it is
 * open names the message in the tag's change log (never public, never the
 * sender). Loaded on first use (`lazy.tsx`).
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import type { ItemMessage } from "./ItemMessages";

export function Beside(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly messageId: string;
}) {
  const message = useQuery({
    queryKey: ["site", props.siteId, "item-message", props.messageId],
    queryFn: () =>
      api<{ message: ItemMessage }>(
        `/api/sites/${encodeURIComponent(props.siteId)}/item-messages/${encodeURIComponent(props.messageId)}`,
      ),
    retry: false,
  });
  if (message.isPending) return null;
  const m = message.data?.message;
  if (m?.recordId !== props.recordId) {
    return <Note tone="blue">{t("itemmessages.beside.gone")}</Note>;
  }
  return (
    <section className={records.panel} aria-labelledby="item-message-beside">
      <h2 id="item-message-beside" className={records.sectionTitle}>
        {t("itemmessages.beside.title", { name: m.senderName })}
      </h2>
      <p className={records.meta}>
        {t(`itemmessages.kind.${m.kind}`)} · {t("itemmessages.beside.tags_name_it")}
      </p>
      <p style={{ whiteSpace: "pre-wrap" }}>{m.message}</p>
      {m.howKnown === null ? null : (
        <p className={records.meta}>
          {t("itemmessages.how_known")}: {m.howKnown}
        </p>
      )}
      <p className={records.meta}>
        <TextLink
          href={`/sites/${props.siteId}/item-messages?record=${encodeURIComponent(props.recordId)}`}
        >
          {t("itemmessages.beside.back")}
        </TextLink>
      </p>
    </section>
  );
}
