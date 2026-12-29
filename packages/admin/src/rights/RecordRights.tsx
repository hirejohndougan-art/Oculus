/**
 * The rights records naming a record, on its own page (S-629), and a new one
 * about it. Left out when the server doesn't give them.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { RightsForm } from "./RightsForm";
import { RightsLines } from "./RightsLines";
import { RIGHTS_KEY, type RightsList } from "./rights-words";

export default function RecordRights(props: {
  readonly recordId: string;
  readonly title: string;
  readonly siteId: string;
  /** Whether this person edits the record: the server decides again. */
  readonly canEdit: boolean;
}) {
  const { recordId } = props;
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: [...RIGHTS_KEY, "record", recordId],
    queryFn: () => api<RightsList>(`/api/rights-records?recordId=${encodeURIComponent(recordId)}`),
    retry: false,
  });
  if (list.data === undefined) return null;
  const id = `rights-${recordId}`;
  return (
    <RecordPanel
      titleId={id}
      title={t("rights.title")}
      status={t("records.panel.count", { count: list.data.rights.length })}
    >
      {list.data.rights.length === 0 ? (
        <p className={styles.meta}>{t("rights.none_here")}</p>
      ) : (
        <RightsLines label={t("rights.title")} rights={list.data.rights} />
      )}
      {!props.canEdit || !list.data.mayAdd ? null : adding ? (
        <RightsForm
          siteId={props.siteId}
          object={{ id: recordId, title: props.title }}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setAdding(true);
            }}
          >
            {t("rights.add")}
          </Button>
        </div>
      )}
    </RecordPanel>
  );
}
