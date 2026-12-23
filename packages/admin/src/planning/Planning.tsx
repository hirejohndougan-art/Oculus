/**
 * Plans, reviews and audits (S-633, D-680; `/sites/:siteId/planning`):
 * documentation plans with the backlog they work down, collections reviews
 * and audits, one part shown at a time. Loaded when opened (lazy.tsx).
 * STAFF ONLY: the server decides who reads and who changes.
 */
import { useState } from "react";
import { useParams } from "react-router";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { Audits } from "./Audits";
import { Plans } from "./Plans";
import { Reviews } from "./Reviews";

const PARTS = ["plans", "reviews", "audits"] as const;

export default function Planning() {
  const { siteId = "" } = useParams();
  const [part, setPart] = useState<(typeof PARTS)[number]>("plans");
  return (
    <>
      <div>
        <h1 className={styles.pageTitle}>{t("planning.title")}</h1>
        <p className={styles.lead}>{t("planning.lead")}</p>
      </div>
      <div role="group" aria-label={t("planning.parts")} className={styles.actions}>
        {PARTS.map((p) => (
          <Button
            key={p}
            variant={p === part ? "dark" : "secondary"}
            expanded={p === part}
            onPress={() => {
              setPart(p);
            }}
          >
            {t(`planning.tab.${p}`)}
          </Button>
        ))}
      </div>
      {part === "plans" ? <Plans siteId={siteId} /> : null}
      {part === "reviews" ? <Reviews siteId={siteId} /> : null}
      {part === "audits" ? <Audits siteId={siteId} /> : null}
    </>
  );
}
