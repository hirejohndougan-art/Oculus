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
 *   why when it refuses.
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
  LEVELS_ORDER,
  collectionsUrl,
  isLevel,
  levelName,
  nextLevel,
  partLevels,
  type CollectionListReply,
  type Level,
} from "./queries";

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
      return "Someone else changed this unit a moment ago. Try again: it will move as it is now.";
    }
  }
  return problemText(error);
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
    parent === undefined ? LEVELS_ORDER : parentLevel === undefined ? [] : partLevels(parentLevel);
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
  const heading = parent === undefined ? "New collection" : `Add a part to ${parent.title}`;

  async function save() {
    if (title.trim() === "") {
      setTitleError("Give it a title.");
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
        await navigate(path, { state: { notice: "Saved as a draft. Describe it here." } });
      }
    } catch (error) {
      setProblem(issuesText(error));
      setBusy(false);
    }
  }

  return (
    <Panel title={heading} busy={busy} onCancel={props.onCancel} onSubmit={() => void save()}>
      {templates.isPending ? (
        <p role="status">Loading…</p>
      ) : templates.isError ? (
        <Note tone="amber" alert>
          The templates couldn't be loaded. {problemText(templates.error)}
        </Note>
      ) : unitTemplates.length === 0 ? (
        <Note tone="amber">
          There is no template for archival descriptions yet. A system manager adds templates.
        </Note>
      ) : allowed.length === 0 ? (
        <Note tone="blue">An item holds nothing: add parts to a file, series or collection.</Note>
      ) : (
        <>
          <TextInput
            label="Title (required)"
            value={title}
            onChange={setTitle}
            name="title"
            isRequired
            {...(titleError === undefined ? {} : { errors: [titleError] })}
          />
          <Choice
            label="Level"
            value={level}
            help={
              parent === undefined
                ? "A collection, or a fonds for everything from one source. Series, files and items go inside."
                : `What this part is inside ${levelName(parent.level).toLowerCase()} "${parent.title}".`
            }
            onChange={setLevel}
            options={allowed.map((l) => ({ id: l, label: levelName(l) }))}
          />
          {unitTemplates.length > 1 ? (
            <Choice
              label="Template"
              value={chosen?.key ?? ""}
              help="The fields the description has."
              onChange={setTemplateKey}
              options={unitTemplates.map((t) => ({ id: t.key, label: t.template.label }))}
            />
          ) : null}
          <p className={styles.meta}>
            It is saved as a draft and opens in the record editor, where you describe it.
          </p>
        </>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          Not saved. {problem}
        </Note>
      )}
      <div className={styles.actions}>
        <Button
          variant="primary"
          type="submit"
          isDisabled={busy || chosen === undefined || allowed.length === 0}
        >
          {parent === undefined ? "Make the collection" : "Make the part"}
        </Button>
        <Button variant="secondary" isDisabled={busy} onPress={props.onCancel}>
          Cancel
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
    queryKey: ["collections", siteId, "targets", asked],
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

  async function move() {
    if (target === "") {
      setProblem("Choose where it goes.");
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
        setProblem("Your role here doesn't include changing this unit.");
        setBusy(false);
        return;
      }
      const record: Record<string, unknown> = Object.fromEntries(
        Object.entries(read.record).filter(([key]) => key !== "parentId"),
      );
      if (target !== TOP) record.parentId = target;
      await api(`/api/records/${encodeURIComponent(unit.recordId)}`, {
        method: "PUT",
        body: { record },
        ifMatch: read.version,
        site: siteId,
      });
      await refreshLists(queries, siteId);
      await queries.invalidateQueries({ queryKey: recordKey(unit.recordId) });
      props.onMoved(
        target === TOP
          ? `Moved "${unit.title}" to the top level.`
          : `Moved "${unit.title}" into "${targetTitle ?? "the unit chosen"}".`,
      );
    } catch (error) {
      setProblem(issuesText(error));
      setBusy(false);
    }
  }

  return (
    <Panel
      title={`Move ${unit.title}`}
      busy={busy}
      onCancel={props.onCancel}
      onSubmit={() => void move()}
    >
      <p className={styles.meta}>
        Choose the unit it goes in, or the top level. Everything filed in it moves with it.
      </p>
      <div className={styles.search}>
        <TextInput
          className={styles.searchField}
          label="Find a unit by title"
          value={words}
          onChange={setWords}
          name="q"
        />
        <Button
          variant="dark"
          onPress={() => {
            setAsked(words.trim());
            setTarget("");
          }}
        >
          Find
        </Button>
      </div>
      <div aria-live="polite" aria-busy={found.isFetching}>
        {found.isPending ? (
          <p role="status">Finding units…</p>
        ) : found.isError ? (
          <Note tone="amber" alert>
            The units couldn't be loaded. {problemText(found.error)}
          </Note>
        ) : (
          <RadioGroup className={choice.group} value={target} onChange={setTarget}>
            <Label className={choice.label}>Where it goes</Label>
            {unit.parentId === null ? null : (
              <RadioField value={TOP}>
                <RadioButton className={choice.choice}>
                  <span className={choice.dot} aria-hidden="true" />
                  The top level (filed in nothing)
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
                {asked === "" ? "No other units here yet." : "No unit matches. Try other words."}
              </p>
            ) : null}
            {found.data.next === null ? null : (
              <p className={styles.meta}>More units match: type more of the title.</p>
            )}
          </RadioGroup>
        )}
      </div>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          Not moved. {problem}
        </Note>
      )}
      <div className={styles.actions}>
        <Button variant="primary" type="submit" isDisabled={busy}>
          Move it
        </Button>
        <Button variant="secondary" isDisabled={busy} onPress={props.onCancel}>
          Cancel
        </Button>
      </div>
    </Panel>
  );
}
