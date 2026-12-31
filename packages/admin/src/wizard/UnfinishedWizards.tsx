/**
 * The Wizards page (T-179, D-385; S-931b): everything the person started on
 * this site and hasn't finished, newest first, each to pick up where it was
 * left or to delete. A wizard is started from the screen for its area
 * (S-931c), so nothing is started here. Only their names are listed; the
 * answers are read when one is opened. Nobody else sees them.
 */
import { useQuery } from "@tanstack/react-query";
import { problemText } from "../api";
import { BackLink, Note } from "../components/ui";
import styles from "../records/Records.module.css";
import { DraftList, draftsKey } from "./DraftList";
import { listWizardDrafts } from "./drafts";
import { t } from "../i18n";

export function UnfinishedWizards(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const drafts = useQuery({
    queryKey: draftsKey(siteId),
    queryFn: () => listWizardDrafts(siteId),
  });
  return (
    <div className={styles.stack}>
      <BackLink href={`/sites/${siteId}`}>
        {t("common.back_to", { place: t("admin.wizard.unfinished_wizards.item_records") })}
      </BackLink>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("admin.wizard.unfinished_wizards.wizards")}</h1>
          <p className={styles.lead}>
            {t("wizard.here.drafts_lead", { siteName: props.siteName })}
          </p>
        </div>
      </div>
      <section className={styles.panel} aria-labelledby="wizards-unfinished">
        <h2 id="wizards-unfinished" className={styles.sectionTitle}>
          {t("admin.wizard.unfinished_wizards.unfinished_wizards")}
        </h2>
        {drafts.isPending ? (
          <p role="status">{t("admin.wizard.unfinished_wizards.loading")}</p>
        ) : drafts.isError ? (
          <Note tone="amber">{problemText(drafts.error)}</Note>
        ) : drafts.data.drafts.length === 0 ? (
          <p className={styles.meta}>
            {t("admin.wizard.unfinished_wizards.none_wizards_you_stop_before")}
          </p>
        ) : (
          <DraftList
            label={t("admin.wizard.unfinished_wizards.unfinished_wizards")}
            drafts={drafts.data.drafts.map((d) => ({ ...d, siteId }))}
          />
        )}
      </section>
    </div>
  );
}
