/** `/directory/:userId` (S-3170): one person, as the people they work with see them. */
import { Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import { STAFF_CONTACTS } from "@oculus/core/staff-profile-parts";
import { ApiError, api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { BackLink, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Avatar } from "./Avatar";
import {
  daysText,
  directoryPath,
  personKey,
  rolesText,
  type Colleague,
  type SiteName,
} from "./model";
import { PeopleTabs } from "./PeopleTabs";
import { lazyPart } from "../lazyScreen";
import { usePeople } from "../people/shared";
import styles from "./colleagues.module.css";

/** What they may do and their account (S-3330): only for someone who manages people. */
const Manage = lazyPart(() => import("../people/Person").then((m) => ({ default: m.Person })));

export default function Person() {
  const manages = usePeople().data !== undefined;
  const { me } = useOutletContext<FrameContext>();
  const { userId = "" } = useParams();
  const found = useQuery({
    queryKey: personKey(userId),
    queryFn: () => api<{ person: Colleague; sites: readonly SiteName[] }>(directoryPath(userId)),
  });
  const back = <BackLink href="/directory">{t("colleagues.back")}</BackLink>;
  if (found.data === undefined) {
    const missing = found.error instanceof ApiError && found.error.status === 404;
    return (
      <>
        <PeopleTabs />
        {back}
        <h1 className={records.pageTitle}>{t("colleagues.person")}</h1>
        {found.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Problem>{missing ? t("colleagues.nobody_there") : problemOf(found.error)}</Problem>
        )}
      </>
    );
  }
  const { person, sites } = found.data;
  const { profile } = person;
  const facts: (readonly [string, string])[] = [
    ...STAFF_CONTACTS.map((c) => [t(`colleagues.field.${c}`), profile[c]] as const),
    [t("colleagues.reach"), profile.reach === null ? "" : t(`colleagues.reach.${profile.reach}`)],
    [t("colleagues.days"), daysText(profile.days)],
    [t("colleagues.field.subjects"), profile.subjects.join(", ")],
  ];
  const mine = person.userId === me.userId;
  const written = facts.filter(([, value]) => value !== "");
  return (
    <>
      <PeopleTabs />
      {back}
      <section className={records.panel} aria-labelledby="colleague">
        <div className={styles.head}>
          <div className={styles.who}>
            <Avatar person={person} size="large" />
            <div>
              <h1 id="colleague" className={records.pageTitle}>
                {person.displayName}
              </h1>
              {profile.title === "" ? null : <p className={styles.job}>{profile.title}</p>}
              <p className={styles.quiet}>{rolesText(person, sites)}</p>
            </div>
          </div>
          <div className={styles.links}>
            {mine ? null : (
              <TextLink href={`/messages?to=${person.userId}`}>{t("messages.send_one")}</TextLink>
            )}
            {mine || me.systemAdmin ? (
              <TextLink href={mine ? "/profile" : `/profile/${person.userId}`}>
                {mine ? t("colleagues.edit_mine") : t("colleagues.edit")}
              </TextLink>
            ) : null}
          </div>
        </div>
        {profile.about === "" ? null : <p className={styles.about}>{profile.about}</p>}
        {written.length === 0 ? (
          <p className={styles.quiet}>{t("colleagues.nothing_yet")}</p>
        ) : (
          <dl className={styles.facts}>
            {written.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      {manages ? (
        <Suspense fallback={null}>
          <Manage key={person.userId} beneath />
        </Suspense>
      ) : null}
    </>
  );
}
