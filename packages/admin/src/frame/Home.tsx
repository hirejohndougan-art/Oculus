/**
 * After sign-in (D-019): with exactly one site the person goes straight to
 * it; with several, to the one they last worked in (S-928), or they choose
 * when there is none yet; with none, they are told whom to ask.
 */
import { useEffect, useRef, useState } from "react";
import { Navigate, useOutletContext } from "react-router";
import { Button as AriaButton } from "react-aria-components";
import { Note } from "../components/ui";
import { connectReturn } from "../assistant/connectReturn";
import type { FrameContext } from "./Frame";
import styles from "./Frame.module.css";
import { t } from "../i18n";

export function Home() {
  const { me, chooseSite, switching, lastSite } = useOutletContext<FrameContext>();
  const only = me.sites.length === 1 ? me.sites[0] : lastSite;
  const elsewhere = only !== undefined && only.organizationId !== me.organizationId;

  // Back to "Connect Claude" (T-128) or an edit bar's link (S-907a) after signing in for it.
  const [back] = useState(connectReturn);
  const tried = useRef(false);
  useEffect(() => {
    // The only (or last) site is in another organization (a system manager signed in
    // to an organization with no sites): switch there, once; if that fails
    // the frame says why and the choice below stays.
    if (back === undefined && only !== undefined && elsewhere && !switching && !tried.current) {
      tried.current = true;
      chooseSite(only);
    }
  }, [back, only, elsewhere, switching, chooseSite]);

  if (back !== undefined) return <Navigate to={back} replace />;
  if (only !== undefined && !elsewhere)
    return <Navigate to={`/sites/${only.siteId}/home`} replace />;

  return (
    <>
      <div>
        <h1 className={styles.pageTitle}>{t("admin.frame.home.choose_a_site")}</h1>
        <p className={styles.lead}>{t("admin.frame.home.each_site_keeps_its_own")}</p>
      </div>
      {me.sites.length === 0 ? (
        <Note tone="blue">{t("admin.frame.home.you_don_t_have_a")}</Note>
      ) : (
        <ul className={styles.cards} aria-label={t("admin.frame.home.your_sites")}>
          {me.sites.map((site) => (
            <li key={site.siteId}>
              <AriaButton
                className={styles.card}
                isDisabled={switching}
                onPress={() => {
                  chooseSite(site);
                }}
              >
                <span className={styles.cardTitle}>{site.siteName}</span>
                <span className={styles.cardLine}>{site.organizationName}</span>
              </AriaButton>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
