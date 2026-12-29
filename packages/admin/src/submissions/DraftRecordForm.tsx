/**
 * "Make a draft record" on a public submission's card (T-165b, D-505), as
 * Omeka's Collecting module does: the site's manager chooses the kind, the
 * template, the title (left empty, the server takes the first line of what
 * was offered or asked) and which answer goes in which of the template's
 * text, long text, email and phone fields. The submitter's name, email
 * address and phone number are offered only for the template's staff-only
 * fields: they never go into a public one (the server refuses that too).
 * The record is made as a draft, never published: the usual review
 * follows. The card links to the records already made from it.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import type { TemplateSummary } from "../records/model";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";

const KINDS = ["object", "archival_unit", "event"] as const;
const LEVELS = ["fonds", "series", "collection", "file", "item"] as const;
/** The field kinds an answer may go into (the server's list). */
const ANSWER_KINDS: ReadonlySet<string> = new Set(["text", "long_text", "email", "phone"]);
/** The answers that say who sent it: only into a staff-only field. */
const CONTACT = new Set(["name", "email", "phone"]);

interface MadeRecord {
  readonly recordId: string;
  readonly madeAt: string;
}

export const submissionRecordsKey = (siteId: string, submissionId: string) =>
  ["site", siteId, "submissions", submissionId, "records"] as const;

export function DraftRecordForm(props: {
  readonly siteId: string;
  readonly submissionId: string;
  readonly answers: Readonly<Record<string, string>>;
  /** Whether records were made from it already: only then are they asked for (S-1756). */
  readonly hasRecords?: boolean;
  /** The answers' labels, as the card shows them. */
  readonly labelOf: (key: string) => string;
}) {
  const { siteId, submissionId, answers } = props;
  const base = `/api/sites/${encodeURIComponent(siteId)}/submissions/${encodeURIComponent(submissionId)}`;
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const [madeHere, setMadeHere] = useState(false);
  const made = useQuery({
    queryKey: submissionRecordsKey(siteId, submissionId),
    queryFn: async () =>
      (await api<{ records: MadeRecord[] }>(`${base}/records`, { site: siteId })).records,
    enabled: props.hasRecords !== false || madeHere,
    retry: false,
  });
  const templates = useQuery({
    queryKey: ["site", siteId, "draft-templates"],
    queryFn: async () =>
      (await api<{ templates: TemplateSummary[] }>("/api/templates", { site: siteId })).templates,
    enabled: open,
    staleTime: 60_000,
  });
  const [kind, setKind] = useState<(typeof KINDS)[number]>("object");
  const [level, setLevel] = useState<(typeof LEVELS)[number]>("item");
  const [templateKey, setTemplateKey] = useState("");
  const [title, setTitle] = useState("");
  const [fields, setFields] = useState<Readonly<Record<string, string>>>({});
  const [done, setDone] = useState<string>();
  const choices = (templates.data ?? []).filter((x) => x.template.appliesTo.includes(kind));
  const template = choices.find((x) => x.key === templateKey)?.template;
  const targets = (template?.fields ?? []).filter((f) => ANSWER_KINDS.has(f.kind));
  const make = useMutation({
    mutationFn: () =>
      api<{ recordId: string; version: number }>(`${base}/draft-record`, {
        method: "POST",
        body: {
          kind,
          ...(kind === "archival_unit" ? { level } : {}),
          templateKey,
          ...(title.trim() === "" ? {} : { title: title.trim() }),
          fields: Object.fromEntries(Object.entries(fields).filter(([, answer]) => answer !== "")),
        },
        site: siteId,
      }),
    onSuccess: async () => {
      setMadeHere(true);
      await queries.invalidateQueries({ queryKey: submissionRecordsKey(siteId, submissionId) });
      setDone(t("submissions.draft.made"));
      setOpen(false);
      setTitle("");
      setFields({});
    },
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setDone(undefined);
    make.mutate();
  }

  const list = made.data ?? [];
  return (
    <div>
      {list.length === 0 ? null : (
        <p className={records.meta}>
          {t("submissions.draft.records")}{" "}
          {list.map((r, i) => (
            <span key={r.recordId}>
              {i === 0 ? "" : ", "}
              <Link
                to={`/sites/${encodeURIComponent(siteId)}/records/${encodeURIComponent(r.recordId)}`}
              >
                {t("submissions.draft.record_n", { n: String(i + 1) })}
              </Link>
            </span>
          ))}
        </p>
      )}
      {done === undefined ? null : (
        <div aria-live="polite">
          <Note tone="green">{done}</Note>
        </div>
      )}
      {!open ? (
        <Button
          variant="secondary"
          onPress={() => {
            setDone(undefined);
            setOpen(true);
          }}
        >
          {t("submissions.draft.open")}
        </Button>
      ) : (
        <form onSubmit={submit} aria-label={t("submissions.draft.title")}>
          <p className={records.meta}>{t("submissions.draft.help")}</p>
          <label className={records.meta}>
            {t("submissions.draft.kind")}{" "}
            <select
              name="draft-kind"
              value={kind}
              onChange={(event) => {
                setKind(event.currentTarget.value as (typeof KINDS)[number]);
                setTemplateKey("");
                setFields({});
              }}
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`submissions.draft.kind.${k}`)}
                </option>
              ))}
            </select>
          </label>{" "}
          {kind === "archival_unit" ? (
            <label className={records.meta}>
              {t("submissions.draft.level")}{" "}
              <select
                name="draft-level"
                value={level}
                onChange={(event) => {
                  setLevel(event.currentTarget.value as (typeof LEVELS)[number]);
                }}
              >
                {LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {t(`submissions.draft.level.${l}`)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}{" "}
          <label className={records.meta}>
            {t("submissions.draft.template")}{" "}
            <select
              name="draft-template"
              value={templateKey}
              onChange={(event) => {
                setTemplateKey(event.currentTarget.value);
                setFields({});
              }}
            >
              <option value="">{t("submissions.draft.template_choose")}</option>
              {choices.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.template.label}
                </option>
              ))}
            </select>
          </label>
          <Field
            label={t("submissions.draft.record_title")}
            name="draft-title"
            value={title}
            onChange={setTitle}
            maxLength={500}
            help={t("submissions.draft.record_title_help")}
          />
          {template === undefined ? null : targets.length === 0 ? (
            <p className={records.meta}>{t("submissions.draft.no_fields")}</p>
          ) : (
            <fieldset className={records.fieldset}>
              <legend className={records.legend}>{t("submissions.draft.fields")}</legend>
              {targets.map((f) => (
                <label key={f.key} className={records.meta}>
                  {f.label}
                  {f.visibility === "staff" ? ` (${t("submissions.draft.staff_only")})` : ""}{" "}
                  <select
                    name={`draft-field-${f.key}`}
                    value={fields[f.key] ?? ""}
                    onChange={(event) => {
                      setFields({ ...fields, [f.key]: event.currentTarget.value });
                    }}
                  >
                    <option value="">{t("submissions.draft.nothing")}</option>
                    {Object.keys(answers)
                      .filter((a) => f.visibility === "staff" || !CONTACT.has(a))
                      .map((a) => (
                        <option key={a} value={a}>
                          {props.labelOf(a)}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
            </fieldset>
          )}
          <Problems error={make.error} />
          <div className={records.actions}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={make.isPending || templateKey === ""}
            >
              {t("submissions.draft.make")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setOpen(false);
              }}
            >
              {t("submissions.draft.cancel")}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
