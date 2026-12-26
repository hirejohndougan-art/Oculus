/**
 * "Earlier versions of this header and its menus" (T-209b; John,
 * 2026-12-25): every one visitors saw, newest first, with who published it
 * and when, on the site's Headers and Footers and on an exhibit's Header.
 * Any of them comes back as a draft, never straight to the site. What it
 * named that the site no longer has is left out, and the screen says so.
 */
import { useRef, useState } from "react";
import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { SaveProblems } from "./SaveProblems";
import styles from "./SiteDesign.module.css";

interface Version {
  readonly version: number;
  readonly publishedByName: string;
  readonly publishedAt: string;
  readonly live: boolean;
}

/** Where the list is on its screen, for the link from Menus. */
export const HEADER_VERSIONS_ID = "header-versions";

/** Every list of them of a site: publishing adds one. */
export const headerVersionsKey = (siteId: string) => ["site", siteId, "header-versions"];

const at = (siteId: string) => `/api/sites/${encodeURIComponent(siteId)}/header-versions`;

const when = (instant: string): string =>
  new Date(instant).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });

export function HeaderVersions(props: {
  readonly siteId: string;
  /** The exhibit whose own they are; left out, the site's. */
  readonly exhibitId?: string;
  /** The draft as this screen has it: nobody else's change is written over. */
  readonly draftTag: string;
  /** Reads the draft again, once a version is in it or someone else changed it. */
  readonly reload: () => Promise<void>;
}) {
  const { siteId, exhibitId, draftTag, reload } = props;
  /** Asked first, always: what was changed on this screen and not saved goes too. */
  const [asking, setAsking] = useState<number>();
  /** The one asked about last: its button has the focus again when it comes back. */
  const [kept, setKept] = useState<number>();
  const heading = useRef<HTMLHeadingElement>(null);
  const [done, setDone] = useState<{ readonly when: string; readonly leftOut: number }>();
  const list = useInfiniteQuery({
    queryKey: [...headerVersionsKey(siteId), exhibitId ?? ""],
    queryFn: ({ pageParam }) => {
      const asked = new URLSearchParams();
      if (exhibitId !== undefined) asked.set("exhibit", exhibitId);
      if (pageParam > 0) asked.set("before", String(pageParam));
      return api<{ versions: readonly Version[]; total: number }>(
        asked.size === 0 ? at(siteId) : `${at(siteId)}?${asked.toString()}`,
      );
    },
    initialPageParam: 0,
    getNextPageParam: (last) => {
      const oldest = last.versions.at(-1)?.version ?? 1;
      return oldest > 1 ? oldest : undefined;
    },
    // A publish on another screen adds one.
    refetchOnMount: "always",
  });
  const bring = useMutation({
    mutationFn: async (one: Version) => {
      const { leftOut } = await api<{ leftOut: number }>(
        `${at(siteId)}/${String(one.version)}/restore`,
        {
          method: "POST",
          body: exhibitId === undefined ? {} : { exhibitId },
          ifMatchDraft: draftTag,
        },
      );
      await reload();
      return { when: when(one.publishedAt), leftOut };
    },
    onSuccess: (now) => {
      setDone(now);
      setAsking(undefined);
      // Its button is gone: on to the heading, with what happened just below it.
      heading.current?.focus();
    },
    onError: (_error, one) => {
      setAsking(undefined);
      setKept(one.version);
    },
  });
  const versions = list.data?.pages.flatMap((page) => page.versions) ?? [];
  return (
    <section className={records.panel} aria-labelledby={HEADER_VERSIONS_ID}>
      <h2 ref={heading} id={HEADER_VERSIONS_ID} className={records.sectionTitle} tabIndex={-1}>
        {t("header.versions.title")}
      </h2>
      <p className={records.meta}>{t("header.versions.help")}</p>
      <div aria-live="polite">
        {done === undefined ? null : (
          <Note tone="green">
            {t("header.versions.done", { when: done.when })}
            {done.leftOut === 0
              ? null
              : ` ${t("header.versions.left_out", { count: done.leftOut })}`}
          </Note>
        )}
      </div>
      <SaveProblems error={bring.error} onReload={reload} />
      {list.error !== null ? (
        <Note tone="amber" alert>
          {problemText(list.error)}
        </Note>
      ) : list.data === undefined ? (
        <p role="status">{t("common.loading")}</p>
      ) : versions.length === 0 ? (
        <p>{t("header.versions.none")}</p>
      ) : (
        <>
          <ul className={styles.menuList}>
            {versions.map((one) => {
              const said = t("header.versions.by", {
                when: when(one.publishedAt),
                name: one.publishedByName,
              });
              return (
                <li key={one.version} className={settings.row}>
                  <span id={`header-version-${String(one.version)}`}>{said}</span>
                  {one.live ? (
                    <strong>{t("header.versions.live")}</strong>
                  ) : asking === one.version ? (
                    <span className={settings.row} role="group" aria-label={said}>
                      <span>{t("header.versions.sure")}</span>
                      <Button
                        variant="primary"
                        autoFocus
                        isDisabled={bring.isPending}
                        onPress={() => {
                          bring.mutate(one);
                        }}
                      >
                        {t("header.versions.replace")}
                      </Button>
                      <Button
                        variant="secondary"
                        isDisabled={bring.isPending}
                        onPress={() => {
                          setAsking(undefined);
                          setKept(one.version);
                        }}
                      >
                        {t("header.versions.keep")}
                      </Button>
                    </span>
                  ) : (
                    <Button
                      variant="secondary"
                      autoFocus={kept === one.version}
                      isDisabled={bring.isPending}
                      aria-describedby={`header-version-${String(one.version)}`}
                      onPress={() => {
                        setDone(undefined);
                        bring.reset();
                        setAsking(one.version);
                      }}
                    >
                      {t("header.versions.bring_back")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {list.hasNextPage ? (
            <Button
              variant="secondary"
              isDisabled={list.isFetchingNextPage}
              onPress={() => void list.fetchNextPage()}
            >
              {t("page_list.show_more")}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

/** From Menus to where its earlier versions are: they are kept with the header they were shown in. */
export function EarlierVersionsLink(props: { readonly href: string }) {
  return (
    <p>
      <TextLink href={props.href}>{t("header.versions.open")}</TextLink>
    </p>
  );
}
