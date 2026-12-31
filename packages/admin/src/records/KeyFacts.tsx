/**
 * What a person asks about a record first (T-204e), beside its pictures: for
 * an item where it is, what it is filed in, what the public may do with it,
 * who can see it, its condition and its gift. Every other kind has its own
 * first (T-204i): a collection its dates and what it holds, a scan its file,
 * a recording its length and captions, a person their dates, family and the
 * records that name them, a place where it is. Each opens the place it is
 * kept or changed. The answers are the ones the tabs' own panels read; one
 * the server won't give this person isn't shown.
 */
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../api";
import { checksKey, type ConditionReply } from "../care/care-words";
import { DEED_LABELS, type DeedOfGiftReply } from "../accessions/model";
import type { AuthorityUsesReply } from "../authorities/queries";
import { belowText, type CollectionUnit } from "../collections/queries";
import { t } from "../i18n";
import type { TrackSummary } from "./RecordingPlayer";
import type { RecordTab } from "./RecordEditor";
import { usePublicPage } from "./ViewOnPublicSite";
import { useRecordTitle } from "./FieldLines";
import { durationText } from "./photoMetadata";
import { sizeText, type StoredFileEntry } from "./FilesPanel";
import styles from "./KeyFacts.module.css";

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

/** Facts from the template's own fields, as saved: the name of each, and what it says when empty. */
const FROM_FIELDS: Readonly<
  Record<string, readonly { readonly keys: readonly string[]; readonly name: () => string }[]>
> = {
  agent: [
    { keys: ["dates_of_existence"], name: () => t("records.facts.lived") },
    { keys: ["description_status"], name: () => t("records.facts.description") },
  ],
  place: [
    { keys: ["parent_place"], name: () => t("records.facts.inside") },
    { keys: ["address"], name: () => t("records.facts.address") },
  ],
  event: [{ keys: ["date", "dates", "dates_of_existence"], name: () => t("records.facts.dates") }],
  archival_unit: [
    { keys: ["date", "dates", "date_created"], name: () => t("records.facts.dates") },
  ],
};

/** The recording's length and its captions, for a file the server plays. */
function RecordingFacts(props: {
  readonly recordId: string;
  readonly file: StoredFileEntry;
  readonly to: string;
}) {
  const { recordId, file } = props;
  const base = `/api/records/${encodeURIComponent(recordId)}/files/${encodeURIComponent(file.id)}`;
  const technical = useQuery({
    queryKey: ["technical", recordId, file.id],
    queryFn: () =>
      api<{
        technical: { metadata: { recording?: { durationSeconds?: number } } } | null;
      }>(`${base}/technical`),
    retry: false,
  });
  const tracks = useQuery({
    queryKey: ["tracks", recordId, file.id],
    queryFn: () =>
      api<{ tracks: readonly TrackSummary[] }>(`${base}/tracks`).then((reply) => reply.tracks),
    retry: false,
  });
  const seconds = technical.data?.technical?.metadata.recording?.durationSeconds;
  const words = (tracks.data ?? []).filter((x) => x.kind === "captions" || x.kind === "subtitles");
  return (
    <>
      {seconds === undefined ? null : (
        <Fact name={t("records.facts.length")} to={props.to}>
          {durationText(seconds)}
        </Fact>
      )}
      {tracks.data === undefined ? null : (
        <Fact name={t("records.facts.captions")} to={props.to}>
          {words.length === 0
            ? t("records.facts.none_yet")
            : words.map((track) => track.label).join(", ")}
        </Fact>
      )}
    </>
  );
}

export function KeyFacts(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly kind: string;
  readonly version: number;
  readonly state: string;
  /** The unit it is filed in, or for a scan the item it is of, if any. */
  readonly parentId: string | undefined;
  /** What a field of its template says, as saved; none when the template has no such field. */
  readonly fieldText: (keys: readonly string[]) => string | undefined;
  /** Its rights statement in words, when its template has one. */
  readonly rights: string | undefined;
  readonly deed: DeedOfGiftReply | undefined;
  /** A scan's or recording's files. */
  readonly files: readonly StoredFileEntry[] | undefined;
  /** The one of them the server plays, if any. */
  readonly recording: StoredFileEntry | undefined;
  /** A person's, place's or event's uses and relationships. */
  readonly uses: AuthorityUsesReply | undefined;
  /** A collection's place in the tree. */
  readonly unit: CollectionUnit | undefined;
  /** A place's position, as saved. */
  readonly position: string;
  readonly tabHref: (tab: RecordTab) => string;
}) {
  const { recordId, siteId, kind, tabHref } = props;
  const enc = encodeURIComponent(recordId);
  const isScan = kind === "digital_asset";
  // A person, a place and an event are kept on no shelf.
  const kept = ["object", "archival_unit", "digital_asset"].includes(kind);
  const place = useQuery({
    queryKey: ["record-storage", recordId],
    queryFn: () =>
      api<{ whereabouts: { currentLabel: string; position: string | null } | null }>(
        `/api/records/${enc}/storage`,
      ),
    retry: false,
    enabled: kept,
  });
  const checks = useQuery({
    queryKey: checksKey(recordId),
    queryFn: () => api<ConditionReply>(`/api/records/${enc}/condition-checks`),
    retry: false,
    enabled: kept,
  });
  const page = usePublicPage(siteId, recordId, props.version, props.state);
  const parent = useRecordTitle(siteId, props.parentId ?? "");
  const where = place.data?.whereabouts;
  const last = checks.data?.checks.at(-1);
  const accession = props.deed?.accession;
  const first = props.files?.[0];
  const relations = props.uses?.relations?.list;
  return (
    <ul className={styles.facts} aria-label={t("records.facts.label")}>
      {props.parentId === undefined || kind === "object" ? null : (
        <Fact
          name={isScan ? t("records.lines.scan_of") : t("records.facts.part_of")}
          to={`/sites/${siteId}/records/${props.parentId}`}
        >
          {parent.data ?? t("records.facts.a_collection")}
        </Fact>
      )}
      {(FROM_FIELDS[kind] ?? []).map((fact) => {
        const text = props.fieldText(fact.keys);
        return text === undefined ? null : (
          <Fact key={fact.keys[0]} name={fact.name()} to={tabHref("details")}>
            {text === "" ? t("records.facts.not_recorded") : text}
          </Fact>
        );
      })}
      {kind !== "place" ? null : (
        <Fact name={t("records.facts.on_map")} to={tabHref("details")}>
          {props.position === "" ? t("records.facts.not_set") : props.position}
        </Fact>
      )}
      {relations === undefined ? null : (
        <Fact name={t("records.facts.related")} to={tabHref("related")}>
          {relations.length === 0
            ? t("records.facts.none_yet")
            : [
                ...relations.slice(0, 2).map((r) => `${r.otherTitle} (${r.label})`),
                ...(relations.length > 2
                  ? [t("records.facts.more", { count: relations.length - 2 })]
                  : []),
              ].join("; ")}
        </Fact>
      )}
      {props.uses === undefined ? null : (
        <Fact name={t("records.facts.used_on")} to={tabHref("used")}>
          {t("records.facts.records", { count: props.uses.authority.linkedRecords })}
        </Fact>
      )}
      {props.unit === undefined ? null : (
        <Fact name={t("records.facts.holds")} to={tabHref("parts")}>
          {belowText(props.unit)}
        </Fact>
      )}
      {props.recording === undefined ? null : (
        <RecordingFacts recordId={recordId} file={props.recording} to={tabHref("files")} />
      )}
      {props.files === undefined ? null : (
        <Fact name={t("records.facts.file")} to={tabHref("files")}>
          {first === undefined
            ? t("records.facts.none_yet")
            : [
                `${first.name}, ${sizeText(first.size)}`,
                ...(props.files.length > 1
                  ? [t("records.facts.more", { count: props.files.length - 1 })]
                  : []),
              ].join("; ")}
        </Fact>
      )}
      {/* A scan is a file: its shelf and condition only when it has them. */}
      {place.data === undefined || (isScan && where == null) ? null : (
        <Fact name={t("records.facts.where")} to={tabHref("care")}>
          {where === null || where === undefined
            ? t("records.facts.no_place")
            : [where.currentLabel, where.position].filter(Boolean).join(", ")}
        </Fact>
      )}
      {props.parentId === undefined || kind !== "object" ? null : (
        <Fact name={t("records.facts.filed_in")} to={`/sites/${siteId}/records/${props.parentId}`}>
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
      {checks.data === undefined || (isScan && last === undefined) ? null : (
        <Fact name={t("records.facts.condition")} to={tabHref("care")}>
          {last === undefined
            ? t("records.facts.never_checked")
            : t("records.facts.checked", {
                condition: t(`condition.is.${last.condition}`),
                when: last.checkedOn,
              })}
        </Fact>
      )}
      {accession === undefined || !kept ? null : (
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
