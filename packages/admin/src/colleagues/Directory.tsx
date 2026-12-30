/** `/directory` (S-3170, John's mockup): everyone who signs in, found by name, site, role and day. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext } from "react-router";
import { STAFF_DAYS } from "@oculus/core/staff-profile-parts";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button, Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { Avatar } from "./Avatar";
import {
  DIRECTORY_KEY,
  NO_FILTERS,
  SYSTEM,
  dayName,
  rolesText,
  shownPeople,
  today,
  type Directory as Everyone,
  type Filters,
} from "./model";
import { PeopleTabs, PeopleViews } from "./PeopleTabs";
import styles from "./colleagues.module.css";

export default function Directory() {
  const { me } = useOutletContext<FrameContext>();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const all = useQuery({
    queryKey: DIRECTORY_KEY,
    queryFn: () => api<Everyone>("/api/staff-directory"),
  });
  if (all.data === undefined) {
    return (
      <>
        <PeopleTabs />
        <h1 className={records.pageTitle}>{t("colleagues.title")}</h1>
        {all.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Problem>{problemOf(all.error)}</Problem>
        )}
      </>
    );
  }
  const { people, sites, truncated } = all.data;
  const shown = shownPeople(people, filters, sites);
  const roles = new Map(people.flatMap((p) => p.roles.map((g) => [g.role, g.label] as const)));
  const pick = (key: keyof Filters) => (value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
  };
  const narrowed =
    filters.find !== "" || filters.site !== "" || filters.role !== "" || filters.day !== "";
  const now = today();
  return (
    <>
      <PeopleTabs />
      <h1 className={records.pageTitle}>{t("colleagues.title")}</h1>
      <PeopleViews view="directory" />
      <div className={styles.filters} role="search" aria-label={t("colleagues.title")}>
        <TextInput label={t("colleagues.find")} value={filters.find} onChange={pick("find")} />
        <Choice
          label={t("colleagues.site")}
          value={filters.site}
          options={[
            { id: "", label: t("colleagues.any_site") },
            ...sites.map((s) => ({ id: s.siteId, label: s.name })),
          ]}
          onChange={pick("site")}
        />
        <Choice
          label={t("colleagues.role")}
          value={filters.role}
          options={[
            { id: "", label: t("colleagues.any_role") },
            { id: SYSTEM, label: t("colleagues.system_manager") },
            ...[...roles].map(([id, label]) => ({ id, label })),
          ]}
          onChange={pick("role")}
        />
        <Choice
          label={t("colleagues.day")}
          value={filters.day}
          options={[
            { id: "", label: t("colleagues.any_day") },
            ...STAFF_DAYS.map((d) => ({
              id: d,
              label: d === now ? t("colleagues.today", { day: dayName(d) }) : dayName(d),
            })),
          ]}
          onChange={pick("day")}
        />
        <Choice
          label={t("colleagues.order")}
          value={filters.order}
          options={[
            { id: "last", label: t("colleagues.order.last") },
            { id: "first", label: t("colleagues.order.first") },
            { id: "role", label: t("colleagues.order.role") },
          ]}
          onChange={pick("order")}
        />
      </div>
      <div className={styles.count}>
        <p role="status" className={styles.quiet}>
          {narrowed
            ? t("colleagues.count_of", { count: shown.length, all: people.length })
            : t("colleagues.count", { count: people.length })}
        </p>
        {narrowed ? (
          <Button
            variant="link"
            onPress={() => {
              setFilters((f) => ({ ...NO_FILTERS, order: f.order }));
            }}
          >
            {t("colleagues.clear")}
          </Button>
        ) : null}
      </div>
      {truncated ? (
        <Note tone="blue">{t("admin.people.people_list.only_the_first_2_000")}</Note>
      ) : null}
      {shown.length === 0 ? <p>{t("colleagues.nobody")}</p> : null}
      {shown.length === 0 ? null : (
        <ul className={styles.cards}>
          {shown.map((p) => (
            <li key={p.userId} className={styles.card}>
              <div className={styles.who}>
                <Avatar person={p} size="medium" />
                <div>
                  <h2 className={styles.name}>
                    <TextLink href={`/directory/${p.userId}`}>{p.displayName}</TextLink>
                  </h2>
                  {p.profile.title === "" ? null : <p className={styles.job}>{p.profile.title}</p>}
                  <p className={styles.quiet}>{rolesText(p, sites)}</p>
                </div>
              </div>
              {p.profile.subjects.length === 0 ? null : (
                <p className={`${styles.quiet} ${styles.subjects}`}>
                  {t("colleagues.ask_about", { subjects: p.profile.subjects.join(", ") })}
                </p>
              )}
              {p.userId === me.userId ? null : (
                <TextLink href={`/messages?to=${p.userId}`}>
                  {t("messages.to", { name: p.displayName })}
                </TextLink>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
