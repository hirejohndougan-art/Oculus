/**
 * One request for copies (S-630, D-711;
 * `/sites/:siteId/copy-requests/:requestId`): who asked and what for, what is
 * known of the rights in each thing asked for, the answer, the copies
 * delivered and the fee, with its next step. STAFF ONLY.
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
import { partyOf } from "../rights/RightsLines";
import { RequestForm } from "./RequestForm";
import { AnswerForm, CancelButton, DeliverForm } from "./RequestSteps";
import { REQUESTS_KEY, type RequestView } from "./reproduction-words";

function Fact(props: { readonly name: string; readonly text: string }) {
  if (props.text === "") return null;
  return (
    <>
      <dt>{props.name}</dt>
      <dd style={{ whiteSpace: "pre-wrap" }}>{props.text}</dd>
    </>
  );
}

export default function RequestScreen() {
  const { siteId = "", requestId = "" } = useParams();
  const [changing, setChanging] = useState(false);
  const read = useQuery({
    queryKey: [...REQUESTS_KEY, "one", requestId],
    queryFn: () => api<RequestView>(`/api/reproduction-requests/${encodeURIComponent(requestId)}`),
  });
  const back = <TextLink href={`/sites/${siteId}/copy-requests`}>{t("copies.back")}</TextLink>;
  const view = read.data;
  if (view === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("copies.title")}</h1>
        {read.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {read.error instanceof ApiError && read.error.status === 404
              ? t("copies.no_such")
              : problemText(read.error)}
          </Note>
        )}
        <p>{back}</p>
      </>
    );
  }
  const r = view.request;
  const link = (id: string) => {
    const title = view.titles[id];
    const href = title === undefined ? undefined : recordPath(view.siteId, id);
    return href === undefined ? (
      (title ?? t("copies.unseen"))
    ) : (
      <TextLink href={href}>{title}</TextLink>
    );
  };
  const nothing = () => undefined;
  return (
    <>
      <div>
        <p>{back}</p>
        <h1 className={styles.pageTitle}>{t("copies.one", { requester: r.requester })}</h1>
        <p className={styles.lead}>
          {`${t(`copies.purpose.${r.purpose}`)} · ${t(`copies.status.${r.status}`)}`}
        </p>
      </div>
      {r.status === "asked" && view.mayEdit && !view.mayDecide ? (
        <Note tone="blue">{t("copies.waits")}</Note>
      ) : null}
      {changing ? (
        <RequestForm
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
            {t("copies.change")}
          </Button>
          {r.status === "asked" || r.status === "approved" || r.status === "cancelled" ? (
            <CancelButton view={view} onDone={nothing} />
          ) : null}
        </div>
      ) : null}
      <dl>
        <Fact name={t("copies.asked_label")} text={r.askedOn} />
        <Fact name={t("copies.needed_label")} text={r.neededBy ?? ""} />
        <Fact name={t("copies.details")} text={r.details} />
        <Fact
          name={r.status === "refused" ? t("copies.refused_label") : t("copies.approved_label")}
          text={
            r.decidedOn === null ? "" : [r.decidedOn, r.decision].filter((x) => x !== "").join("\n")
          }
        />
        <Fact
          name={t("copies.fee")}
          text={
            r.fee === null
              ? ""
              : `${r.fee.amount} ${r.fee.currency} · ${
                  r.feePaidOn === null
                    ? t("copies.unpaid")
                    : t("rights.fee_paid", { when: r.feePaidOn })
                }`
          }
        />
        <Fact name={t("copies.credit")} text={r.credit} />
        <Fact name={t("copies.note")} text={r.note} />
      </dl>
      {r.requesterId === null || view.titles[r.requesterId] === undefined ? null : (
        <p>
          <TextLink href={`/sites/${view.siteId}/authorities/${r.requesterId}`}>
            {t("copies.requester_open", { title: view.titles[r.requesterId] ?? "" })}
          </TextLink>
        </p>
      )}
      {r.rightsId === null ? null : (
        <p>
          <TextLink href={`/sites/${view.siteId}/rights/${r.rightsId}`}>
            {t("copies.license_open")}
          </TextLink>
        </p>
      )}
      <section className={styles.panel} aria-labelledby="copies-items">
        <h2 id="copies-items" className={styles.sectionTitle}>
          {t("copies.items")}
        </h2>
        <ul className={styles.parts}>
          {r.items.map((i) => (
            <li key={i.recordId}>
              {link(i.recordId)}
              {i.what === "" ? "" : ` · ${i.what}`}
              {view.rights
                .filter((k) => k.recordIds.includes(i.recordId))
                .map((k) => (
                  <p key={k.id} className={styles.meta}>
                    <TextLink href={`/sites/${k.siteId}/rights/${k.id}`}>
                      {t("rights.name", { kind: t(`rights.kind.${k.kind}`), party: partyOf(k) })}
                    </TextLink>
                  </p>
                ))}
            </li>
          ))}
        </ul>
        {view.rights.length === 0 ? <p className={styles.meta}>{t("copies.no_rights")}</p> : null}
      </section>
      {r.status === "asked" && view.mayDecide && !changing ? (
        <AnswerForm view={view} onDone={nothing} />
      ) : null}
      {r.status === "approved" && view.mayEdit && !changing ? (
        <DeliverForm view={view} onDone={nothing} />
      ) : null}
      {r.deliveredOn === null ? null : (
        <section className={styles.panel} aria-labelledby="copies-delivered">
          <h2 id="copies-delivered" className={styles.sectionTitle}>
            {t("copies.delivered")}
          </h2>
          <p>{[r.deliveredOn, r.deliveredHow].filter((x) => x !== "").join(" · ")}</p>
          <ul>
            {r.copies.map((copy, i) => (
              <li key={i}>
                {copy.reference}
                {copy.reference !== "" && copy.assetId !== null ? " · " : ""}
                {copy.assetId === null ? null : link(copy.assetId)}
                {copy.note === "" ? "" : ` · ${copy.note}`}
              </li>
            ))}
          </ul>
        </section>
      )}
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
