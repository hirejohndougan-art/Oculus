/**
 * A site's rights records (S-629, D-710; `/sites/:siteId/rights`): what is
 * about to end or has ended, with a reminder to the site's editors, then the
 * rest, those no longer in force last, and a new one. Loaded when opened
 * (lazy.tsx). STAFF ONLY: the server decides who reads and records.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Remind } from "../care/Remind";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { Choice } from "../records/controls";
import { RightsForm } from "./RightsForm";
import { RightsLines } from "./RightsLines";
import { KINDS, RIGHTS_KEY, isDue, type RightsList as List } from "./rights-words";

export default function RightsList() {
  const { siteId = "" } = useParams();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState("");
  const list = useQuery({
    queryKey: [...RIGHTS_KEY, siteId],
    queryFn: () => api<List>(`/api/rights-records?siteId=${encodeURIComponent(siteId)}`),
  });
  const data = list.data;
  const shown = (data?.rights ?? []).filter((r) => kind === "" || r.kind === kind);
  const due = shown.filter(isDue);
  const remind = due.filter((r) => r.mayEdit).map((r) => ({ id: r.id, remindedAt: r.remindedAt }));
  const now = shown.filter((r) => !isDue(r) && r.state !== "closed");
  const closed = shown.filter((r) => r.state === "closed");
  return (
    <>
      <div>
        <h1 className={styles.pageTitle}>{t("rights.title")}</h1>
        <p className={styles.lead}>{t("rights.lead")}</p>
      </div>
      {data === undefined ? (
        list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : list.error instanceof ApiError && list.error.status === 404 ? (
          <Note tone="blue">{t("rights.not_here")}</Note>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : (
        <>
          {!data.mayAdd ? null : adding ? (
            <RightsForm
              siteId={siteId}
              onDone={(saved) => {
                setAdding(false);
                if (saved !== undefined) void navigate(`/sites/${siteId}/rights/${saved.id}`);
              }}
            />
          ) : (
            <div className={styles.actions}>
              <Button
                onPress={() => {
                  setAdding(true);
                }}
              >
                {t("rights.add")}
              </Button>
            </div>
          )}
          {data.rights.length === 0 ? (
            <p className={styles.meta}>{t("rights.none")}</p>
          ) : (
            <>
              <Choice
                label={t("rights.show")}
                value={kind}
                options={[
                  { id: "", label: t("rights.show.all") },
                  ...KINDS.map((k) => ({ id: k, label: t(`rights.kind.${k}`) })),
                ]}
                onChange={setKind}
              />
              {due.length === 0 ? null : (
                <section className={styles.panel} aria-labelledby="rights-due">
                  <h2 id="rights-due" className={styles.sectionTitle}>
                    {t("rights.due")}
                  </h2>
                  <RightsLines label={t("rights.due")} rights={due} />
                  {remind.length === 0 ? null : (
                    <Remind
                      items={remind}
                      path="/api/rights-reminders"
                      lead={t("rights.remind.lead")}
                      sent={(counts) => t("rights.remind.sent", counts)}
                      queryKey={RIGHTS_KEY}
                    />
                  )}
                </section>
              )}
              <section className={styles.panel} aria-labelledby="rights-now">
                <h2 id="rights-now" className={styles.sectionTitle}>
                  {t("rights.now")}
                </h2>
                {now.length === 0 ? (
                  <p className={styles.meta}>{t("rights.none_now")}</p>
                ) : (
                  <RightsLines label={t("rights.now")} rights={now} />
                )}
              </section>
              {closed.length === 0 ? null : (
                <section className={styles.panel} aria-labelledby="rights-closed">
                  <h2 id="rights-closed" className={styles.sectionTitle}>
                    {t("rights.closed")}
                  </h2>
                  <RightsLines label={t("rights.closed")} rights={closed} />
                </section>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
