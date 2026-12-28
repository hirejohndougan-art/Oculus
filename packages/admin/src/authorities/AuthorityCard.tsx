/**
 * The card a name on the Authorities page opens (S-2870, John, 2026-12-27:
 * "once you click on someone it needs to show you more of a card style"):
 * who it is, with its picture and a large "Open the record"; what its record
 * says, in short; its photos (S-2880); the records that use the name, with
 * the part it plays in each and how it is shown there; the people related to
 * it as small cards; merging a duplicate; and what needs attention in plain
 * words, each with a button to where it is put right. One card for a person,
 * a family, an organization, a place and an event.
 *
 * STAFF ONLY: link labels are the linking records' own text.
 */
import { useState, type ReactNode } from "react";
import { Link as AriaLink } from "react-aria-components";
import { datesInWords, nameDisplay, type DateWords } from "@oculus/core/name-display";
import { problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import ui from "../components/ui.module.css";
import { t } from "../i18n";
import { StatePill } from "../records/controls";
import { storedText } from "../records/FieldLines";
import { KIND_LABELS, recordPath, type FieldDefinition } from "../records/model";
import { useRecord, useTemplates } from "../records/queries";
import { useRelationshipTypes } from "../settings/RelationshipTypes";
import { authorityPath } from "./Authorities";
import { CardFrame, CardPhotos, useAddPhotos, type OpenPhoto } from "./CardPhotos";
import { MergePanel } from "./MergePanel";
import { useAuthorityPhotos } from "./pictures";
import type { AuthorityUsesReply, ListedAuthority, LinkingRecord } from "./queries";
import styles from "./Card.module.css";

/** Said elsewhere on the card, or about the description rather than who it describes. */
const NOT_FACTS = new Set([
  "dates_of_existence",
  "rights",
  "authority_uris",
  "parents",
  "children",
  "spouses",
  "siblings",
  "member_of",
  "members",
  "predecessors",
  "successors",
  "related_agents",
]);
const ABOUT_DESCRIPTION = /^(?:description_|maintenance_|control_|record_)|_status$/;
/** What a person looks for first, in this order; the rest follow as the form has them. */
const FIRST_FACTS = ["functions", "places", "address", "parent_place", "variant_names"];
const MOST_FACTS = 6;
const MOST_BIO = 600;

const clip = (text: string, most: number) =>
  text.length <= most ? text : `${text.slice(0, most).replace(/\s+\S*$/, "")}…`;

const DATE_WORDS: DateWords = {
  to: (a, b) => t("card.dates.to", { a, b }),
  from: (a) => t("card.dates.from", { a }),
  until: (b) => t("card.dates.until", { b }),
};

/** What the card says from the record itself. */
interface RecordWords {
  readonly dates?: string | undefined;
  readonly bio?: string | undefined;
  readonly facts: readonly { readonly name: string; readonly text: string }[];
}

/** The record's own words for its card: its dates, its story and a few short facts. */
export function recordWords(
  fields: readonly FieldDefinition[],
  values: Readonly<Record<string, unknown>>,
): RecordWords {
  const text = (f: FieldDefinition) => storedText(f, values[f.key]).trim();
  const lived = fields.find((f) => f.key === "dates_of_existence");
  const dates = lived === undefined ? "" : datesInWords(text(lived), DATE_WORDS);
  const story =
    fields.find((f) => ["history", "description"].includes(f.key) && text(f) !== "") ??
    fields.find((f) => f.kind === "long_text" && f.visibility === "public" && text(f) !== "");
  const place = (f: FieldDefinition) => {
    const at = FIRST_FACTS.indexOf(f.key);
    return at === -1 ? FIRST_FACTS.length : at;
  };
  const facts = fields
    .filter(
      (f) =>
        f !== story &&
        f.kind !== "long_text" &&
        f.kind !== "rights" &&
        !NOT_FACTS.has(f.key) &&
        !ABOUT_DESCRIPTION.test(f.key) &&
        text(f) !== "",
    )
    .map((f, n) => ({ f, n }))
    .sort((a, b) => place(a.f) - place(b.f) || a.n - b.n)
    .slice(0, MOST_FACTS)
    .map(({ f }) => ({ name: f.label, text: clip(text(f), 160) }));
  return {
    ...(dates === "" ? {} : { dates }),
    ...(story === undefined ? {} : { bio: clip(text(story), MOST_BIO) }),
    facts,
  };
}

function kindName(kind: string, agentType: string | null): string {
  if (agentType !== null && ["person", "family", "organization"].includes(agentType)) {
    return t(`card.kind.${agentType}`);
  }
  return KIND_LABELS[kind] ?? kind;
}

/** Two letters for a small card with no room for a picture. */
export function initialsOf(name: string): string {
  const words = name.split(/[\s.(),:]+/).filter((w) => /^\p{L}/u.test(w));
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase();
}

/** Whether a record still shows the name another way. */
const isStale = (record: LinkingRecord, title: string) => {
  const tidy = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
  return record.labels.some((label) => tidy(label) !== tidy(title));
};

/** A link that looks and presses like a button. */
function GoButton(props: {
  readonly href: string;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <AriaLink className={props.className ?? `${ui.button} ${ui.secondary}`} href={props.href}>
      {props.children}
    </AriaLink>
  );
}

/** What needs attention, in plain words, each with what puts it right. */
function Attention(props: {
  readonly siteId: string;
  readonly authority: ListedAuthority;
  readonly records: readonly LinkingRecord[];
  readonly onMerge: () => void;
}) {
  const { siteId, authority } = props;
  const own = recordPath(siteId, authority.recordId);
  const stale = props.records.filter((r) => isStale(r, authority.title));
  const only = authority.staleLabels === 1 ? stale[0] : undefined;
  const one = only === undefined ? undefined : recordPath(siteId, only.recordId);
  const action = {
    no_uri:
      own === undefined ? null : (
        <GoButton href={authority.kind === "agent" ? `${own}?field=authority_uris` : own}>
          {t("card.attention.no_uri_do")}
        </GoButton>
      ),
    stale_label:
      one !== undefined ? (
        <GoButton href={one}>{t("card.attention.stale_label_do")}</GoButton>
      ) : (
        <GoButton href={stale.length > 0 ? "#card-uses" : `/sites/${siteId}/data-cleaning`}>
          {t("card.attention.stale_label_see")}
        </GoButton>
      ),
    duplicate: (
      <Button variant="secondary" onPress={props.onMerge}>
        {t("card.attention.duplicate_do")}
      </Button>
    ),
    unused: (
      <GoButton href={`/sites/${siteId}/link-names`}>{t("card.attention.unused_do")}</GoButton>
    ),
  };
  return (
    <section className={styles.attention} aria-labelledby="attention-heading">
      <h2 id="attention-heading" className={styles.sectionTitle}>
        {t("admin.authorities.authority_screen.needs_attention")}
      </h2>
      <ul>
        {authority.attention.map((a) => (
          <li key={a}>
            <span>{t(`card.attention.${a}`, { count: authority.staleLabels })}</span>
            {action[a]}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AuthorityCard(props: {
  readonly siteId: string;
  readonly uses: AuthorityUsesReply;
  /** Which page of the records it is, from 1. */
  readonly page: number;
  /** Previous and Next, when there is more than one page of records. */
  readonly pager: ReactNode;
}) {
  const { siteId } = props;
  const { authority, records, relations } = props.uses;
  const own = recordPath(siteId, authority.recordId);
  const record = useRecord(siteId, authority.recordId);
  const templates = useTemplates(siteId);
  const types = useRelationshipTypes();
  const inverse = new Map((types.data ?? []).map((x) => [x.type.key, x.type.inverseLabel]));
  const photos = useAuthorityPhotos(siteId, authority.recordId);
  const templateKey = record.data?.record.templateKey;
  const adding = useAddPhotos(siteId, authority.recordId, templateKey);
  const [open, setOpen] = useState<OpenPhoto>();
  /** Counts the presses of "Find the duplicate", each opening the merge on its search. */
  const [merging, setMerging] = useState(0);

  const template = templates.data?.find((x) => x.key === templateKey)?.template;
  const words = recordWords(template?.fields ?? [], record.data?.record.fields ?? {});
  const said = nameDisplay(authority.title, authority.agentType, DATE_WORDS);
  const dates = words.dates ?? said.dates;
  // A field's name as the forms have it, else its key.
  const labels = new Map(
    (templates.data ?? []).flatMap((x) => x.template.fields.map((f) => [f.key, f.label])),
  );
  const facts = [
    ...(said.name === authority.title
      ? []
      : [{ name: t("card.filed_under"), text: authority.title }]),
    ...words.facts,
  ];

  return (
    <div className={styles.card}>
      <p className={styles.back}>
        <TextLink href={`/sites/${siteId}/authorities`}>{t("card.back")}</TextLink>
      </p>
      <section className={styles.top}>
        <div className={styles.band} />
        <div className={styles.topBody}>
          <div className={styles.head}>
            <CardFrame reply={photos.data} adding={adding} onOpen={setOpen} />
            <div className={styles.name}>
              <h1>{said.name}</h1>
              {dates === undefined ? null : <p>{dates}</p>}
            </div>
            {own === undefined ? null : (
              <GoButton href={own} className={`${ui.button} ${ui.primary} ${styles.openRecord}`}>
                {t("admin.authorities.authority_screen.open_the_record")}
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M9 5l7 7-7 7" />
                </svg>
              </GoButton>
            )}
          </div>
          <p className={styles.pills}>
            <span className={styles.kindPill}>{kindName(authority.kind, authority.agentType)}</span>
            <StatePill state={authority.state} />
            <span className={styles.plainPill}>
              {t("card.on_records", { count: authority.linkedRecords })}
            </span>
          </p>
          {words.bio === undefined ? null : <p className={styles.bio}>{words.bio}</p>}
          {facts.length === 0 ? null : (
            <dl className={styles.facts}>
              {facts.map((f) => (
                <div key={f.name}>
                  <dt>{f.name}</dt>
                  <dd>{f.text}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>

      <CardPhotos
        siteId={siteId}
        recordId={authority.recordId}
        kind={authority.kind}
        reply={photos.data}
        problem={photos.isError ? problemText(photos.error) : undefined}
        adding={adding}
        open={open}
        onOpen={setOpen}
      />

      <div className={styles.columns}>
        <section className={styles.panel} aria-labelledby="card-uses">
          <h2 id="card-uses" className={styles.sectionTitle}>
            {props.page === 1
              ? t("card.uses.title")
              : t("card.uses.title_page", { page: props.page })}
          </h2>
          {records.length === 0 ? (
            <p>{t("card.uses.none")}</p>
          ) : (
            <ul className={styles.uses}>
              {records.map((r) => {
                const href = recordPath(siteId, r.recordId);
                const relation = (r.relations ?? []).map((key) => inverse.get(key) ?? key);
                return (
                  <li key={r.recordId}>
                    <div>
                      {href === undefined ? r.title : <TextLink href={href}>{r.title}</TextLink>}
                      <p>
                        {[
                          KIND_LABELS[r.kind] ?? r.kind,
                          ...(r.labels.length === 0
                            ? []
                            : [t("card.uses.shown_as", { name: r.labels.join("; ") })]),
                          ...relation,
                        ].join(" · ")}
                      </p>
                    </div>
                    <span className={styles.usePills}>
                      {isStale(r, authority.title) ? (
                        <span className={styles.amberPill}>{t("card.uses.older")}</span>
                      ) : null}
                      {r.fields.map((key) => (
                        <span key={key} className={styles.plainPill}>
                          {labels.get(key) ?? key}
                        </span>
                      ))}
                      <StatePill state={r.state} />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {props.pager}
        </section>

        <section
          className={styles.panel}
          aria-label={t(relations === undefined ? "card.duplicates" : "card.related.title")}
        >
          {relations === undefined ? null : (
            <>
              <h2 className={styles.sectionTitle}>{t("card.related.title")}</h2>
              {relations.list.length === 0 ? (
                <p>{t("admin.authorities.authority_screen.none_recorded_add_them_in")}</p>
              ) : (
                <ul className={styles.related}>
                  {relations.list.map((r) => {
                    const other = nameDisplay(r.otherTitle, r.otherType, DATE_WORDS);
                    const lived =
                      r.otherDates === undefined
                        ? other.dates
                        : datesInWords(r.otherDates, DATE_WORDS);
                    const href = authorityPath(siteId, r.otherId);
                    const inside = (
                      <>
                        <span aria-hidden="true" className={styles.initials}>
                          {initialsOf(other.name)}
                        </span>
                        <span>
                          <strong>{other.name}</strong>
                          <span>
                            {[
                              r.label,
                              ...(lived === undefined || lived === "" ? [] : [lived]),
                            ].join(", ")}
                            {r.recordedOn === "other"
                              ? ` ${t("admin.authorities.authority_screen.recorded_on_their_record")}`
                              : null}
                          </span>
                        </span>
                      </>
                    );
                    return (
                      <li key={`${r.field}-${r.otherId}`}>
                        {href === undefined ? (
                          <span className={styles.person}>{inside}</span>
                        ) : (
                          <AriaLink className={styles.person} href={href}>
                            {inside}
                          </AriaLink>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {relations.truncated ? (
                <Note tone="amber">
                  {t("admin.authorities.authority_screen.not_every_relationship_could_be")}
                </Note>
              ) : null}
            </>
          )}
          <MergePanel
            key={`${authority.recordId}-${String(merging)}`}
            siteId={siteId}
            authority={authority}
            {...(merging === 0 ? {} : { find: authority.title })}
          />
        </section>
      </div>

      {authority.attention.length === 0 ? null : (
        <Attention
          siteId={siteId}
          authority={authority}
          records={records}
          onMerge={() => {
            setMerging((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
