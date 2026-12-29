/**
 * The recurring care of one record or one storage place, on its own page
 * (S-555, D-670). Left out when the server doesn't give it; a place's new
 * task is looked after by one of the person's sites, chosen when there are
 * several.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button } from "../components/ui";
import { useMe } from "../frame/useMe";
import { siteToStart } from "../frame/workingSite";
import { t } from "../i18n";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { Choice } from "../records/controls";
import { AddCareTask, CareTasks, MoreNote } from "./CareTasks";
import { CARE_KEY, carePath, type CareList } from "./care-words";

export default function CarePanel(props: {
  readonly recordId?: string;
  readonly locationId?: string;
  /** The record's site; for a place, the person's own sites are offered. */
  readonly siteId?: string | undefined;
}) {
  const { recordId, locationId } = props;
  const me = useMe();
  const mine = (me.data?.sites ?? []).filter((s) => s.organizationId === me.data?.organizationId);
  const [chosen, setChosen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const siteId =
    props.siteId ??
    chosen ??
    siteToStart(me.data === undefined ? undefined : { userId: me.data.userId, sites: mine });
  const query = { recordId, locationId };
  const list = useQuery({
    queryKey: [...CARE_KEY, query],
    queryFn: () => api<CareList>(carePath(query)),
    retry: false,
  });
  const data = list.data;
  if (data === undefined) return null;
  const titleId = `care-${recordId ?? locationId ?? ""}`;
  return (
    <RecordPanel
      titleId={titleId}
      title={t("care.panel")}
      status={t("records.panel.count", { count: data.tasks.length })}
    >
      <MoreNote more={data.more} />
      <CareTasks
        label={t("care.panel")}
        tasks={data.tasks}
        today={data.today}
        none={t("care.none_here")}
        showTarget={false}
      />
      {!data.mayAdd || siteId === undefined ? null : adding ? (
        <>
          {locationId === undefined || mine.length < 2 ? null : (
            <Choice
              label={t("care.site")}
              value={siteId}
              options={mine.map((s) => ({ id: s.siteId, label: s.siteName }))}
              onChange={setChosen}
            />
          )}
          <AddCareTask
            target={
              locationId === undefined ? { recordId: recordId ?? "" } : { locationId, siteId }
            }
            siteId={siteId}
            today={data.today}
            onDone={() => {
              setAdding(false);
            }}
          />
        </>
      ) : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setAdding(true);
            }}
          >
            {t("care.add")}
          </Button>
        </div>
      )}
    </RecordPanel>
  );
}
