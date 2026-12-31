/**
 * Items shared with a site (T-041e, D-094). Its manager sees offers waiting
 * for an answer (accept or decline), the items accepted (remove, asked
 * first), and the two IDs to give whoever wants to offer this site an item.
 * Anyone else who may see the whole of the site's catalog sees the accepted
 * items. Each item opens read-only, showing only what its home site's public
 * pages show, with its home site and organization named. The server decides
 * who sees what; a 403 is said in words.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, problemText } from "../api";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { ConfirmPanel } from "../records/controls";
import { KIND_LABELS, valueText, whenText } from "../records/model";
import styles from "../records/Records.module.css";
import { homeText, isId, itemTitle, viewLabel, type IncomingShare } from "./model";
import {
  moveShare,
  nextSharePage,
  refreshShares,
  useShareOffers,
  useSharedItem,
  useSharedItems,
  type ShareMove,
} from "./queries";
import { useMorePages } from "./paging";
import { ShowMore } from "./ShowMore";
import { t } from "../i18n";

/** A record kind in words; only the admin's own labels, never a prototype key. */
function kindText(kind: string): string {
  return Object.hasOwn(KIND_LABELS, kind) ? (KIND_LABELS[kind] ?? kind) : kind;
}

const ENDED: Readonly<Record<ShareMove, string>> = {
  get accept() {
    return t("admin.shares.shared_with_site.that_offer_isn_t_open_any");
  },
  get decline() {
    return t("admin.shares.shared_with_site.that_offer_isn_t_open_any");
  },
  get remove() {
    return t("admin.shares.shared_with_site.that_item_isn_t_shared_with");
  },
  get withdraw() {
    return t("admin.shares.shared_with_site.that_share_had_already_ended");
  },
};

const DONE: Readonly<Record<ShareMove, string>> = {
  get accept() {
    return t("admin.shares.shared_with_site.accepted_the_item_is_now_listed");
  },
  get decline() {
    return t("admin.shares.shared_with_site.declined_the_other_site_sees_that");
  },
  get remove() {
    return t("admin.shares.shared_with_site.removed_this_site_no_longer_shows");
  },
  get withdraw() {
    return t("admin.shares.shared_with_site.withdrawn");
  },
};

function itemPath(siteId: string, shareId: string): string | undefined {
  return isId(siteId) && isId(shareId) ? `/sites/${siteId}/shared/${shareId}` : undefined;
}

function SharedTable(props: {
  readonly siteId: string;
  readonly caption: string;
  readonly shares: readonly IncomingShare[];
  readonly actions?: (share: IncomingShare) => ReactNode;
}) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption>{props.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t("admin.shares.shared_with_site.title")}</th>
            <th scope="col">{t("admin.shares.shared_with_site.kind")}</th>
            <th scope="col">{t("admin.shares.shared_with_site.from")}</th>
            <th scope="col">{t("admin.shares.shared_with_site.offered")}</th>
            {props.actions === undefined ? null : (
              <th scope="col">{t("admin.shares.shared_with_site.actions")}</th>
            )}
          </tr>
        </thead>
        <tbody>
          {props.shares.map((share) => {
            const href = share.state === "accepted" ? itemPath(props.siteId, share.id) : undefined;
            return (
              <tr key={share.id}>
                <td>
                  {share.item === null ? (
                    <>
                      {itemTitle(share)}
                      <br />
                      <span className={styles.meta}>
                        {t("admin.shares.shared_with_site.its_home_site_doesn_t")}
                      </span>
                    </>
                  ) : href === undefined ? (
                    share.item.title
                  ) : (
                    <TextLink href={href}>{share.item.title}</TextLink>
                  )}
                </td>
                <td>
                  {share.item === null
                    ? t("admin.shares.shared_with_site.not_shown")
                    : kindText(share.item.kind)}
                </td>
                <td>
                  {share.item === null
                    ? t("admin.shares.shared_with_site.not_shown")
                    : homeText(share.item)}
                </td>
                <td>{whenText(share.offeredAt)}</td>
                {props.actions === undefined ? null : (
                  <td className={styles.actions}>{props.actions(share)}</td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** `/sites/:siteId/shared`. */
export function SharedWithSite(props: {
  readonly siteId: string;
  readonly siteName: string;
  readonly organizationId: string;
}) {
  const queries = useQueryClient();
  const offers = useShareOffers(props.siteId);
  const notManager = offers.error instanceof ApiError && offers.error.status === 403;
  const items = useSharedItems(props.siteId, notManager);
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<IncomingShare>();
  const offeredPages = useMorePages(offers.data?.offered, offers.dataUpdatedAt, (before) =>
    nextSharePage(props.siteId, "offered", before),
  );
  const acceptedPages = useMorePages(offers.data?.accepted, offers.dataUpdatedAt, (before) =>
    nextSharePage(props.siteId, "accepted", before),
  );
  const itemPages = useMorePages(items.data, items.dataUpdatedAt, (before) =>
    nextSharePage(props.siteId, "items", before),
  );

  // A ref, not only state: a second press before the re-render must not send twice.
  const moving = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The pressed button's row or the confirmation is gone: focus the result.
    if (status !== undefined) statusRef.current?.focus();
  }, [status]);

  async function move(share: IncomingShare, how: ShareMove) {
    if (moving.current) return;
    moving.current = true;
    setBusy(true);
    let result: { tone: "green" | "amber"; text: string };
    try {
      await moveShare(props.siteId, share.id, how);
      result = { tone: "green", text: DONE[how] };
    } catch (error) {
      result = {
        tone: "amber",
        text:
          error instanceof ApiError && (error.status === 404 || error.status === 422)
            ? ENDED[how]
            : problemText(error),
      };
    }
    // Buttons stay disabled until the lists show the move.
    await refreshShares(queries, props.siteId);
    setRemoving(undefined);
    setStatus(result);
    setBusy(false);
    moving.current = false;
  }

  const loadFailed = (error: unknown, retry: () => void) => (
    <div className={styles.actions}>
      <Note tone="amber" alert>
        {t("admin.shares.shared_with_site.the_list_couldn_t_be_loaded", {
          problem: problemText(error),
        })}
      </Note>
      <Button variant="secondary" onPress={retry}>
        {t("admin.shares.shared_with_site.load_the_list_again")}
      </Button>
    </div>
  );

  let body: ReactNode;
  if (offers.isPending) {
    body = <p role="status">{t("admin.shares.shared_with_site.loading_the_items_shared_with")}</p>;
  } else if (offers.isSuccess) {
    const waiting = offeredPages.rows;
    const accepted = acceptedPages.rows;
    body = (
      <>
        <Note tone="blue">
          {t("admin.shares.shared_with_site.to_be_offered_items_give_the", {
            siteId: props.siteId,
            organizationId: props.organizationId,
          })}
        </Note>
        <section className={styles.panel} aria-labelledby="offers-title">
          <h2 id="offers-title" className={styles.sectionTitle}>
            {t("admin.shares.shared_with_site.waiting_for_your_answer")}
          </h2>
          {waiting.length === 0 ? (
            <p>{t("admin.shares.shared_with_site.no_offers_are_waiting")}</p>
          ) : (
            <>
              <p className={styles.meta}>
                {t("admin.shares.shared_with_site.an_accepted_item_shows_on")}
              </p>
              <SharedTable
                siteId={props.siteId}
                caption={t("admin.shares.shared_with_site.offers_waiting_for_an_answer")}
                shares={waiting}
                actions={(share) => (
                  <>
                    <Button
                      variant="secondary"
                      isDisabled={busy}
                      onPress={() => void move(share, "accept")}
                    >
                      {t("admin.shares.shared_with_site.accept_share", { share: itemTitle(share) })}
                    </Button>
                    <Button
                      variant="link"
                      isDisabled={busy}
                      onPress={() => void move(share, "decline")}
                    >
                      {t("admin.shares.shared_with_site.decline_share", {
                        share: itemTitle(share),
                      })}
                    </Button>
                  </>
                )}
              />
            </>
          )}
          <ShowMore pages={offeredPages} what={t("admin.shares.shared_with_site.offers")} />
        </section>
        <section className={styles.panel} aria-labelledby="accepted-title">
          <h2 id="accepted-title" className={styles.sectionTitle}>
            {t("admin.shares.shared_with_site.shared_with_this_site")}
          </h2>
          {accepted.length === 0 ? (
            <p>{t("admin.shares.shared_with_site.nothing_is_shared_with_this")}</p>
          ) : (
            <SharedTable
              siteId={props.siteId}
              caption={t("admin.shares.shared_with_site.items_shared_with_this_site")}
              shares={accepted}
              actions={(share) => (
                <Button
                  variant="link"
                  isDisabled={busy}
                  onPress={() => {
                    setRemoving(share);
                  }}
                >
                  {share.item === null
                    ? t("admin.shares.shared_with_site.remove_the_hidden_item_offered_offered", {
                        offeredAt: whenText(share.offeredAt),
                        id: share.id.slice(0, 8),
                      })
                    : t("admin.shares.shared_with_site.remove_title", { title: share.item.title })}
                </Button>
              )}
            />
          )}
          <ShowMore pages={acceptedPages} what={t("admin.shares.shared_with_site.shared_items")} />
        </section>
      </>
    );
  } else if (!notManager) {
    body = loadFailed(offers.error, () => void offers.refetch());
  } else if (items.isPending) {
    body = <p role="status">{t("admin.shares.shared_with_site.loading_the_items_shared_with")}</p>;
  } else if (items.isError) {
    body =
      items.error instanceof ApiError && items.error.status === 403 ? (
        <Note tone="blue">{t("admin.shares.shared_with_site.only_people_who_can_see")}</Note>
      ) : (
        loadFailed(items.error, () => void items.refetch())
      );
  } else {
    body =
      itemPages.rows.length === 0 ? (
        <p>{t("admin.shares.shared_with_site.nothing_is_shared_with_this")}</p>
      ) : (
        <>
          <SharedTable
            siteId={props.siteId}
            caption={t("admin.shares.shared_with_site.items_shared_with_this_site")}
            shares={itemPages.rows}
          />
          <ShowMore pages={itemPages} what={t("admin.shares.shared_with_site.shared_items")} />
        </>
      );
  }

  return (
    <>
      <div>
        <h1 className={styles.pageTitle}>
          {t("admin.shares.shared_with_site.shared_with_this_site")}
        </h1>
        <p className={styles.lead}>
          {t("admin.shares.shared_with_site.items_other_sites_have_shared_with", {
            siteName: props.siteName,
          })}
        </p>
      </div>
      <div ref={statusRef} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      <ConfirmPanel
        key={removing?.id ?? "closed"}
        isOpen={removing !== undefined}
        title={t("admin.shares.shared_with_site.remove_this_item_from_the")}
        confirmLabel={t("admin.shares.shared_with_site.remove")}
        danger
        busy={busy}
        onCancel={() => {
          setRemoving(undefined);
        }}
        onConfirm={() => {
          if (removing !== undefined) void move(removing, "remove");
        }}
      >
        <p>
          {t("admin.shares.shared_with_site.what_stops_showing_here_its_home", {
            what: removing === undefined ? "" : itemTitle(removing),
          })}
        </p>
      </ConfirmPanel>
      <div className={styles.stack} aria-busy={offers.isFetching || items.isFetching}>
        {body}
      </div>
    </>
  );
}

/** `/sites/:siteId/shared/:shareId`: one shared item, read-only. */
export function SharedItemScreen(props: { readonly siteId: string; readonly shareId: string }) {
  const share = useSharedItem(props.siteId, props.shareId);
  const back = (
    <BackLink href={`/sites/${props.siteId}/shared`}>
      {t("admin.shares.shared_with_site.back_to_shared_items")}
    </BackLink>
  );
  if (share.isPending)
    return <p role="status">{t("admin.shares.shared_with_site.loading_the_shared_item")}</p>;
  if (share.isError) {
    return (
      <>
        {back}
        <h1 className={styles.pageTitle}>
          {t("admin.shares.shared_with_site.shared_item_not_found")}
        </h1>
        {share.error instanceof ApiError && share.error.status === 404 ? (
          <Note tone="amber">{t("admin.shares.shared_with_site.there_is_no_such_shared")}</Note>
        ) : (
          <Note tone="amber" alert>
            {t("admin.shares.shared_with_site.the_item_couldn_t_be_loaded", {
              problem: problemText(share.error),
            })}
          </Note>
        )}
      </>
    );
  }
  // A share accepted into another of the person's sites isn't this site's.
  if (share.data.targetSiteId !== props.siteId || share.data.state !== "accepted") {
    return (
      <>
        {back}
        <h1 className={styles.pageTitle}>
          {t("admin.shares.shared_with_site.shared_item_not_found")}
        </h1>
        <Note tone="amber">{t("admin.shares.shared_with_site.there_is_no_such_shared")}</Note>
      </>
    );
  }
  const item = share.data.item;
  if (item === null) {
    return (
      <>
        {back}
        <h1 className={styles.pageTitle}>
          {t("admin.shares.shared_with_site.shared_item_not_found")}
        </h1>
        <p>{t("admin.shares.shared_with_site.there_is_no_such_shared")}</p>
      </>
    );
  }
  const fields = Object.entries(item.fields).filter(([, v]) => valueText(v) !== "");
  return (
    <>
      {back}
      <div>
        <h1 className={styles.pageTitle}>{item.title}</h1>
        <p className={styles.lead}>
          {t("admin.shares.shared_with_site.kind_shared_by_item", {
            kind: kindText(item.kind),
            item: homeText(item),
          })}
        </p>
      </div>
      <Note tone="blue">{t("admin.shares.shared_with_site.read_only_this_is_what")}</Note>
      {fields.length === 0 ? (
        <p>{t("admin.shares.shared_with_site.its_public_pages_show_no")}</p>
      ) : (
        <dl className={styles.grid}>
          {fields.map(([key, value]) => (
            <div key={key} className={styles.pair}>
              <dt>{viewLabel(item, key)}</dt>
              <dd>{valueText(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  );
}
