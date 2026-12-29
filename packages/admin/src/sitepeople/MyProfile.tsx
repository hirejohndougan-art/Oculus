/**
 * "My public profile" (T-201; `/my-profile`): what a site shows of the
 * signed-in person, on every site that lists them, for them to keep: the
 * words, which fields show, and hiding it all. Loaded when opened.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { ProfileFields, Tick } from "./ProfileFields";
import { OWN_PROFILES_KEY, bodyOf, formOf, type OwnProfile } from "./model";

function One(props: { readonly own: OwnProfile }) {
  const { own } = props;
  const queries = useQueryClient();
  const [form, setForm] = useState(() => formOf(own.profile));
  const [listed, setListed] = useState(own.listed);
  // The version the words above came from, not one read since (S-1759).
  const [version, setVersion] = useState(own.version);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function save() {
    setBusy(true);
    setSaved(false);
    setProblem(undefined);
    try {
      const reply = await api<{ readonly version: number }>(
        `/api/me/profiles/${encodeURIComponent(own.siteId)}`,
        {
          method: "PUT",
          body: { listed, profile: bodyOf(form) },
          ifMatch: version,
        },
      );
      setVersion(reply.version);
      await queries.invalidateQueries({ queryKey: OWN_PROFILES_KEY });
      setSaved(true);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-label={own.siteName}>
      <h2 className={styles.sectionTitle}>{own.siteName}</h2>
      <p className={styles.meta}>{t("my_profile.group", { group: own.typeName })}</p>
      <ProfileFields siteId={own.siteId} form={form} onChange={setForm} mayChoosePhoto={false} />
      {own.listed ? (
        <Tick label={t("site_people.listed")} on={listed} onChange={setListed} />
      ) : (
        <p className={styles.meta}>{t("my_profile.hidden")}</p>
      )}
      <div aria-live="polite">
        {saved ? <Note tone="green">{t("my_profile.saved")}</Note> : null}
      </div>
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button variant="primary" isDisabled={busy} onPress={() => void save()}>
          {t("site_people.save")}
        </Button>
      </div>
    </section>
  );
}

export default function MyProfile() {
  const own = useQuery({
    queryKey: OWN_PROFILES_KEY,
    queryFn: async () => (await api<{ profiles: OwnProfile[] }>("/api/me/profiles")).profiles,
  });
  return (
    <>
      <h1 className={styles.pageTitle}>{t("my_profile.title")}</h1>
      <p className={styles.lead}>{t("my_profile.lead")}</p>
      {own.data === undefined ? (
        own.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Problem>{problemOf(own.error)}</Problem>
        )
      ) : own.data.length === 0 ? (
        <p>{t("my_profile.none")}</p>
      ) : (
        own.data.map((p) => <One key={p.id} own={p} />)
      )}
    </>
  );
}
