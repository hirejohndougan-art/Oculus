/**
 * Link names typed as text (T-138e2, D-318): choose a template, the text
 * field where names were typed (a creator imported as plain text, say) and
 * the link field to fill; Oculus groups the names that are likely one
 * person, family, organization, place or event, and suggests authorities
 * of the same name. Linking a group saves each of its records through the
 * ordinary record routes, one at a time, from the version read just before:
 * `PUT /api/records/:id`, or, while the approval step holds a published
 * record, a proposed change for review. Nothing else changes in the record:
 * the typed name stays, and becomes the link's label. When nobody here is
 * the name yet, a new person, family or organization is added from it, after
 * Add a person's check for similar names (S-476), and the group linked to it.
 *
 * STAFF ONLY: names and titles of unpublished records.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import {
  isRecordId,
  newDraft,
  recordDraft,
  recordPath,
  type FieldDefinition,
  type FieldTemplate,
  type ReadRecordReply,
} from "../records/model";
import { proposeChange, useRecordTypes, useTemplates } from "../records/queries";
import { smartRecord } from "../records/smartFields";
import styles from "../records/Records.module.css";
import { adminLanguage, t } from "../i18n";

interface GroupRecord {
  readonly recordId: string;
  readonly title: string;
  readonly state: string;
  readonly version: number;
  readonly linked: readonly string[];
  readonly name: string;
}

interface NameGroup {
  readonly key: string;
  readonly names: readonly { readonly name: string; readonly records: number }[];
  readonly records: readonly GroupRecord[];
  readonly recordCount: number;
  readonly suggestions: readonly { readonly recordId: string; readonly title: string }[];
}

interface NameGroupsReply {
  readonly groups: readonly NameGroup[];
  readonly next: string | null;
  readonly truncated: boolean;
  /** Records left out while a change of theirs waits for review (S-276). */
  readonly waitingForReview?: number;
  readonly linkKinds: readonly string[];
}

/** A pasted record that isn't of a kind the link field takes (S-276): checked once, before linking. */
class WrongKind extends Error {}

const KIND_WORDS: Readonly<Record<string, string>> = {
  get agent() {
    return t("admin.authorities.link_names.a_person_family_or_organization");
  },
  get place() {
    return t("admin.authorities.link_names.a_place");
  },
  get event() {
    return t("admin.authorities.link_names.an_event");
  },
  get object() {
    return t("admin.authorities.link_names.an_object");
  },
  get archival_unit() {
    return t("admin.authorities.link_names.an_archival_description");
  },
  get digital_asset() {
    return t("admin.authorities.link_names.a_digital_file_record");
  },
};

function kindWords(kind: string): string {
  return KIND_WORDS[kind] ?? t("admin.authorities.link_names.a_record_of_kind_kind", { kind });
}

/** What linking one group did. */
export interface LinkOutcome {
  readonly saved: number;
  readonly proposed: number;
  /** Records whose single link field already links to another record. */
  readonly skipped: number;
  /** Records whose text changed since the list was read: left as they are. */
  readonly changedSince: number;
  readonly failed: readonly { readonly title: string; readonly problem: string }[];
}

/**
 * The record with `authorityId` added to its link field `field` (labelled
 * `label`), or `undefined` when there is nothing to do (it already links
 * there) or the single field already links elsewhere (`"elsewhere"`).
 */
export function withLink(
  record: ReadRecordReply["record"],
  field: FieldDefinition,
  authorityId: string,
  label: string,
): ReadRecordReply["record"] | "same" | "elsewhere" {
  const fields = record.fields;
  const current = Object.hasOwn(fields, field.key) ? fields[field.key] : undefined;
  const link = { recordId: authorityId, label };
  const links = (value: unknown): readonly unknown[] =>
    value === undefined ? [] : Array.isArray(value) ? value : [value];
  const has = links(current).some(
    (v) =>
      typeof v === "object" && v !== null && (v as { recordId?: unknown }).recordId === authorityId,
  );
  if (has) return "same";
  let next: unknown;
  if (field.repeatable) next = [...links(current), link];
  else if (current === undefined) next = link;
  else return "elsewhere";
  return { ...record, fields: { ...fields, [field.key]: next } };
}

/** Whether the record's text field still holds the name (one value, or an entry of a list). */
export function stillNamed(
  record: ReadRecordReply["record"],
  textField: string,
  name: string,
): boolean {
  const fields = record.fields;
  if (!Object.hasOwn(fields, textField)) return false;
  const value = fields[textField];
  const values = Array.isArray(value) ? (value as unknown[]) : [value];
  return values.some((v) => typeof v === "string" && v.trim() === name);
}

/**
 * Links each record of the group, one at a time, through the record routes.
 * The link's label is the authority's own name (never the typed text,
 * which may sit in a staff-only field while the link is public). A record
 * whose text no longer holds the name it was grouped by is left as it is.
 */
export async function linkGroup(
  siteId: string,
  records: readonly GroupRecord[],
  field: FieldDefinition,
  textField: string,
  authority: { readonly recordId: string; readonly title: string },
): Promise<LinkOutcome> {
  let saved = 0;
  let proposed = 0;
  let skipped = 0;
  let changedSince = 0;
  const failed: { title: string; problem: string }[] = [];
  for (const r of records) {
    const base = `/api/records/${encodeURIComponent(r.recordId)}`;
    try {
      const reply = await api<ReadRecordReply>(base, { site: siteId });
      if (!reply.can.edit) {
        failed.push({
          title: r.title,
          problem: t("admin.authorities.link_names.you_may_not_edit_this_record"),
        });
        continue;
      }
      if (!stillNamed(reply.record, textField, r.name)) {
        changedSince += 1;
        continue;
      }
      const changed = withLink(reply.record, field, authority.recordId, authority.title);
      if (changed === "same") continue;
      if (changed === "elsewhere") {
        skipped += 1;
        continue;
      }
      try {
        await api(base, {
          method: "PUT",
          body: { record: changed },
          ifMatch: reply.version,
          site: siteId,
        });
        saved += 1;
      } catch (error) {
        // The approval step holds this published record's changes (D-140).
        if (error instanceof ApiError && error.code === "review_required") {
          await proposeChange(
            siteId,
            r.recordId,
            changed,
            reply.version,
            "Linked a name typed as text to its authority (Link typed names).",
          );
          proposed += 1;
        } else {
          throw error;
        }
      }
    } catch (error) {
      failed.push({ title: r.title, problem: problemText(error) });
    }
  }
  return { saved, proposed, skipped, changedSince, failed };
}

/** The site's template for new people: the agent record type's, else ISAAR-CPF's, else the first for agents. */
export function agentTemplateOf(
  templates: readonly { readonly key: string; readonly template: FieldTemplate }[],
  types: readonly { readonly kind: string; readonly defaultTemplateKey: string }[],
): FieldTemplate | undefined {
  const forAgents = templates.filter((x) => x.template.appliesTo.includes("agent"));
  const typed = types.find((x) => x.kind === "agent");
  return (
    forAgents.find((x) => x.key === typed?.defaultTemplateKey)?.template ??
    forAgents.find((x) => x.key === "isaar-cpf-agent")?.template ??
    forAgents[0]?.template
  );
}

/** People, families and organizations of a similar name already here: Add a person's check (S-476). */
export async function similarAgents(
  siteId: string,
  name: string,
): Promise<readonly { readonly recordId: string; readonly title: string }[]> {
  const query = new URLSearchParams({ kind: "agent", q: name.slice(0, 200), limit: "10" });
  const reply = await api<{ authorities: readonly { recordId: string; title: string }[] }>(
    `/api/authorities?${query.toString()}`,
    { site: siteId },
  );
  return reply.authorities;
}

/** Saves a new agent record named `name` with the site's agent template; returns it. */
export async function addAgent(
  siteId: string,
  template: FieldTemplate,
  name: string,
  agentType: string,
): Promise<{ readonly recordId: string; readonly title: string }> {
  const draft = { ...newDraft("agent", template), title: name, agentType };
  const saved = await api<{ record: { id: string; title: string } }>("/api/records", {
    method: "POST",
    body: { record: smartRecord(recordDraft(draft, template), template, undefined) },
    site: siteId,
  });
  return { recordId: saved.record.id, title: saved.record.title };
}

const AGENT_TYPES = ["person", "family", "organization"] as const;

function outcomeText(o: LinkOutcome): string {
  const parts: string[] = [];
  if (o.saved > 0) parts.push(t("admin.authorities.link_names.saved_saved", { saved: o.saved }));
  if (o.proposed > 0)
    parts.push(
      t("admin.authorities.link_names.proposed_sent_for_review", { proposed: o.proposed }),
    );
  if (o.skipped > 0)
    parts.push(
      t("admin.authorities.link_names.skipped_left_as_they_were_they", { skipped: o.skipped }),
    );
  if (o.changedSince > 0) {
    parts.push(
      t("admin.authorities.link_names.changed_since_left_as_they_were", {
        changedSince: o.changedSince,
      }),
    );
  }
  if (o.failed.length > 0)
    parts.push(
      t("admin.authorities.link_names.failed_number_not_saved", { failed: o.failed.length }),
    );
  return parts.length === 0
    ? t("admin.authorities.link_names.nothing_needed_changing")
    : `${parts.join(", ")}.`;
}

function GroupCard(props: {
  readonly siteId: string;
  readonly group: NameGroup;
  readonly field: FieldDefinition;
  readonly textField: string;
  readonly linkKinds: readonly string[];
  /** The template a new person is made with; undefined when the field links no agents. */
  readonly agentTemplate?: FieldTemplate | undefined;
  readonly onDone: (outcome: LinkOutcome, name: string) => void;
}) {
  const { group } = props;
  const [choice, setChoice] = useState(group.suggestions[0]?.recordId ?? "");
  const [typed, setTyped] = useState("");
  const [newName, setNewName] = useState(group.names[0]?.name ?? "");
  const [agentType, setAgentType] = useState<string>("person");
  const [similar, setSimilar] = useState<
    readonly { readonly recordId: string; readonly title: string }[] | undefined
  >(undefined);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<LinkOutcome | undefined>(undefined);
  const making = choice === "new" && props.agentTemplate !== undefined;
  const target = choice === "other" ? typed.trim() : choice;
  const valid = making ? newName.trim() !== "" : isRecordId(target);
  return (
    <section className={styles.panel} aria-label={group.names[0]?.name ?? group.key}>
      <h2>{group.names[0]?.name ?? group.key}</h2>
      <p className={styles.meta}>
        {t("admin.authorities.link_names.typed_as_names_on_n_records", {
          names: group.names.map((n) => `“${n.name}” (${String(n.records)})`).join(", "),
          recordCount: group.recordCount,
          what:
            group.recordCount > group.records.length
              ? `; ${t("admin.authorities.link_names.the_first_records_number_are_linked", { records: group.records.length })}`
              : "",
        })}
      </p>
      <ul>
        {group.records.slice(0, 5).map((r) => {
          const href = recordPath(props.siteId, r.recordId);
          return (
            <li key={r.recordId}>
              {href === undefined ? r.title : <TextLink href={href}>{r.title}</TextLink>}
            </li>
          );
        })}
        {group.records.length > 5 ? (
          <li>
            {t("admin.authorities.link_names.and_records_number_more", {
              records: group.records.length - 5,
            })}
          </li>
        ) : null}
      </ul>
      <Choice
        label={t("admin.authorities.link_names.link_them_to")}
        value={choice}
        onChange={setChoice}
        options={[
          ...group.suggestions.map((s) => ({ id: s.recordId, label: s.title })),
          { id: "other", label: t("admin.authorities.link_names.another_record_paste_its_id") },
          ...(props.agentTemplate === undefined
            ? []
            : [{ id: "new", label: t("admin.authorities.link_names.new_agent") }]),
          ...(group.suggestions.length === 0
            ? [{ id: "", label: t("admin.authorities.link_names.choose") }]
            : []),
        ]}
      />
      {making ? (
        <>
          <Choice
            label={t("admin.authorities.link_names.new_agent_type")}
            value={agentType}
            onChange={setAgentType}
            options={AGENT_TYPES.map((id) => ({
              id,
              label: t(`admin.authorities.link_names.agent_type.${id}`),
            }))}
          />
          <TextInput
            label={t("admin.authorities.link_names.new_agent_name")}
            help={t("admin.authorities.link_names.new_agent_name_help")}
            value={newName}
            onChange={(v) => {
              setNewName(v);
              setSimilar(undefined);
            }}
            maxLength={500}
          />
          {similar === undefined || similar.length === 0 ? null : (
            <Note tone="amber">
              {t("admin.authorities.link_names.similar_found")}
              <ul>
                {similar.map((a) => (
                  <li key={a.recordId}>
                    <TextLink href={`/sites/${props.siteId}/authorities/${a.recordId}`}>
                      {a.title}
                    </TextLink>
                  </li>
                ))}
              </ul>
            </Note>
          )}
        </>
      ) : null}
      {choice === "other" ? (
        <TextInput
          label={t("admin.authorities.link_names.the_record_s_id")}
          help={t("admin.authorities.link_names.open_the_authority_and_copy")}
          value={typed}
          onChange={setTyped}
        />
      ) : null}
      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={!valid || busy}
          onPress={() => {
            setBusy(true);
            setOutcome(undefined);
            const template = props.agentTemplate;
            if (making && template !== undefined) {
              // Add a person's check first: once a similar name is shown, the next press adds it.
              const name = newName.trim();
              const checked =
                similar === undefined
                  ? similarAgents(props.siteId, name)
                  : Promise.resolve<readonly { recordId: string; title: string }[]>([]);
              void checked
                .then(async (found) => {
                  if (found.length > 0) {
                    setSimilar(found);
                    return;
                  }
                  const made = await addAgent(props.siteId, template, name, agentType);
                  const o = await linkGroup(
                    props.siteId,
                    group.records,
                    props.field,
                    props.textField,
                    made,
                  );
                  // They are here now: what couldn't be linked is tried again
                  // with them, never with a second one of the same name (S-1965).
                  setChoice("other");
                  setTyped(made.recordId);
                  setSimilar(undefined);
                  setOutcome(o);
                  props.onDone(o, made.title);
                })
                .catch((error: unknown) => {
                  setOutcome({
                    saved: 0,
                    proposed: 0,
                    skipped: 0,
                    changedSince: 0,
                    failed: [{ title: name, problem: problemText(error) }],
                  });
                })
                .finally(() => {
                  setBusy(false);
                });
              return;
            }
            const suggested = group.suggestions.find((x) => x.recordId === target);
            // A pasted ID: its own name, as the record routes give it to this person,
            // and its kind checked once here rather than refused for every record (S-276).
            const authority =
              suggested === undefined
                ? api<ReadRecordReply>(`/api/records/${encodeURIComponent(target)}`, {
                    site: props.siteId,
                  }).then((reply) => {
                    if (!props.linkKinds.includes(reply.record.kind)) {
                      throw new WrongKind(
                        t("admin.authorities.link_names.title_is_kind_this_field_links", {
                          title: reply.record.title,
                          kind: kindWords(reply.record.kind),
                          linkKinds: new Intl.ListFormat(adminLanguage(), {
                            type: "disjunction",
                          }).format(props.linkKinds.map(kindWords)),
                        }),
                      );
                    }
                    return { recordId: target, title: reply.record.title };
                  })
                : Promise.resolve(suggested);
            void authority
              .then((a) => linkGroup(props.siteId, group.records, props.field, props.textField, a))
              .then(
                (o) => {
                  setOutcome(o);
                  props.onDone(o, group.names[0]?.name ?? group.key);
                },
                (error: unknown) => {
                  setOutcome({
                    saved: 0,
                    proposed: 0,
                    skipped: 0,
                    changedSince: 0,
                    failed: [
                      {
                        title: t("admin.authorities.link_names.the_record_to_link_to"),
                        problem: error instanceof WrongKind ? error.message : problemText(error),
                      },
                    ],
                  });
                },
              )
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          {busy
            ? t("admin.authorities.link_names.linking")
            : making && similar !== undefined && similar.length > 0
              ? t("admin.authorities.link_names.add_anyway", { name: newName.trim() })
              : t("admin.authorities.link_names.link_these_n_records", {
                  count: group.records.length,
                })}
        </Button>
      </div>
      {outcome === undefined ? null : (
        <div role="status">
          <Note tone={outcome.failed.length > 0 ? "amber" : "green"}>{outcomeText(outcome)}</Note>
          {outcome.failed.length === 0 ? null : (
            <ul>
              {outcome.failed.map((f, i) => (
                <li key={String(i)}>
                  {f.title}: {f.problem}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** Records left out because a change of theirs is waiting for review (S-276). */
function WaitingNote(props: { readonly count: number }) {
  if (props.count === 0) return null;
  return (
    <Note tone="amber">
      {t("admin.authorities.link_names.n_records_with_a_name_to", { count: props.count })}
    </Note>
  );
}

/** The groups' query string: what is chosen, never in the page's address. */
function groupsQuery(template: string, text: string, linkField: string, after: string | undefined) {
  const query = new URLSearchParams();
  query.set("template", template);
  query.set("text", text);
  query.set("link", linkField);
  query.set("limit", "20");
  if (after !== undefined) query.set("after", after);
  return query.toString();
}

export function LinkNames(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const templates = useTemplates(siteId);
  const recordTypes = useRecordTypes(siteId);
  const queries = useQueryClient();
  const [templateKey, setTemplateKey] = useState("");
  const [textField, setTextField] = useState("");
  const [linkField, setLinkField] = useState("");
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const template = templates.data?.find((t) => t.key === templateKey);
  const fields = template?.template.fields ?? [];
  const textFields = fields.filter((f) => f.kind === "text");
  const linkFields = fields.filter((f) => f.kind === "record_link");
  const linkDef = linkFields.find((f) => f.key === linkField);
  const ready =
    template !== undefined && textFields.some((f) => f.key === textField) && linkDef !== undefined;
  const after = pages.at(-1);
  const groups = useQuery({
    queryKey: ["name-groups", siteId, templateKey, textField, linkField, after],
    queryFn: () =>
      api<NameGroupsReply>(
        `/api/name-groups?${groupsQuery(templateKey, textField, linkField, after)}`,
        { site: siteId },
      ),
    enabled: ready,
  });
  // What the last linking did, kept here: a group with nothing left to link
  // goes from the list, and took its answer with it (S-1965).
  const [last, setLast] = useState<{ readonly name: string; readonly outcome: LinkOutcome }>();
  const reset = () => {
    setPages([undefined]);
    setLast(undefined);
  };

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("admin.authorities.link_names.link_typed_names")}</h1>
          <p className={styles.lead}>
            {t("admin.authorities.link_names.names_typed_as_plain_text_on", {
              siteName: props.siteName,
            })}
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href={`/sites/${siteId}/authorities`}>
            {t("admin.authorities.link_names.back_to_authorities")}
          </TextLink>
        </div>
      </div>

      <div className={styles.filters}>
        <Choice
          label={t("admin.authorities.link_names.template")}
          value={templateKey}
          onChange={(v) => {
            setTemplateKey(v);
            setTextField("");
            setLinkField("");
            reset();
          }}
          options={[
            { id: "", label: t("admin.authorities.link_names.choose") },
            ...(templates.data ?? []).map((t) => ({ id: t.key, label: t.template.label })),
          ]}
        />
        <Choice
          label={t("admin.authorities.link_names.names_typed_in")}
          value={textField}
          isDisabled={template === undefined}
          onChange={(v) => {
            setTextField(v);
            reset();
          }}
          options={[
            { id: "", label: t("admin.authorities.link_names.choose") },
            ...textFields.map((f) => ({ id: f.key, label: f.label })),
          ]}
        />
        <Choice
          label={t("admin.authorities.link_names.link_them_in")}
          value={linkField}
          isDisabled={template === undefined}
          onChange={(v) => {
            setLinkField(v);
            reset();
          }}
          options={[
            { id: "", label: t("admin.authorities.link_names.choose") },
            ...linkFields.map((f) => ({ id: f.key, label: f.label })),
          ]}
        />
      </div>

      {template !== undefined && linkFields.length === 0 ? (
        <Note tone="amber">{t("admin.authorities.link_names.this_template_has_no_link")}</Note>
      ) : null}

      <div aria-live="polite">
        {last === undefined ? null : (
          <Note tone={last.outcome.failed.length > 0 ? "amber" : "green"}>
            {t("admin.authorities.link_names.last_linked", {
              name: last.name,
              outcome: outcomeText(last.outcome),
            })}
          </Note>
        )}
      </div>

      {!ready ? (
        <p>{t("admin.authorities.link_names.choose_a_template_the_field")}</p>
      ) : groups.isPending ? (
        <p role="status">{t("admin.authorities.link_names.loading_names")}</p>
      ) : groups.isError ? (
        <Note tone="amber" alert>
          {t("admin.authorities.link_names.the_names_couldn_t_be_loaded", {
            problem: problemText(groups.error),
          })}
        </Note>
      ) : groups.data.groups.length === 0 ? (
        <>
          <p>{t("admin.authorities.link_names.no_names_left_to_link")}</p>
          <WaitingNote count={groups.data.waitingForReview ?? 0} />
        </>
      ) : (
        <>
          <WaitingNote count={groups.data.waitingForReview ?? 0} />
          {groups.data.truncated ? (
            <Note tone="amber">
              {t("admin.authorities.link_names.this_template_has_more_records")}
            </Note>
          ) : null}
          {groups.data.groups.map((g) => (
            <GroupCard
              key={`${templateKey}\u0000${textField}\u0000${linkField}\u0000${g.key}`}
              siteId={siteId}
              group={g}
              field={linkDef}
              textField={textField}
              linkKinds={groups.data.linkKinds}
              agentTemplate={
                groups.data.linkKinds.includes("agent")
                  ? agentTemplateOf(templates.data ?? [], recordTypes.data ?? [])
                  : undefined
              }
              onDone={(outcome, name) => {
                setLast({ name, outcome });
                void queries.invalidateQueries({ queryKey: ["authorities", siteId] });
                void queries.invalidateQueries({ queryKey: ["name-groups", siteId] });
              }}
            />
          ))}
          <nav className={styles.pager} aria-label={t("admin.authorities.link_names.pages")}>
            <Button
              variant="secondary"
              isDisabled={pages.length <= 1}
              onPress={() => {
                setPages(pages.slice(0, -1));
              }}
            >
              {t("admin.authorities.link_names.previous_page")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                void groups.refetch();
              }}
            >
              {t("admin.authorities.link_names.look_again")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={groups.data.next === null}
              onPress={() => {
                const next = groups.data.next;
                if (next !== null) setPages([...pages, next]);
              }}
            >
              {t("admin.authorities.link_names.next_page")}
            </Button>
          </nav>
        </>
      )}
    </>
  );
}
