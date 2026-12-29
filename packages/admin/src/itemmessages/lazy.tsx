/**
 * Item messages (T-196b): the site's screen, fetched when it is opened, and
 * the small count on a record's page, which links to it. Only the site's
 * managers get a count above zero (the server counts their sites only), so
 * nobody else sees the line.
 */
import { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { lazyPart } from "../lazyScreen";

const Screen = lazyPart(() => import("./ItemMessages").then((m) => ({ default: m.ItemMessages })));
const BesideScreen = lazyPart(() => import("./Beside").then((m) => ({ default: m.Beside })));

/** The message beside the photo tagger on a record's page (T-196c4), fetched when opened. */
export function ItemMessageBeside(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly messageId: string;
}) {
  return (
    <Suspense fallback={null}>
      <BesideScreen {...props} />
    </Suspense>
  );
}

/** `/sites/:siteId/item-messages`. */
export function ItemMessagesLazy() {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
      <Screen />
    </Suspense>
  );
}

/** "Messages from the public: 3 (1 new)" on a record's page, when it has any. */
export function ItemMessageCount(props: { readonly siteId: string; readonly recordId: string }) {
  const count = useQuery({
    queryKey: ["record", props.recordId, "item-messages-count"],
    queryFn: () =>
      api<{ all: number; unread: number }>(
        `/api/records/${encodeURIComponent(props.recordId)}/item-messages/count`,
      ),
  });
  if (count.data === undefined || count.data.all === 0) return null;
  return (
    <p className={records.meta}>
      {t("itemmessages.count", { all: count.data.all, unread: count.data.unread })}{" "}
      <TextLink
        href={`/sites/${props.siteId}/item-messages?record=${encodeURIComponent(props.recordId)}`}
      >
        {t("itemmessages.read_them")}
      </TextLink>
    </p>
  );
}
