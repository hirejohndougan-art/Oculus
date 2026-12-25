/**
 * What a person asks about an item first (T-204e), beside its pictures: where
 * it is, what it is filed in, what the public may do with it, who can see it,
 * its condition and its gift. Each opens the place it is kept or changed. The
 * answers are the ones the tabs' own panels read; one the server won't give
 * this person isn't shown.
 */
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../api";
import { checksKey, type ConditionReply } from "../care/care-words";
import { DEED_LABELS, type DeedOfGiftReply } from "../accessions/model";
import { t } from "../i18n";
import type { RecordTab } from "./RecordEditor";
import { usePublicPage } from "./ViewOnPublicSite";
import { useRecordTitle } from "./FieldLines";
import styles from "./Records.module.css";

function Fact(props: { readonly name: string; readonly to: string; readonly children: ReactNode }) {
  return (
    <li>
      <Link className={styles.fact} to={props.to} replace={props.to.includes("?tab=")}>
        <span className={styles.factName}>{props.name}</span>
        <strong>{props.children}</strong>
      </Link>
    </li>
  );
}

export function KeyFacts(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly version: number;
  readonly state: string;
  /** The unit it is filed in, or for a scan the item it is of, if any. */
  readonly parentId: string | undefined;
  readonly isScan: boolean;
  /** Its rights statement in words, when its template has one. */
  readonly rights: string | undefined;
  readonly deed: DeedOfGiftReply | undefined;
  readonly tabHref: (tab: RecordTab) => string;
}) {
  const { recordId, siteId, tabHref } = props;
  const enc = encodeURIComponent(recordId);
  const place = useQuery({
    queryKey: ["record-storage", recordId],
    queryFn: () =>
      api<{ whereabouts: { currentLabel: string; position: string | null } | null }>(
        `/api/records/${enc}/storage`,
      ),
    retry: false,
  });
  const checks = useQuery({
    queryKey: checksKey(recordId),
    queryFn: () => api<ConditionReply>(`/api/records/${enc}/condition-checks`),
    retry: false,
  });
  const page = usePublicPage(siteId, recordId, props.version, props.state);
  const parent = useRecordTitle(siteId, props.parentId ?? "");
  const where = place.data?.whereabouts;
  const last = checks.data?.checks.at(-1);
  const accession = props.deed?.accession;
  return (
    <ul className={styles.facts} aria-label={t("records.facts.label")}>
      {place.data === undefined ? null : (
        <Fact name={t("records.facts.where")} to={tabHref("care")}>
          {where === null || where === undefined
            ? t("records.facts.no_place")
            : [where.currentLabel, where.position].filter(Boolean).join(", ")}
        </Fact>
      )}
      {props.parentId === undefined ? null : (
        <Fact
          name={props.isScan ? t("records.lines.scan_of") : t("records.facts.filed_in")}
          to={`/sites/${siteId}/records/${props.parentId}`}
        >
          {parent.data ?? t("records.facts.a_collection")}
        </Fact>
      )}
      {props.rights === undefined ? null : (
        <Fact name={t("records.facts.public_may")} to={tabHref("access")}>
          {props.rights === "" ? t("records.facts.no_rights") : props.rights}
        </Fact>
      )}
      {page.data === undefined ? null : (
        <Fact name={t("records.facts.who_sees")} to={tabHref("access")}>
          {typeof page.data.url === "string"
            ? t("records.facts.everyone")
            : t("records.facts.not_public")}
        </Fact>
      )}
      {checks.data === undefined ? null : (
        <Fact name={t("records.facts.condition")} to={tabHref("care")}>
          {last === undefined
            ? t("records.facts.never_checked")
            : t("records.facts.checked", {
                condition: t(`condition.is.${last.condition}`),
                when: last.checkedOn,
              })}
        </Fact>
      )}
      {accession === undefined ? null : (
        <Fact name={t("records.facts.gift")} to={tabHref("donation")}>
          {accession === null
            ? t("records.facts.no_gift")
            : t("records.facts.deed", {
                status: DEED_LABELS[accession.deedStatus ?? "missing"] ?? "",
              })}
        </Fact>
      )}
    </ul>
  );
}
