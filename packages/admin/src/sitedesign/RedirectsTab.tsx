/**
 * Design › Old links (T-088a, D-167; S-2860): old addresses of the site sent
 * on to where the page is now, so nobody lands on "Page not found".
 *
 * Three parts: add one; the addresses people tried lately that found nothing,
 * each a press away from being sent somewhere (`GET …/missed-addresses`:
 * times, never who); and the ones working now, listed 200 at a time by old
 * address (`GET /api/sites/:id/redirects`), changed (`PUT`) and removed
 * (`DELETE ?from=`, asked first). They work as soon as they are saved: they
 * are not part of the design draft. The server checks every one (core's
 * `validateSiteRedirect`: never to another web address) and its reasons are
 * shown; every value is shown as text.
 */
import { useState, type SubmitEvent } from "react";
import {
  useInfiniteQuery,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { STANDARD_PAGES } from "@oculus/core/standard-page-list";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import { EmptyPicture } from "../icons/EmptyPicture";
import { t } from "../i18n";
import { reasonsAt, standardName } from "./links";
import styles from "./Links.module.css";
import { namedParts, sitePagesKey } from "./pageLists";
import { useWhereTo, WhereTo } from "./WhereTo";

export interface SiteRedirect {
  readonly from: string;
  readonly to: string;
  readonly changedBy: string;
  readonly changedAt: string;
}

interface RedirectPage {
  readonly redirects: readonly SiteRedirect[];
  readonly total: number;
  readonly next: string | null;
}

interface Missed {
  readonly addresses: readonly { readonly address: string; readonly count: number }[];
}

export function siteRedirectsKey(siteId: string) {
  return ["site", siteId, "redirects"] as const;
}
const missedKey = (siteId: string) => ["site", siteId, "missed-addresses"] as const;

function redirectsPath(siteId: string): string {
  return `/api/sites/${encodeURIComponent(siteId)}/redirects`;
}

/** When it was last changed, in the reader's own words. */
function changedText(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** The addresses asked about at once. */
const ADDRESSES = 50;
/** One that may be a page of the site's own: a record's address, or one with a search or a comma, isn't. */
const isPage = (address: string) => /^\/(?!(?:records|items)\/)[^,?#]*$/.test(address);

/** The names of the pages at these addresses; one that is no page has none. */
function useAddressNames(
  siteId: string,
  addresses: readonly string[],
): ReadonlyMap<string, string> {
  const own = [...new Set(addresses)].filter(isPage);
  const chunks: string[][] = [];
  for (let i = 0; i < own.length; i += ADDRESSES) chunks.push(own.slice(i, i + ADDRESSES));
  const named = useQueries({
    queries: chunks.map((some) => ({
      queryKey: [...sitePagesKey(siteId), "at", some],
      queryFn: () => namedParts(siteId, { addresses: some }),
    })),
    combine: (answers) => answers.flatMap((a) => a.data ?? []),
  });
  return new Map([
    ...STANDARD_PAGES.flatMap((p) =>
      p.kind === "built_in" ? [[p.address, standardName(p.key)] as const] : [],
    ),
    ...named.flatMap((p) => (p.address === undefined ? [] : [[p.address, p.name] as const])),
  ]);
}

function Arrow() {
  return (
    <svg
      className={styles.arrow}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

/** An old address (typed, or this one) and where it is sent, saved together. */
function SendForm(props: {
  readonly siteId: string;
  readonly label: string;
  /** The old address, when it isn't to be typed. */
  readonly from?: string;
  /** Where it goes now, when it is being changed. */
  readonly now?: string;
  readonly button: string;
  readonly onSaved: (redirect: SiteRedirect) => void;
  readonly onCancel?: () => void;
}) {
  const { siteId, now, onCancel } = props;
  const [typed, setTyped] = useState("");
  const to = useWhereTo(siteId, {
    builtIn: true,
    ...(now === undefined ? {} : { start: now }),
  });
  const save = useMutation({
    mutationFn: () =>
      api<{ redirect: SiteRedirect }>(redirectsPath(siteId), {
        method: now === undefined ? "POST" : "PUT",
        body: { from: props.from ?? typed, to: to.page?.address ?? to.text },
      }),
    onSuccess: ({ redirect }) => {
      setTyped("");
      to.type("");
      props.onSaved(redirect);
    },
  });
  return (
    <form
      className={styles.stack}
      aria-label={props.label}
      onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <div className={styles.send}>
        {props.from === undefined ? (
          <div>
            <TextInput
              label={t("old_links.from")}
              help={t("old_links.from_help")}
              value={typed}
              onChange={setTyped}
              errors={reasonsAt(save.error, ["from"])}
              isRequired
            />
          </div>
        ) : null}
        <WhereTo
          label={t("old_links.to")}
          help={t("old_links.to_help")}
          to={to}
          errors={reasonsAt(save.error, ["to"])}
          autoFocus={props.from !== undefined}
        />
        <div className={styles.go}>
          <Button variant="primary" type="submit" isDisabled={save.isPending}>
            {props.button}
          </Button>
          {onCancel === undefined ? null : (
            <Button variant="secondary" onPress={onCancel}>
              {t("admin.sitedesign.redirects_tab.cancel")}
            </Button>
          )}
        </div>
      </div>
      {[...reasonsAt(save.error, ["from"]), ...reasonsAt(save.error, ["to"])].length > 0 ? null : (
        <Problems error={save.error} />
      )}
    </form>
  );
}

export function RedirectsTab(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const [done, setDone] = useState<string>();
  /** The old address whose place is being chosen, in either list. */
  const [open, setOpen] = useState<string>();
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: siteRedirectsKey(siteId) }),
      queries.invalidateQueries({ queryKey: missedKey(siteId) }),
    ]);
  const saved = (key: "saved" | "changed") => (redirect: SiteRedirect) => {
    const { from, to } = redirect;
    setDone(
      key === "saved"
        ? t("admin.sitedesign.redirects_tab.saved_from_now_goes_to_to", { from, to })
        : t("admin.sitedesign.redirects_tab.changed_from_now_goes_to_to", { from, to }),
    );
    setOpen(undefined);
    void refresh();
  };
  const choose = (address: string | undefined) => {
    setDone(undefined);
    setOpen(address);
  };

  return (
    <div className={styles.stack}>
      <p className={records.meta}>{t("old_links.lead")}</p>
      <section className={records.panel} aria-labelledby="old-links-add">
        <h2 id="old-links-add" className={records.sectionTitle}>
          {t("old_links.add_one")}
        </h2>
        <SendForm
          siteId={siteId}
          label={t("old_links.add_one")}
          button={t("old_links.add")}
          onSaved={saved("saved")}
        />
      </section>
      <div aria-live="polite">{done === undefined ? null : <Note tone="green">{done}</Note>}</div>
      <MissedAddresses siteId={siteId} open={open} onOpen={choose} onSaved={saved("saved")} />
      <WorkingNow
        siteId={siteId}
        open={open}
        onOpen={choose}
        onSaved={saved("changed")}
        onRemoved={(old) => {
          setDone(t("admin.sitedesign.redirects_tab.removed_the_redirect_from_old", { old }));
          return refresh();
        }}
      />
    </div>
  );
}

interface ListProps {
  readonly siteId: string;
  readonly open: string | undefined;
  readonly onOpen: (address: string | undefined) => void;
  readonly onSaved: (redirect: SiteRedirect) => void;
}

function MissedAddresses({ siteId, open, onOpen, onSaved }: ListProps) {
  const queries = useQueryClient();
  const at = `/api/sites/${encodeURIComponent(siteId)}/missed-addresses`;
  const missed = useQuery({ queryKey: missedKey(siteId), queryFn: () => api<Missed>(at) });
  const [ignored, setIgnored] = useState<string>();
  const ignore = useMutation({
    mutationFn: (body: { readonly address: string; readonly ignore: boolean }) =>
      api<Missed>(`${at}/ignore`, { method: "POST", body }),
    onSuccess: (now, asked) => {
      queries.setQueryData(missedKey(siteId), now);
      setIgnored(asked.ignore ? asked.address : undefined);
    },
  });
  const failed = missed.error ?? ignore.error;
  const addresses = missed.data?.addresses ?? [];
  return (
    <section className={records.panel} aria-labelledby="old-links-missed">
      <h2 id="old-links-missed" className={records.sectionTitle}>
        {t("old_links.missed")}
      </h2>
      <p className={records.meta}>{t("old_links.missed_lead")}</p>
      {failed === null ? null : (
        <Note tone="amber" alert>
          {problemText(failed)}
        </Note>
      )}
      <div role="status" className={styles.head}>
        {ignored === undefined ? null : (
          <>
            <span>{t("old_links.ignored", { address: ignored })}</span>
            <Button
              variant="link"
              isDisabled={ignore.isPending}
              onPress={() => {
                ignore.mutate({ address: ignored, ignore: false });
              }}
            >
              {t("old_links.undo")}
            </Button>
          </>
        )}
      </div>
      {missed.data === undefined ? (
        missed.error === null ? (
          <p role="status">{t("admin.sitedesign.redirects_tab.loading")}</p>
        ) : null
      ) : addresses.length === 0 ? (
        <p>{t("old_links.missed_none")}</p>
      ) : (
        <ul className={styles.rows}>
          {addresses.map(({ address, count }) => (
            <li key={address} className={styles.row}>
              <div className={styles.words}>
                <strong>{address}</strong>
              </div>
              <span className={records.meta}>{t("old_links.times", { count })}</span>
              <Button
                variant="secondary"
                aria-label={t("old_links.send_address", { address })}
                expanded={open === address}
                onPress={() => {
                  onOpen(open === address ? undefined : address);
                }}
              >
                {t("old_links.send")}
              </Button>
              <Button
                variant="link"
                aria-label={t("old_links.ignore_address", { address })}
                isDisabled={ignore.isPending}
                onPress={() => {
                  ignore.mutate({ address, ignore: true });
                }}
              >
                {t("old_links.ignore")}
              </Button>
              {open === address ? (
                <SendForm
                  siteId={siteId}
                  label={t("old_links.send_address", { address })}
                  from={address}
                  button={t("old_links.add")}
                  onSaved={onSaved}
                  onCancel={() => {
                    onOpen(undefined);
                  }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function WorkingNow({
  siteId,
  open,
  onOpen,
  onSaved,
  onRemoved,
}: ListProps & { readonly onRemoved: (old: string) => Promise<unknown> }) {
  const list = useInfiniteQuery({
    queryKey: siteRedirectsKey(siteId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<RedirectPage>(
        pageParam === null
          ? redirectsPath(siteId)
          : `${redirectsPath(siteId)}?after=${encodeURIComponent(pageParam)}`,
      ),
    getNextPageParam: (last) => last.next,
  });
  const [removing, setRemoving] = useState<string>();
  const remove = useMutation({
    mutationFn: (old: string) =>
      api<{ removed: true }>(`${redirectsPath(siteId)}?from=${encodeURIComponent(old)}`, {
        method: "DELETE",
      }),
    onSuccess: async (_reply, old) => {
      setRemoving(undefined);
      await onRemoved(old);
    },
  });
  const rows = list.data?.pages.flatMap((p) => p.redirects) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const names = useAddressNames(
    siteId,
    rows.map((r) => r.to),
  );
  return (
    <section className={records.panel} aria-labelledby="old-links-working">
      <h2 id="old-links-working" className={records.sectionTitle}>
        {t("old_links.working")}
      </h2>
      <Problems error={remove.error} />
      <ConfirmPanel
        isOpen={removing !== undefined}
        title={t("old_links.remove_ask", { address: removing ?? "" })}
        confirmLabel={t("old_links.remove_it")}
        danger
        busy={remove.isPending}
        onCancel={() => {
          setRemoving(undefined);
        }}
        onConfirm={() => {
          if (removing !== undefined) remove.mutate(removing);
        }}
      >
        <p>{t("admin.sitedesign.redirects_tab.old_links_to_it_will")}</p>
      </ConfirmPanel>
      {list.error !== null ? (
        <Note tone="amber" alert>
          {problemText(list.error)}
        </Note>
      ) : list.data === undefined ? (
        <p role="status">{t("admin.sitedesign.redirects_tab.loading")}</p>
      ) : rows.length === 0 ? (
        <>
          <EmptyPicture icons={["compass", "bookmark", "letter-rack"]} />
          <p className={records.empty}>{t("old_links.none")}</p>
        </>
      ) : (
        <>
          <p className={records.meta}>
            {t("old_links.total", { total, shown: total.toLocaleString() })}
          </p>
          <ul className={styles.rows} aria-labelledby="old-links-working">
            {rows.map((r) => {
              const name = names.get(r.to);
              return (
                <li key={r.from} className={styles.row}>
                  <div className={styles.words}>{r.from}</div>
                  <Arrow />
                  <div className={styles.words}>
                    <strong>{name ?? r.to}</strong>
                    <div className={records.meta}>
                      {name === undefined ? "" : `${r.to} · `}
                      {t("old_links.changed", { when: changedText(r.changedAt) })}
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    aria-label={t("admin.sitedesign.redirects_tab.change_from", { from: r.from })}
                    expanded={open === r.from}
                    onPress={() => {
                      onOpen(open === r.from ? undefined : r.from);
                    }}
                  >
                    {t("old_links.change")}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={t("admin.sitedesign.redirects_tab.remove_from", { from: r.from })}
                    onPress={() => {
                      onOpen(undefined);
                      remove.reset();
                      setRemoving(r.from);
                    }}
                  >
                    {t("old_links.remove")}
                  </Button>
                  {open === r.from ? (
                    <SendForm
                      siteId={siteId}
                      label={t("admin.sitedesign.redirects_tab.change_where_changing_goes", {
                        changing: r.from,
                      })}
                      from={r.from}
                      now={r.to}
                      button={t("admin.sitedesign.redirects_tab.save_change")}
                      onSaved={onSaved}
                      onCancel={() => {
                        onOpen(undefined);
                      }}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
          {list.hasNextPage ? (
            <div className={records.actions}>
              <Button
                variant="secondary"
                isDisabled={list.isFetchingNextPage}
                onPress={() => void list.fetchNextPage()}
              >
                {t("old_links.show_more")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
