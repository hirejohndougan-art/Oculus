/** Chooses pictures of a record from its scans (S-628), for a condition report or a description. */
import { useQuery } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api } from "../api";
import { t } from "../i18n";
import styles from "../records/Records.module.css";

export function Pictures(props: {
  readonly recordId: string;
  readonly siteId: string;
  readonly chosen: readonly string[];
  readonly onChange: (chosen: readonly string[]) => void;
}) {
  const scans = useQuery({
    queryKey: ["record", props.recordId, "scans"],
    queryFn: () =>
      api<{ scans: readonly { id: string; title: string; mediaType?: string }[] }>(
        `/api/records/${encodeURIComponent(props.recordId)}/scans`,
        { site: props.siteId },
      ),
    retry: false,
  });
  const pictures = (scans.data?.scans ?? []).filter(
    (s) => s.mediaType === undefined || s.mediaType.startsWith("image/"),
  );
  return (
    <div role="group" aria-label={t("incidents.pictures")}>
      <p className={styles.meta}>
        {pictures.length === 0 ? t("incidents.pictures_none") : t("incidents.pictures")}
      </p>
      {pictures.map((p) => {
        const on = props.chosen.includes(p.id);
        return (
          <CheckboxField
            key={p.id}
            isSelected={on}
            onChange={(v) => {
              props.onChange(v ? [...props.chosen, p.id] : props.chosen.filter((x) => x !== p.id));
            }}
          >
            <CheckboxButton>
              <span aria-hidden="true">{on ? "☑ " : "☐ "}</span>
              {p.title}
            </CheckboxButton>
          </CheckboxField>
        );
      })}
    </div>
  );
}
