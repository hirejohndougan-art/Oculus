/**
 * Design › Redirects (T-088a, D-167): the site's redirects from old links.
 * When a visitor follows an old link to the site's public address (such as
 * one from its old Omeka S archive) that nothing else answers, the public
 * site sends them on to the new address on the same site.
 *
 * Listed 200 at a time by old path (`GET /api/sites/:id/redirects`, "Show
 * more"); added (`POST`), changed (`PUT`, the old path kept) and removed
 * (`DELETE ?from=`, asked first). Redirects work as soon as they are
 * saved: they are not part of the design draft. The server checks every
 * redirect (core's `validateSiteRedirect`: never to another web address)
 * and its reasons are shown; every value is shown as text.
 */
import { useState, type SubmitEvent } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import styles from "./SiteDesign.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import { t } from "../i18n";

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

export function siteRedirectsKey(siteId: string) {
  return ["site", siteId, "redirects"] as const;
}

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

export function RedirectsTab(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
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
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  /** The old path being changed; undefined while adding a new one. */
  const [changing, setChanging] = useState<string>();
  const [removing, setRemoving] = useState<string>();
  const [done, setDone] = useState<string>();

  const refresh = () => queries.invalidateQueries({ queryKey: siteRedirectsKey(siteId) });
  const save = useMutation({
    mutationFn: () =>
      api<{ redirect: SiteRedirect }>(redirectsPath(siteId), {
        method: changing === undefined ? "POST" : "PUT",
        body: { from: changing ?? from, to },
      }),
    onSuccess: async ({ redirect }) => {
      setDone(
        changing === undefined
          ? t("admin.sitedesign.redirects_tab.saved_from_now_goes_to_to", {
              from: redirect.from,
              to: redirect.to,
            })
          : t("admin.sitedesign.redirects_tab.changed_from_now_goes_to_to", {
              from: redirect.from,
              to: redirect.to,
            }),
      );
      setFrom("");
      setTo("");
      setChanging(undefined);
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (old: string) =>
      api<{ removed: true }>(`${redirectsPath(siteId)}?from=${encodeURIComponent(old)}`, {
        method: "DELETE",
      }),
    onSuccess: async (_reply, old) => {
      setDone(t("admin.sitedesign.redirects_tab.removed_the_redirect_from_old", { old }));
      setRemoving(undefined);
      await refresh();
    },
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setDone(undefined);
    remove.reset();
    save.mutate();
  }

  const rows = list.data?.pages.flatMap((p) => p.redirects) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  return (
    <section className={records.panel} aria-labelledby="redirects-title">
      <h2 id="redirects-title" className={records.sectionTitle}>
        {t("admin.sitedesign.redirects_tab.redirects_from_old_links")}
      </h2>
      <p className={records.meta}>
        {t("admin.sitedesign.redirects_tab.when_someone_follows_an_old")}
      </p>

      <form className={styles.redirectForm} onSubmit={submit} aria-labelledby="redirect-form-title">
        <h3 id="redirect-form-title" className={records.sectionTitle}>
          {changing === undefined
            ? t("admin.sitedesign.redirects_tab.add_a_redirect")
            : t("admin.sitedesign.redirects_tab.change_where_changing_goes", { changing })}
        </h3>
        {changing === undefined ? (
          <TextInput
            label={t("admin.sitedesign.redirects_tab.old_link")}
            value={from}
            onChange={setFrom}
            isRequired
            help={t("admin.sitedesign.redirects_tab.a_path_on_this_site")}
          />
        ) : null}
        <TextInput
          label={t("admin.sitedesign.redirects_tab.new_address")}
          value={to}
          onChange={setTo}
          isRequired
          help={t("admin.sitedesign.redirects_tab.a_path_on_this_site_2")}
        />
        <Problems error={save.error} />
        <div className={records.actions}>
          <Button variant="primary" type="submit" isDisabled={save.isPending}>
            {changing === undefined
              ? t("admin.sitedesign.redirects_tab.add_redirect")
              : t("admin.sitedesign.redirects_tab.save_change")}
          </Button>
          {changing === undefined ? null : (
            <Button
              variant="secondary"
              onPress={() => {
                setChanging(undefined);
                setTo("");
                save.reset();
              }}
            >
              {t("admin.sitedesign.redirects_tab.cancel")}
            </Button>
          )}
        </div>
      </form>

      <div aria-live="polite">{done === undefined ? null : <Note tone="green">{done}</Note>}</div>
      <Problems error={remove.error} />

      <ConfirmPanel
        isOpen={removing !== undefined}
        title={t("admin.sitedesign.redirects_tab.remove_the_redirect_from_removing", {
          removing: removing ?? "",
        })}
        confirmLabel={t("admin.sitedesign.redirects_tab.remove_redirect")}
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
          <p className={records.empty}>{t("admin.sitedesign.redirects_tab.no_redirects_yet")}</p>
        </>
      ) : (
        <>
          <div className={records.tableWrap}>
            <table className={records.table}>
              <caption>
                {t("admin.sitedesign.redirects_tab.total2_redirects_by_old_link", {
                  total,
                  total2: total.toLocaleString(),
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.sitedesign.redirects_tab.old_link")}</th>
                  <th scope="col">{t("admin.sitedesign.redirects_tab.goes_to")}</th>
                  <th scope="col">{t("admin.sitedesign.redirects_tab.changed")}</th>
                  <th scope="col">
                    <span className="visually-hidden">
                      {t("admin.sitedesign.redirects_tab.actions")}
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.from}>
                    <th scope="row">{r.from}</th>
                    <td>{r.to}</td>
                    <td>{changedText(r.changedAt)}</td>
                    <td>
                      <div className={records.actions}>
                        <Button
                          variant="link"
                          onPress={() => {
                            setChanging(r.from);
                            setTo(r.to);
                            setDone(undefined);
                            save.reset();
                          }}
                        >
                          {t("admin.sitedesign.redirects_tab.change_from", { from: r.from })}
                        </Button>
                        <Button
                          variant="link"
                          onPress={() => {
                            setRemoving(r.from);
                            setDone(undefined);
                            remove.reset();
                          }}
                        >
                          {t("admin.sitedesign.redirects_tab.remove_from", { from: r.from })}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.hasNextPage ? (
            <div className={records.actions}>
              <Button
                variant="secondary"
                isDisabled={list.isFetchingNextPage}
                onPress={() => void list.fetchNextPage()}
              >
                {t("admin.sitedesign.redirects_tab.show_more_redirects")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
