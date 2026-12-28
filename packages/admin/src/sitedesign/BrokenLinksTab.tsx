/**
 * Design › Broken links (T-209c): what the weekly check found on the site's
 * published pages, menus, header and footer. Each says which link, where it
 * is, with a way there, and what is wrong. A web address is listed once it
 * failed two checks. "Check again now" asks for one at the next background run.
 *
 * Each is mended where it is listed (S-2860): pointed somewhere else, or
 * taken off, in the design's draft; publishing makes it so for visitors.
 */
import type { SubmitEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import ui from "../components/ui.module.css";
import { Button, Note, TextLink } from "../components/ui";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { t } from "../i18n";
import { whenText } from "../records/model";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import {
  brokenLinksKey,
  brokenLinksPath,
  useBrokenLinks,
  type BrokenLink,
  type BrokenLinks,
} from "./brokenLinks";
import { reasonsAt, standardName } from "./links";
import styles from "./Links.module.css";
import { sitePagesKey } from "./pageLists";
import { useWhereTo, WhereTo } from "./WhereTo";

/** Where a link is, in words, and the screen that changes it. */
function placeOf(siteId: string, link: BrokenLink): { readonly name: string; readonly to: string } {
  const design = `/sites/${siteId}/design`;
  const [kind = "", key = ""] = link.place.split("/");
  switch (kind) {
    case "page":
      return { name: link.name ?? link.address ?? "", to: `${design}/pages/${key}/builder` };
    case "global":
      return { name: t("broken_links.in_block", { name: link.name ?? "" }), to: `${design}/pages` };
    case "exhibit":
      return {
        name: t("broken_links.in_exhibit", { name: link.name ?? "" }),
        to: `${design}/exhibits/${key}/menus`,
      };
    case "menu":
      return {
        name: t(key === "footer" ? "broken_links.in_footer_menu" : "broken_links.in_menu"),
        to: `${design}/menus`,
      };
    case "arranged":
      return { name: standardName(key), to: `${design}/pages/${key}/parts` };
    default:
      return {
        name: t(kind === "header" ? "broken_links.in_header" : "broken_links.in_footer"),
        to: `${design}/headers-footers`,
      };
  }
}

export function BrokenLinksTab({
  siteId,
  publicOrigin,
}: {
  readonly siteId: string;
  /** The site's public address, to see a page there. */
  readonly publicOrigin?: string | null | undefined;
}) {
  const queries = useQueryClient();
  const found = useBrokenLinks(siteId);
  const again = useMutation({
    mutationFn: () =>
      api<BrokenLinks>(`${brokenLinksPath(siteId)}/check`, { method: "POST", body: {} }),
    onSuccess: (data) => {
      queries.setQueryData(brokenLinksKey(siteId), data);
    },
  });
  if (found.data === undefined) {
    return found.error === null ? (
      <p role="status">{t("broken_links.loading")}</p>
    ) : (
      <Note tone="amber" alert>
        {problemText(found.error)}
      </Note>
    );
  }
  const { links, more, readAt, checking } = found.data;
  const home = publicHomeAddress(publicOrigin);
  return (
    <section className={styles.stack} aria-label={t("broken_links.title")}>
      <div className={styles.head}>
        <p>{t("broken_links.lead")}</p>
        <Button
          variant="secondary"
          isDisabled={again.isPending}
          onPress={() => {
            again.mutate();
          }}
        >
          {t("broken_links.again")}
        </Button>
      </div>
      {again.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(again.error)}
        </Note>
      )}
      {again.isSuccess ? (
        <div aria-live="polite">
          <Note tone="green">{t("broken_links.asked")}</Note>
        </div>
      ) : null}
      {links.length === 0 ? null : (
        <ul className={styles.list}>
          {links.map((link) => (
            <BrokenOne
              key={`${link.place} ${link.kind} ${link.target}`}
              siteId={siteId}
              link={link}
              home={home}
            />
          ))}
        </ul>
      )}
      {more ? (
        <p>{t("broken_links.more")}</p>
      ) : readAt === null ? (
        <p>{t("broken_links.not_yet")}</p>
      ) : (
        <Note tone="green">
          {t(links.length === 0 ? "broken_links.none" : "broken_links.others_work")}
        </Note>
      )}
      <p role="status" className={records.meta}>
        {checking
          ? t("broken_links.checking")
          : readAt === null
            ? ""
            : t("broken_links.checked", { when: whenText(readAt) })}
      </p>
    </section>
  );
}

/** One broken link: what it says, where it is, what is wrong, and the ways to mend it. */
function BrokenOne(props: {
  readonly siteId: string;
  readonly link: BrokenLink;
  /** The site's public home, ending in a slash. */
  readonly home: string | undefined;
}) {
  const { siteId, link, home } = props;
  const queries = useQueryClient();
  const place = placeOf(siteId, link);
  const to = useWhereTo(siteId);
  const fix = useMutation({
    mutationFn: (goal: { readonly url: string } | { readonly pageId: string } | null) =>
      api<BrokenLinks>(`${brokenLinksPath(siteId)}/fix`, {
        method: "POST",
        body: { place: link.place, kind: link.kind, target: link.target, to: goal },
      }),
    onSuccess: async (now) => {
      queries.setQueryData(brokenLinksKey(siteId), now);
      // The draft it is mended in, and the page as its editor reads it.
      await Promise.all([
        queries.invalidateQueries({ queryKey: ["site", siteId, "design"] }),
        queries.invalidateQueries({ queryKey: sitePagesKey(siteId) }),
      ]);
    },
  });
  const name = link.label === "" ? t("broken_links.no_words") : link.label;
  const page = link.place.startsWith("page/") ? link.address : undefined;
  return (
    <li>
      <div className={records.panel} role="group" aria-label={name}>
        <div className={styles.head}>
          <div className={styles.words}>
            <h2 className={records.sectionTitle}>{name}</h2>
            <div>
              {t("broken_links.where")} <TextLink href={place.to}>{place.name}</TextLink>
            </div>
            <div className={styles.address}>
              {link.kind === "url" ? link.target : t(`broken_links.to_${link.kind}`)}
            </div>
            <div className={records.meta}>{t(`broken_links.problem.${link.problem}`)}</div>
          </div>
          {home === undefined || page === undefined ? null : (
            <a
              className={`${ui.button} ${ui.secondary}`}
              href={`${home}${page.replace(/^\//, "")}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("broken_links.see_it")}
            </a>
          )}
          {link.drafted === true ? null : (
            <Button
              variant="secondary"
              isDisabled={fix.isPending}
              onPress={() => {
                fix.mutate(null);
              }}
            >
              {t("broken_links.take_off")}
            </Button>
          )}
        </div>
        {link.drafted === true ? (
          <div role="status">
            <Note tone="green">{t("broken_links.drafted")}</Note>
          </div>
        ) : (
          <form
            className={styles.send}
            aria-label={t("broken_links.point")}
            onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
              event.preventDefault();
              fix.mutate(to.page?.id === undefined ? { url: to.text } : { pageId: to.page.id });
            }}
          >
            <WhereTo
              label={t("broken_links.point")}
              help={t("broken_links.point_help")}
              to={to}
              errors={reasonsAt(fix.error, ["to"])}
            />
            <div className={styles.go}>
              <Button variant="primary" type="submit" isDisabled={fix.isPending || to.text === ""}>
                {t("broken_links.fix")}
              </Button>
            </div>
          </form>
        )}
        {reasonsAt(fix.error, ["to"]).length > 0 ? null : <Problems error={fix.error} />}
      </div>
    </li>
  );
}
