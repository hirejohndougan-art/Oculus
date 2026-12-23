/**
 * `/language`: a person's own language in the admin (T-139a4, D-406): one
 * Oculus has a catalog for, or "Follow my browser". Kept with the account
 * (`PUT /api/me/language`); the page reloads so every screen's words follow.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { offeredLanguages, t } from "../i18n";
import styles from "../records/Records.module.css";
import { Choice } from "../records/controls";
import { errorText } from "../storage/Storage";
import { ME_KEY, useMe } from "./useMe";

/** The choice's marker for "follow my browser" (stored as null). */
const BROWSER = "browser";

export function LanguageScreen(props: { readonly reload?: () => void }) {
  const me = useMe();
  const queries = useQueryClient();
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  if (me.data === undefined) return <p role="status">{t("common.loading")}</p>;
  const value = picked ?? me.data.language ?? BROWSER;

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api("/api/me/language", {
        method: "PUT",
        body: { language: value === BROWSER ? null : value },
      });
      await queries.invalidateQueries({ queryKey: ME_KEY });
      setSaved(true);
      if (props.reload === undefined) window.location.reload();
      else props.reload();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className={styles.pageTitle}>{t("language.title")}</h1>
      <p className={styles.lead}>{t("language.lead")}</p>
      <Choice
        label={t("language.choose")}
        value={value}
        options={[
          { id: BROWSER, label: t("language.follow_browser") },
          ...offeredLanguages(me.data.draftLanguages).map((id) => ({
            id,
            label: t(`language.name.${id}`),
          })),
        ]}
        onChange={(v) => {
          setSaved(false);
          setPicked(v);
        }}
      />
      <div className={styles.actions}>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy}>
          {t("language.save")}
        </Button>
      </div>
      {saved ? <p role="status">{t("language.saved")}</p> : null}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </>
  );
}
