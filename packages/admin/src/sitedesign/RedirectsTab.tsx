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
          ? `Saved: ${redirect.from} now goes to ${redirect.to}.`
          : `Changed: ${redirect.from} now goes to ${redirect.to}.`,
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
      setDone(`Removed the redirect from ${old}.`);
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
        Redirects from old links
      </h2>
      <p className={records.meta}>
        When someone follows an old link to this site, such as one from your old Omeka S archive,
        and there is no page there any more, send them to the new address instead. A redirect works
        as soon as you save it: it isn&apos;t part of the design draft.
      </p>

      <form className={styles.redirectForm} onSubmit={submit} aria-labelledby="redirect-form-title">
        <h3 id="redirect-form-title" className={records.sectionTitle}>
          {changing === undefined ? "Add a redirect" : `Change where ${changing} goes`}
        </h3>
        {changing === undefined ? (
          <TextInput
            label="Old link"
            value={from}
            onChange={setFrom}
            isRequired
            help="A path on this site's address, such as /s/archive/item/123. You can paste the whole old address."
          />
        ) : null}
        <TextInput
          label="New address"
          value={to}
          onChange={setTo}
          isRequired
          help="A path on this site, such as /pages/about or /search?q=mill. Never another website."
        />
        <Problems error={save.error} />
        <div className={records.actions}>
          <Button variant="primary" type="submit" isDisabled={save.isPending}>
            {changing === undefined ? "Add redirect" : "Save change"}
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
              Cancel
            </Button>
          )}
        </div>
      </form>

      <div aria-live="polite">{done === undefined ? null : <Note tone="green">{done}</Note>}</div>
      <Problems error={remove.error} />

      <ConfirmPanel
        isOpen={removing !== undefined}
        title={`Remove the redirect from ${removing ?? ""}?`}
        confirmLabel="Remove redirect"
        danger
        busy={remove.isPending}
        onCancel={() => {
          setRemoving(undefined);
        }}
        onConfirm={() => {
          if (removing !== undefined) remove.mutate(removing);
        }}
      >
        <p>Old links to it will show &quot;Page not found&quot; again.</p>
      </ConfirmPanel>

      {list.error !== null ? (
        <Note tone="amber" alert>
          {problemText(list.error)}
        </Note>
      ) : list.data === undefined ? (
        <p role="status">Loading…</p>
      ) : rows.length === 0 ? (
        <>
          <EmptyPicture icons={["compass", "bookmark", "letter-rack"]} />
          <p className={records.empty}>No redirects yet.</p>
        </>
      ) : (
        <>
          <div className={records.tableWrap}>
            <table className={records.table}>
              <caption>
                {total === 1 ? "1 redirect" : `${total.toLocaleString()} redirects`}, by old link
              </caption>
              <thead>
                <tr>
                  <th scope="col">Old link</th>
                  <th scope="col">Goes to</th>
                  <th scope="col">Changed</th>
                  <th scope="col">
                    <span className="visually-hidden">Actions</span>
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
                          {`Change ${r.from}`}
                        </Button>
                        <Button
                          variant="link"
                          onPress={() => {
                            setRemoving(r.from);
                            setDone(undefined);
                            remove.reset();
                          }}
                        >
                          {`Remove ${r.from}`}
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
                Show more redirects
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
