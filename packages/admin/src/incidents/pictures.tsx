/** Chooses pictures of a record from its scans (S-628), for a condition report or a description. */
import { useQuery } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";

export function Pictures(props: {
  readonly recordId: string;
  readonly siteId: string;
  readonly chosen: readonly string[];
  /** The most that may be chosen: the rest can't be ticked then (S-1989). */
  readonly most: number;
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
  const full = props.chosen.length >= props.most;
  if (scans.data === undefined && scans.error !== null) {
    // Not "no pictures": they couldn't be read.
    return (
      <Note tone="amber" alert>
        {problemText(scans.error)}
      </Note>
    );
  }
  return (
    <div role="group" aria-label={t("incidents.pictures")}>
      <p className={styles.meta}>
        {scans.data === undefined
          ? t("common.loading")
          : pictures.length === 0
            ? t("incidents.pictures_none")
            : t("incidents.pictures")}
        {pictures.length > props.most
          ? ` (${t("incidents.pictures_most", { most: props.most })})`
          : ""}
      </p>
      {pictures.map((p) => {
        const on = props.chosen.includes(p.id);
        return (
          <CheckboxField
            key={p.id}
            isSelected={on}
            isDisabled={full && !on}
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
