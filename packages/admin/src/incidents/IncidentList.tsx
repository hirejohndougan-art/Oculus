/**
 * A site's damage and loss incidents (S-628, D-673;
 * `/sites/:siteId/incidents`), the latest first, and a new one. Loaded when
 * opened (lazy.tsx). STAFF ONLY: the server decides who reads and records.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { IncidentForm } from "./IncidentForm";
import { INCIDENTS_KEY, type IncidentSummary } from "./incident-words";

export default function IncidentList() {
  const { siteId = "" } = useParams();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: [...INCIDENTS_KEY, siteId],
    queryFn: () =>
      api<{ incidents: IncidentSummary[]; mayAdd: boolean }>(
        `/api/incidents?siteId=${encodeURIComponent(siteId)}`,
      ),
  });
  const data = list.data;
  return (
    <>
      <div>
        <h1 className={styles.pageTitle}>{t("incidents.title")}</h1>
        <p className={styles.lead}>{t("incidents.lead")}</p>
      </div>
      {data === undefined ? (
        list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : list.error instanceof ApiError && list.error.status === 404 ? (
          <Note tone="blue">{t("incidents.not_here")}</Note>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : (
        <>
          {!data.mayAdd ? null : adding ? (
            <IncidentForm
              siteId={siteId}
              onDone={(saved) => {
                setAdding(false);
                if (saved !== undefined) void navigate(`/sites/${siteId}/incidents/${saved.id}`);
              }}
            />
          ) : (
            <div className={styles.actions}>
              <Button
                onPress={() => {
                  setAdding(true);
                }}
              >
                {t("incidents.add")}
              </Button>
            </div>
          )}
          {data.incidents.length === 0 ? (
            <p className={styles.meta}>{t("incidents.none")}</p>
          ) : (
            <ul className={styles.parts} aria-label={t("incidents.title")}>
              {data.incidents.map((i) => (
                <li key={i.id}>
                  <TextLink href={`/sites/${siteId}/incidents/${i.id}`}>{i.summary}</TextLink>
                  <br />
                  <span className={styles.meta}>
                    {t("incidents.line", {
                      kind: t(`incidents.kind.${i.kind}`),
                      when: i.happenedOn,
                      status: t(`incidents.status.${i.status}`),
                      objects: i.objects,
                    })}
                    {i.untold === 0 ? "" : ` · ${t("incidents.untold", { count: i.untold })}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
