/**
 * One rights record (S-629, D-710; `/sites/:siteId/rights/:rightsId`): whose
 * it is, how a holder was looked for, its days, terms and fee, the records it
 * is about, and every save of it. STAFF ONLY.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import { recordPath } from "../records/model";
import { RightsForm } from "./RightsForm";
import { partyOf } from "./RightsLines";
import { RIGHTS_KEY, isDue, type RightsView } from "./rights-words";

function Fact(props: { readonly name: string; readonly text: string }) {
  if (props.text === "") return null;
  return (
    <>
      <dt>{props.name}</dt>
      <dd style={{ whiteSpace: "pre-wrap" }}>{props.text}</dd>
    </>
  );
}

export default function RightsScreen() {
  const { siteId = "", rightsId = "" } = useParams();
  const [changing, setChanging] = useState(false);
  const read = useQuery({
    queryKey: [...RIGHTS_KEY, "one", rightsId],
    queryFn: () => api<RightsView>(`/api/rights-records/${encodeURIComponent(rightsId)}`),
  });
  const back = <TextLink href={`/sites/${siteId}/rights`}>{t("rights.back")}</TextLink>;
  const view = read.data;
  if (view === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("rights.title")}</h1>
        {read.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {read.error instanceof ApiError && read.error.status === 404
              ? t("rights.no_such")
              : problemText(read.error)}
          </Note>
        )}
        <p>{back}</p>
      </>
    );
  }
  const r = view.rights;
  const state =
    r.status === "active"
      ? t(`rights.state.${view.state}`, { when: r.endsOn ?? "" })
      : t(`rights.status.${r.status}`);
  return (
    <>
      <div>
        <p>{back}</p>
        <h1 className={styles.pageTitle}>
          {t("rights.name", { kind: t(`rights.kind.${r.kind}`), party: partyOf(r) })}
        </h1>
        <p className={styles.lead}>{`${t(`rights.type.${r.type}`)} · ${state}`}</p>
      </div>
      {isDue(view) ? <Note tone="amber">{t(`rights.act.${view.state}`)}</Note> : null}
      {changing ? (
        <RightsForm
          siteId={view.siteId}
          view={view}
          onDone={() => {
            setChanging(false);
          }}
        />
      ) : view.mayEdit ? (
        <div className={styles.actions}>
          <Button
            onPress={() => {
              setChanging(true);
            }}
          >
            {t("rights.change")}
          </Button>
        </div>
      ) : null}
      <dl>
        <Fact name={t("rights.starts")} text={r.startsOn ?? ""} />
        <Fact name={t("rights.ends")} text={r.endsOn ?? t("rights.no_end")} />
        <Fact
          name={t("rights.territory")}
          text={r.territory === "" ? t("rights.everywhere") : r.territory}
        />
        <Fact name={t(`rights.covers.${r.kind}`)} text={r.covers} />
        <Fact name={t("rights.terms")} text={r.terms} />
        <Fact name={t("rights.credit")} text={r.credit} />
        <Fact name={t("rights.reference")} text={r.reference} />
        <Fact
          name={t("rights.fee")}
          text={
            r.fee === null
              ? ""
              : `${r.fee.amount} ${r.fee.currency} · ${
                  r.feePaidOn === null
                    ? t("rights.fee_not_paid")
                    : t("rights.fee_paid", { when: r.feePaidOn })
                }`
          }
        />
        <Fact name={t("rights.note")} text={r.note} />
      </dl>
      {r.partyId === null || view.titles[r.partyId] === undefined ? null : (
        <p>
          <TextLink href={`/sites/${view.siteId}/authorities/${r.partyId}`}>
            {t("rights.party_open", { title: view.titles[r.partyId] ?? "" })}
          </TextLink>
        </p>
      )}
      {r.searches.length === 0 ? null : (
        <section className={styles.panel} aria-labelledby="rights-searches">
          <h2 id="rights-searches" className={styles.sectionTitle}>
            {t("rights.searches")}
          </h2>
          <ul>
            {r.searches.map((s, i) => (
              <li key={i}>
                {s.on}: {s.where}
                {s.result === "" ? "" : ` · ${s.result}`}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className={styles.panel} aria-labelledby="rights-objects">
        <h2 id="rights-objects" className={styles.sectionTitle}>
          {t("rights.objects")}
        </h2>
        <ul>
          {r.objects.map((id) => {
            const title = view.titles[id];
            const href = title === undefined ? undefined : recordPath(view.siteId, id);
            return (
              <li key={id}>
                {href === undefined ? (
                  (title ?? t("rights.unseen"))
                ) : (
                  <TextLink href={href}>{title}</TextLink>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <details>
        <summary>{t("rights.history", { count: view.history.length })}</summary>
        <ol>
          {view.history.map((v) => (
            <li key={v.version}>
              {t("care.done_line", { when: localDayOf(v.savedAt), who: v.savedBy })}
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
