/**
 * On a person in Users (T-201): whether a site the viewer manages names them
 * in public, and marking them as an archivist, volunteer and so on. It takes
 * only their name; nothing else of the account is copied. Loaded when shown.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button, TextLink } from "../components/ui";
import { t } from "../i18n";
import styles from "../people/People.module.css";
import { Choice } from "../records/controls";
import { bodyOf, formOf, sitePeopleKey, sitePeoplePath, type SitePeopleView } from "./model";

export default function MarkPerson(props: {
  readonly userId: string;
  readonly name: string;
  /** The sites the viewer manages: ID and name. */
  readonly sites: readonly (readonly [string, string])[];
}) {
  const { name, sites, userId } = props;
  const queries = useQueryClient();
  const [siteId, setSiteId] = useState(sites[0]?.[0] ?? "");
  const [group, setGroup] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const people = useQuery({
    queryKey: sitePeopleKey(siteId),
    queryFn: () => api<SitePeopleView>(sitePeoplePath(siteId)),
    enabled: siteId !== "",
  });
  const view = people.data;
  const own = view?.people.find((p) => p.userId === userId);
  const groupName = view?.types.find((g) => g.key === own?.type)?.name ?? "";

  async function mark() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(sitePeoplePath(siteId), {
        method: "POST",
        body: { type: group, userId, profile: bodyOf({ ...formOf(), name }) },
      });
      await queries.invalidateQueries({ queryKey: sitePeopleKey(siteId) });
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="site-people-title">
      <h2 id="site-people-title" className={styles.panelTitle}>
        {t("site_people.on_person.title")}
      </h2>
      <p className={styles.muted}>{t("site_people.on_person.help")}</p>
      {sites.length > 1 ? (
        <Choice
          label={t("site_people.on_person.site")}
          value={siteId}
          options={sites.map(([id, label]) => ({ id, label }))}
          onChange={setSiteId}
        />
      ) : null}
      <div aria-live="polite">
        {own === undefined ? null : (
          <p>
            {own.listed
              ? t("site_people.on_person.marked", { group: groupName })
              : t("site_people.on_person.marked_hidden", { group: groupName })}{" "}
            <TextLink href={`/sites/${siteId}/people`}>{t("site_people.on_person.open")}</TextLink>
          </p>
        )}
      </div>
      {view === undefined || own !== undefined ? null : (
        <>
          <Choice
            label={t("site_people.on_person.as")}
            value={group}
            options={[
              { id: "", label: t("site_people.on_person.choose") },
              ...view.types.map((g) => ({ id: g.key, label: g.name })),
            ]}
            onChange={setGroup}
          />
          <Button variant="secondary" isDisabled={busy || group === ""} onPress={() => void mark()}>
            {t("site_people.on_person.mark")}
          </Button>
        </>
      )}
      <Problem>{people.error === null ? problem : problemOf(people.error)}</Problem>
    </section>
  );
}
