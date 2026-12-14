/**
 * EAC-CPF export for a person, family or organization (T-136c1, D-302):
 * download links for EAC-CPF 2.0 and 1.x. The server sends a download; the
 * file holds every field the person may read, staff-only ones included.
 */
import styles from "./Records.module.css";
import { t } from "../i18n";

/** The staff export's address for a version. */
export function eacCpfUrl(recordId: string, version: "1" | "2"): string {
  return `/api/records/${encodeURIComponent(recordId)}/eac-cpf?version=${version}`;
}

export function EacCpfPanel(props: { recordId: string }) {
  return (
    <section className={styles.panel} aria-labelledby="eac-cpf-title">
      <h2 id="eac-cpf-title" className={styles.sectionTitle}>
        {t("admin.records.eac_cpf_panel.authority_record_eac_cpf")}
      </h2>
      <p className={styles.meta}>{t("admin.records.eac_cpf_panel.download_this_record_as_eac")}</p>
      <p>
        <a className={styles.downloadLink} href={eacCpfUrl(props.recordId, "2")} download>
          {t("admin.records.eac_cpf_panel.download_eac_cpf_2_0")}
        </a>
        {" · "}
        <a className={styles.downloadLink} href={eacCpfUrl(props.recordId, "1")} download>
          {t("admin.records.eac_cpf_panel.download_eac_cpf_1_x")}
        </a>
      </p>
    </section>
  );
}
