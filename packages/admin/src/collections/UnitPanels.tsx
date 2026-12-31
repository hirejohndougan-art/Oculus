/**
 * The Collections screen's two forms (S-310, D-341), shown in the page, not
 * as modals (as ConfirmPanel: the rest of the page keeps its landmarks):
 *
 * - **New collection / Add a part:** a title, the level (a new collection
 *   starts at "collection"; a part at the level below its unit, any level
 *   the arrangement rules allow there) and the template when there is more
 *   than one. Saved through the ordinary `POST /api/records` as a draft,
 *   then opened in the record editor.
 * - **Move:** find the unit to file it under (every unit but items, by
 *   words of the title) or choose "the top level". The record is read
 *   again and saved through the ordinary `PUT /api/records/:id` with only
 *   its `parentId` changed, at the version just read, so the service makes
 *   every check a save makes (D-007, D-019, D-072, D-074, D-140) and says
 *   why when it refuses. While the organization reviews changes of
 *   published records, a published unit's move is proposed for review
 *   instead (`POST /api/records/:id/proposals`), as the editor does.
 *
 * Focus moves to a form's heading when it opens; Escape closes it (not
 * while it is saving).
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Label, RadioButton, RadioField, RadioGroup } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import choice from "../components/OrganizationPicker.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath, type RecordAbilities, type StoredRecord } from "../records/model";
import { recordKey, useTemplates } from "../records/queries";
import styles from "../records/Records.module.css";
import {
  collectionsUrl,
  isLevel,
  levelName,
  nextLevel,
  partLevels,
  type CollectionListReply,
  type Level,
} from "./queries";
import { t } from "../i18n";

/** What a new collection may be: the levels the arrangement rules put at the top (D-007). */
const TOP_LEVELS: readonly Level[] = ["collection", "fonds"];

/** The unit a form acts on. */
export interface UnitRef {
  readonly recordId: string;
  readonly title: string;
  readonly level: string;
}

/** The service's own words for a refusal, or the usual words for anything else. */
export function issuesText(error: unknown): string {
  if (error instanceof ApiError) {
    const issues = error.body.issues;
    if (Array.isArray(issues)) {
      const words = issues
        .map((i) =>
          typeof i === "object" && i !== null ? (i as { message?: unknown }).message : null,
        )
        .filter((m): m is string => typeof m === "string");
      if (words.length > 0) return words.join(" ");
    }
    if (error.status === 412) {
      return t("admin.collections.unit_panels.someone_else_changed_this_unit_a");
    }
  }
  return problemText(error);
}

/** Whether a refusal names `code` among its issues. */
function hasIssue(error: ApiError, code: string): boolean {
  const issues = error.body.issues;
  return (
    Array.isArray(issues) &&
    issues.some(
      (i) => typeof i === "object" && i !== null && (i as { code?: unknown }).code === code,
    )
  );
}

function Panel(props: {
  readonly title: string;
  readonly busy: boolean;
  readonly onCancel: () => void;
  readonly onSubmit: () => void;
  readonly children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <form
      ref={ref}
      tabIndex={-1}
      className={styles.panel}
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !props.busy) props.onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (!props.busy) props.onSubmit();
      }}
    >
      <h2 id={id} className={styles.sectionTitle}>
        {props.title}
      </h2>
      {props.children}
    </form>
  );
}

/** Forget every list and tree of the site, so they read again after a change. */
async function refreshLists(
  queries: ReturnType<typeof useQueryClient>,
  siteId: string,
): Promise<void> {
  await Promise.all([
    queries.invalidateQueries({ queryKey: ["collections", siteId] }),
    queries.invalidateQueries({ queryKey: ["collection-parts", siteId] }),
    queries.invalidateQueries({ queryKey: ["collection-targets", siteId] }),
    queries.invalidateQueries({ queryKey: ["items", siteId] }),
  ]);
}

/**
 * "New collection" (no `parent`) or "Add a part" to `parent`: a draft made
 * and opened in the record editor.
 */
export function NewUnitPanel(props: {
  readonly siteId: string;
  readonly parent?: UnitRef;
  readonly onCancel: () => void;
}) {
  const { siteId, parent } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const templates = useTemplates(siteId);
  const parentLevel = parent !== undefined && isLevel(parent.level) ? parent.level : undefined;
  const allowed: readonly Level[] =
    parent === undefined ? TOP_LEVELS : parentLevel === undefined ? [] : partLevels(parentLevel);
  const [title, setTitle] = useState("");
  const [level, setLevel] = useState<string>(
    parent === undefined
      ? "collection"
      : ((parentLevel === undefined ? undefined : nextLevel(parentLevel)) ?? allowed[0] ?? ""),
  );
  const [templateKey, setTemplateKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [titleError, setTitleError] = useState<string>();

  const unitTemplates = (templates.data ?? []).filter((t) =>
    t.template.appliesTo.includes("archival_unit"),
  );
  const chosen = unitTemplates.find((t) => t.key === templateKey) ?? unitTemplates[0];
  const heading =
    parent === undefined
      ? t("admin.collections.unit_panels.new_collection")
      : t("admin.collections.unit_panels.add_a_part_to_title", { title: parent.title });

  async function save() {
    if (title.trim() === "") {
      setTitleError(t("admin.collections.unit_panels.give_it_a_title"));
      return;
    }
    if (chosen === undefined || !isLevel(level)) return;
    setTitleError(undefined);
    setProblem(undefined);
    setBusy(true);
    try {
      const saved = await api<{ record: { id: string }; version: number }>("/api/records", {
        method: "POST",
        body: {
          record: {
            kind: "archival_unit",
            title: title.trim(),
            level,
            templateKey: chosen.key,
            fields: {},
            ...(parent === undefined ? {} : { parentId: parent.recordId }),
          },
        },
        site: siteId,
      });
      await refreshLists(queries, siteId);
      const path = recordPath(siteId, saved.record.id);
      if (path !== undefined) {
        await navigate(path, {
          state: { notice: t("admin.collections.unit_panels.saved_as_a_draft_describe_it") },
        });
      }
    } catch (error) {
      setProblem(issuesText(error));
      setBusy(false);
    }
  }

  return (
    <Panel title={heading} busy={busy} onCancel={props.onCancel} onSubmit={() => void save()}>
      {templates.isPending ? (
        <p role="status">{t("admin.collections.unit_panels.loading")}</p>
      ) : templates.isError ? (
        <Note tone="amber" alert>
          {t("admin.collections.unit_panels.the_templates_couldn_t_be_loaded", {
            problem: problemText(templates.error),
          })}
        </Note>
      ) : unitTemplates.length === 0 ? (
        <Note tone="amber">{t("admin.collections.unit_panels.there_is_no_template_for")}</Note>
      ) : allowed.length === 0 ? (
        <Note tone="blue">{t("admin.collections.unit_panels.an_item_holds_nothing_add")}</Note>
      ) : (
        <>
          <TextInput
            label={t("admin.collections.unit_panels.title_required")}
            value={title}
            onChange={setTitle}
            name="title"
            isRequired
            {...(titleError === undefined ? {} : { errors: [titleError] })}
          />
          <Choice
            label={t("admin.collections.unit_panels.level")}
            value={level}
            help={
              parent === undefined
                ? t("admin.collections.unit_panels.a_collection_or_a_fonds")
                : t("admin.collections.unit_panels.what_this_part_is_inside_level", {
                    level: levelName(parent.level).toLowerCase(),
                    title: parent.title,
                  })
            }
            onChange={setLevel}
            options={allowed.map((l) => ({ id: l, label: levelName(l) }))}
          />
          {unitTemplates.length > 1 ? (
            <Choice
              label={t("admin.collections.unit_panels.template")}
              value={chosen?.key ?? ""}
              help={t("admin.collections.unit_panels.the_fields_the_description_has")}
              onChange={setTemplateKey}
              options={unitTemplates.map((t) => ({ id: t.key, label: t.template.label }))}
            />
          ) : null}
          <p className={styles.meta}>{t("admin.collections.unit_panels.it_is_saved_as_a")}</p>
        </>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {t("admin.collections.unit_panels.not_saved_problem", { problem })}
        </Note>
      )}
      <div className={styles.actions}>
        <Button
          variant="primary"
          type="submit"
          isDisabled={busy || chosen === undefined || allowed.length === 0}
        >
          {parent === undefined
            ? t("admin.collections.unit_panels.make_the_collection")
            : t("admin.collections.unit_panels.make_the_part")}
        </Button>
        <Button variant="secondary" isDisabled={busy} onPress={props.onCancel}>
          {t("admin.collections.unit_panels.cancel")}
        </Button>
      </div>
    </Panel>
  );
}

const TOP = "__top";

/** "Move": file `unit` under another unit, or at the top level. */
export function MovePanel(props: {
  readonly siteId: string;
  readonly unit: UnitRef & { readonly parentId: string | null };
  readonly onCancel: () => void;
  readonly onMoved: (notice: string) => void;
}) {
  const { siteId, unit } = props;
  const queries = useQueryClient();
  const [words, setWords] = useState("");
  const [asked, setAsked] = useState("");
  const [target, setTarget] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const found = useQuery({
    queryKey: ["collection-targets", siteId, asked],
    queryFn: () =>
      api<CollectionListReply>(collectionsUrl({ q: asked, targets: true, limit: 20 }), {
        site: siteId,
      }),
  });
  // Not itself, and not where it already is.
  const choices = (found.data?.collections ?? []).filter(
    (c) => c.recordId !== unit.recordId && c.recordId !== unit.parentId,
  );
  const targetTitle =
    target === TOP ? undefined : choices.find((c) => c.recordId === target)?.title;

  function find() {
    setAsked(words.trim());
    setTarget("");
  }

  async function move() {
    if (target === "") {
      setProblem(t("admin.collections.unit_panels.choose_where_it_goes"));
      return;
    }
    setProblem(undefined);
    setBusy(true);
    try {
      const read = await api<{ record: StoredRecord; version: number; can: RecordAbilities }>(
        `/api/records/${encodeURIComponent(unit.recordId)}`,
        { site: siteId },
      );
      if (!read.can.edit) {
        setProblem(t("admin.collections.unit_panels.your_role_here_doesn_t_include"));
        setBusy(false);
        return;
      }
      const record: Record<string, unknown> = Object.fromEntries(
        Object.entries(read.record).filter(([key]) => key !== "parentId"),
      );
      if (target !== TOP) record.parentId = target;
      const where =
        target === TOP
          ? t("admin.collections.unit_panels.the_top_level")
          : `"${targetTitle ?? t("admin.collections.unit_panels.the_unit_chosen")}"`;
      const base = `/api/records/${encodeURIComponent(unit.recordId)}`;
      let proposed = false;
      try {
        await api(base, { method: "PUT", body: { record }, ifMatch: read.version, site: siteId });
      } catch (error) {
        // The organization reviews changes of published records (D-140): the
        // same change is proposed for review instead, as the editor does.
        if (!(error instanceof ApiError) || !hasIssue(error, "review_required")) throw error;
        await api(`${base}/proposals`, {
          method: "POST",
          body: { record },
          ifMatch: read.version,
          site: siteId,
        });
        proposed = true;
      }
      await refreshLists(queries, siteId);
      await queries.invalidateQueries({ queryKey: recordKey(unit.recordId) });
      props.onMoved(
        proposed
          ? t("admin.collections.unit_panels.the_move_of_title_to_where", {
              title: unit.title,
              where,
            })
          : target === TOP
            ? t("admin.collections.unit_panels.moved_title_to_the_top_level", { title: unit.title })
            : t("admin.collections.unit_panels.moved_title_into_where", {
                title: unit.title,
                where,
              }),
      );
    } catch (error) {
      setProblem(issuesText(error));
      setBusy(false);
    }
  }

  return (
    <Panel
      title={t("admin.collections.unit_panels.move_title", { title: unit.title })}
      busy={busy}
      onCancel={props.onCancel}
      onSubmit={() => void move()}
    >
      <p className={styles.meta}>{t("admin.collections.unit_panels.choose_the_unit_it_goes")}</p>
      <div
        className={styles.search}
        onKeyDown={(event) => {
          // Enter in the words finds (S-1688): it must never move the unit to the last one chosen.
          if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
          event.preventDefault();
          find();
        }}
      >
        <TextInput
          className={styles.searchField}
          label={t("admin.collections.unit_panels.find_a_unit_by_title")}
          value={words}
          onChange={setWords}
          name="q"
        />
        <Button variant="secondary" onPress={find}>
          {t("admin.collections.unit_panels.find")}
        </Button>
      </div>
      <div aria-busy={found.isFetching}>
        {found.isPending ? (
          <p role="status">{t("admin.collections.unit_panels.finding_units")}</p>
        ) : found.isError ? (
          <Note tone="amber" alert>
            {t("admin.collections.unit_panels.the_units_couldn_t_be_loaded", {
              problem: problemText(found.error),
            })}
          </Note>
        ) : (
          <RadioGroup className={choice.group} value={target} onChange={setTarget}>
            <p className={styles.meta} role="status">
              {asked === ""
                ? t("admin.collections.unit_panels.choices_number_units_to_choose_from", {
                    choices: choices.length,
                  })
                : t("admin.collections.unit_panels.choices_number_units_match", {
                    choices: choices.length,
                  })}
            </p>
            <Label className={choice.label}>
              {t("admin.collections.unit_panels.where_it_goes")}
            </Label>
            {unit.parentId === null ? null : (
              <RadioField value={TOP}>
                <RadioButton className={choice.choice}>
                  <span className={choice.dot} aria-hidden="true" />
                  {t("admin.collections.unit_panels.the_top_level_filed_in_nothing")}
                </RadioButton>
              </RadioField>
            )}
            {choices.map((c) => (
              <RadioField key={c.recordId} value={c.recordId}>
                <RadioButton className={choice.choice}>
                  <span className={choice.dot} aria-hidden="true" />
                  <span>
                    {c.title}
                    <span className={styles.meta}>
                      {" "}
                      · {levelName(c.level)}
                      {c.identifier === null ? "" : ` · ${c.identifier}`}
                    </span>
                  </span>
                </RadioButton>
              </RadioField>
            ))}
            {choices.length === 0 ? (
              <p className={styles.meta}>
                {asked === ""
                  ? t("admin.collections.unit_panels.no_other_units_here_yet")
                  : t("admin.collections.unit_panels.no_unit_matches_try_other")}
              </p>
            ) : null}
            {found.data.next === null ? null : (
              <p className={styles.meta}>
                {t("admin.collections.unit_panels.more_units_match_type_more")}
              </p>
            )}
          </RadioGroup>
        )}
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {t("admin.collections.unit_panels.not_moved_problem", { problem })}
        </Note>
      )}
      <div className={styles.actions}>
        <Button variant="primary" type="submit" isDisabled={busy}>
          {t("admin.collections.unit_panels.move_it")}
        </Button>
        <Button variant="secondary" isDisabled={busy} onPress={props.onCancel}>
          {t("admin.collections.unit_panels.cancel")}
        </Button>
      </div>
    </Panel>
  );
}
