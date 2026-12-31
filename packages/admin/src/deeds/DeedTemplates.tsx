/**
 * Deed of gift templates (T-069e, D-139, D-145): the organization's list,
 * and the builder for one template.
 *
 * The list makes a blank draft or a copy of a starter that ships with
 * Oculus. The builder edits a draft: its title, language and "paper only";
 * sections (title, staff-only, order); and blocks within them, dragged into
 * order (or moved with the Move up and Move down buttons, which do the same
 * from the keyboard), each with its own settings: wording with merge fields
 * (inserted from a list, never typed markup), labels, choices, item list
 * columns, who signs, the accession field an answer fills, and "show only
 * if" an earlier choice was answered a certain way. Saving sends the whole
 * template; the server checks it and keeps every version. What stops
 * approval is the server's list, shown beside the builder, before anyone
 * can approve; approving and retiring ask for a recent sign-in. Nothing
 * here decides who may do what: the server answers.
 *
 * Everything a template says is shown as text, never as markup.
 */
import { useEffect, useState } from "react";
import { useBlocker, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button as AriaButton,
  CheckboxButton,
  CheckboxField,
  GridList,
  GridListItem,
  useDragAndDrop,
} from "react-aria-components";
import { ApiError, api, problemText, serverWords } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { isSessionEnding, useUnsavedChanges } from "../idle/unsaved";
import { useReauthenticated } from "../people/Reauth";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import {
  ANSWER_TYPES,
  BLOCK_LABELS,
  BLOCK_TYPES,
  CHOICE_TYPES,
  ITEM_COLUMNS,
  LINK_TARGETS,
  MERGE_FIELDS,
  SIGNERS,
  STATUS_LABELS,
  TEXT_TYPES,
  blockSummary,
  freshId,
  idsOf,
  moved,
  newBlock,
  problemPlace,
  withoutChoice,
  type BlockType,
  type DeedBlock,
  type DeedSection,
  type DeedTemplate,
  type DeedTemplateSummary,
  type DeedTemplateView,
  type Problem,
  type StarterSummary,
} from "./model";
import { t } from "../i18n";
import { AreaWizards } from "../wizard/AreaWizards";

const LIST_KEY = ["deed-templates"] as const;

/** Changes to an object: a property given as undefined is removed. */
type Edit<T> = { [K in keyof T]?: T[K] | undefined };

function withEdit<T extends object>(base: T, next: Edit<T>): T {
  return Object.fromEntries(
    Object.entries({ ...base, ...next }).filter(([, value]) => value !== undefined),
  ) as T;
}
const viewKey = (id: string) => ["deed-templates", id] as const;

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly onChange: (value: boolean) => void;
  readonly isDisabled?: boolean;
}) {
  return (
    <CheckboxField
      isSelected={props.isSelected}
      onChange={props.onChange}
      isDisabled={props.isDisabled ?? false}
    >
      <CheckboxButton className={settings.check}>
        <span className={settings.box} aria-hidden="true" />
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

function issuesOf(error: unknown): readonly Problem[] {
  if (!(error instanceof ApiError)) return [];
  const issues = error.body.issues;
  return Array.isArray(issues) ? (issues as Problem[]) : [];
}

function ProblemList(props: { readonly title: string; readonly problems: readonly Problem[] }) {
  if (props.problems.length === 0) return null;
  return (
    <section aria-label={props.title}>
      <h3 className={records.sectionTitle}>{props.title}</h3>
      <ul className={records.issues}>
        {props.problems.slice(0, 50).map((p, i) => {
          const place = problemPlace(p.path);
          return <li key={i}>{place === "" ? p.message : `${place}: ${p.message}`}</li>;
        })}
      </ul>
    </section>
  );
}

function blankTemplate(): DeedTemplate {
  return {
    format: "oculus-deed-template",
    formatVersion: 1,
    title: t("admin.deeds.deed_templates.new_deed_of_gift"),
    language: "en",
    sections: [
      {
        id: "section-1",
        title: t("admin.deeds.deed_templates.about_you"),
        blocks: [newBlock("name", "block-1")],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// The list

/** `/deed-templates`: the organization's templates, and making new ones. */
export function DeedTemplateList() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const list = useQuery({
    queryKey: LIST_KEY,
    queryFn: async () =>
      (await api<{ templates: DeedTemplateSummary[] }>("/api/deed-templates")).templates,
  });
  const starters = useQuery({
    queryKey: ["deed-templates", "starters"],
    queryFn: async () =>
      (await api<{ starters: StarterSummary[] }>("/api/deed-templates/starters")).starters,
  });
  const [starter, setStarter] = useState("");
  const create = useMutation({
    mutationFn: (body: unknown) =>
      api<{ template: DeedTemplateView }>("/api/deed-templates", { body }),
    onSuccess: async (made) => {
      await queries.invalidateQueries({ queryKey: LIST_KEY });
      void navigate(`/deed-templates/${made.template.id}`);
    },
  });

  const title = (
    <h1 id="deeds-title" className={records.pageTitle}>
      {t("admin.deeds.deed_templates.deed_of_gift_templates")}
    </h1>
  );
  if (list.error instanceof ApiError && list.error.code === "not_permitted") {
    return (
      <>
        {title}
        <Note tone="amber">{t("admin.deeds.deed_templates.only_system_managers_and_donor")}</Note>
      </>
    );
  }
  return (
    <section className={records.stack} aria-labelledby="deeds-title">
      {title}
      <p className={records.lead}>{t("admin.deeds.deed_templates.the_forms_donors_fill_in")}</p>
      {list.data === undefined ? null : (
        <AreaWizards home="deed-forms" main={{ key: "add-deed-form" }} />
      )}
      <div className={records.panel}>
        <div className={records.actions}>
          <Button
            variant="secondary"
            isDisabled={create.isPending}
            onPress={() => {
              create.mutate({ template: blankTemplate() });
            }}
          >
            {t("admin.deeds.deed_templates.new_blank_template")}
          </Button>
        </div>
        <Choice
          label={t("admin.deeds.deed_templates.or_copy_a_starter")}
          value={starter}
          options={(starters.data ?? []).map((s) => ({ id: s.key, label: s.title }))}
          onChange={setStarter}
          help={starters.data?.find((s) => s.key === starter)?.purpose}
          // An empty list can't open (React Aria), so a click before the starters
          // arrive did nothing at all (S-285): the choice waits for them instead.
          isDisabled={starters.data === undefined}
        />
        <div className={records.actions}>
          <Button
            variant="secondary"
            isDisabled={starter === "" || create.isPending}
            onPress={() => {
              create.mutate({ copyOf: { starter } });
            }}
          >
            {t("admin.deeds.deed_templates.copy_this_starter")}
          </Button>
        </div>
        {create.error === null ? null : (
          <Note tone="amber" alert>
            {serverWords(create.error)}
          </Note>
        )}
      </div>
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{t("admin.deeds.deed_templates.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : list.data.length === 0 ? (
        <p className={records.meta}>{t("admin.deeds.deed_templates.no_templates_yet")}</p>
      ) : (
        <div className={records.tableWrap}>
          <table className={records.table}>
            <thead>
              <tr>
                <th scope="col">{t("admin.deeds.deed_templates.template")}</th>
                <th scope="col">{t("admin.deeds.deed_templates.language")}</th>
                <th scope="col">{t("admin.deeds.deed_templates.status")}</th>
                <th scope="col">{t("admin.deeds.deed_templates.version")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((t) => (
                <tr key={t.id}>
                  <td>
                    <TextLink href={`/deed-templates/${t.id}`}>{t.title}</TextLink>
                  </td>
                  <td>{t.language}</td>
                  <td>{STATUS_LABELS[t.status] ?? t.status}</td>
                  <td>{t.version}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// The builder

/** `/deed-templates/:id`: one template's builder. */
export function DeedTemplateScreen() {
  const { id = "" } = useParams();
  const view = useQuery({
    queryKey: viewKey(id),
    queryFn: async () =>
      (await api<{ template: DeedTemplateView }>(`/api/deed-templates/${encodeURIComponent(id)}`))
        .template,
  });
  if (view.data === undefined) {
    return view.error === null ? (
      <p role="status">{t("admin.deeds.deed_templates.loading")}</p>
    ) : (
      <>
        <h1 className={records.pageTitle}>
          {t("admin.deeds.deed_templates.deed_of_gift_template")}
        </h1>
        <Note tone="amber" alert>
          {view.error instanceof ApiError && view.error.code === "not_found"
            ? t("admin.deeds.deed_templates.there_is_no_such_template")
            : problemText(view.error)}
        </Note>
      </>
    );
  }
  return <Builder key={`${view.data.id}-${String(view.data.version)}`} view={view.data} />;
}

function Builder(props: { readonly view: DeedTemplateView }) {
  const { view } = props;
  const queries = useQueryClient();
  const [draft, setDraft] = useState<DeedTemplate>(view.template);
  const [selected, setSelected] = useState<string>();
  const [edited, setEdited] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [saveIssues, setSaveIssues] = useState<readonly Problem[]>([]);
  const [busy, setBusy] = useState(false);
  const reauth = useReauthenticated(
    t("admin.deeds.deed_templates.to_approve_or_retire_a_template"),
  );
  const readOnly = view.status === "retired";
  // Leaving with unsaved changes asks first, as every other editor does (S-1803).
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      edited && !isSessionEnding() && currentLocation.pathname !== nextLocation.pathname,
  );
  useUnsavedChanges(edited);
  useEffect(() => {
    if (!edited) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [edited]);

  function change(next: DeedTemplate) {
    setDraft(next);
    setEdited(true);
    setProblem(undefined);
    setSaveIssues([]);
  }
  function changeSection(index: number, next: Edit<DeedSection>) {
    change({
      ...draft,
      sections: draft.sections.map((s, i) => (i === index ? withEdit(s, next) : s)),
    });
  }
  function changeBlock(section: number, blockId: string, next: DeedBlock) {
    const s = draft.sections[section];
    if (s === undefined) return;
    changeSection(section, { blocks: s.blocks.map((b) => (b.id === blockId ? next : b)) });
  }

  async function refreshed(template: DeedTemplateView) {
    queries.setQueryData(viewKey(view.id), template);
    await queries.invalidateQueries({ queryKey: LIST_KEY });
  }

  async function save() {
    setBusy(true);
    setProblem(undefined);
    setSaveIssues([]);
    try {
      const saved = await api<{ template: DeedTemplateView }>(
        `/api/deed-templates/${encodeURIComponent(view.id)}`,
        { method: "PUT", body: { template: draft }, ifMatch: view.version },
      );
      setEdited(false);
      await refreshed(saved.template);
    } catch (error) {
      setSaveIssues(issuesOf(error));
      setProblem(
        error instanceof ApiError && error.code === "version_conflict"
          ? t("admin.deeds.deed_templates.someone_else_saved_this_template_since")
          : error instanceof ApiError && error.code === "invalid"
            ? t("admin.deeds.deed_templates.the_template_can_t_be_saved")
            : problemText(error),
      );
    } finally {
      setBusy(false);
    }
  }

  async function status(change: "approve" | "retire") {
    setProblem(undefined);
    setBusy(true);
    try {
      await reauth.run(async () => {
        try {
          const done = await api<{ template: DeedTemplateView }>(
            `/api/deed-templates/${encodeURIComponent(view.id)}/${change}`,
            { body: {}, ifMatch: view.version },
          );
          await refreshed(done.template);
        } catch (error) {
          if (error instanceof ApiError && error.code === "reauthentication_required") throw error;
          setSaveIssues(issuesOf(error));
          setProblem(
            error instanceof ApiError && error.code === "version_conflict"
              ? t("admin.deeds.deed_templates.someone_else_saved_this_template_since")
              : problemText(error),
          );
        }
      });
    } finally {
      setBusy(false);
    }
  }

  const ids = idsOf(draft);
  return (
    <div className={records.layout}>
      <div>
        <ConfirmPanel
          isOpen={blocker.state === "blocked"}
          title={t("admin.settings.template_editor.leave_without_saving")}
          confirmLabel={t("admin.settings.template_editor.leave_and_discard_my_changes")}
          cancelLabel={t("admin.settings.template_editor.stay_on_this_template")}
          danger
          onCancel={() => {
            blocker.reset?.();
          }}
          onConfirm={() => {
            blocker.proceed?.();
          }}
        >
          <p>{t("admin.settings.template_editor.you_have_changes_to_this")}</p>
        </ConfirmPanel>
        <div className={records.header}>
          <div>
            <h1 className={records.pageTitle}>
              {draft.title || t("admin.deeds.deed_templates.untitled_template")}
            </h1>
            <p className={records.meta}>
              {t("admin.deeds.deed_templates.status_version_version_what", {
                status: STATUS_LABELS[view.status] ?? view.status,
                version: view.version,
                what:
                  view.approvedVersion === null
                    ? ""
                    : ` · ${t("admin.deeds.deed_templates.donors_are_sent_version_approved_version", { approvedVersion: view.approvedVersion })}`,
              })}
            </p>
          </div>
          <TextLink href="/deed-templates">
            {t("admin.deeds.deed_templates.all_templates")}
          </TextLink>
        </div>
        {readOnly ? (
          <Note tone="blue">{t("admin.deeds.deed_templates.this_template_is_retired_it")}</Note>
        ) : null}
        <div className={records.panel}>
          <TextInput
            label={t("admin.deeds.deed_templates.title")}
            value={draft.title}
            isReadOnly={readOnly}
            onChange={(title) => {
              change({ ...draft, title });
            }}
          />
          <TextInput
            label={t("admin.deeds.deed_templates.language")}
            help={t("admin.deeds.deed_templates.a_language_tag_such_as")}
            value={draft.language}
            isReadOnly={readOnly}
            onChange={(language) => {
              change({ ...draft, language });
            }}
          />
          <Check
            label={t("admin.deeds.deed_templates.paper_only_no_electronic_signatures")}
            isSelected={draft.paperOnly === true}
            isDisabled={readOnly}
            onChange={(paperOnly) => {
              change(withEdit(draft, { paperOnly: paperOnly ? true : undefined }));
            }}
          />
        </div>
        {draft.sections.map((section, index) => (
          <SectionEditor
            key={section.id}
            template={draft}
            section={section}
            index={index}
            count={draft.sections.length}
            readOnly={readOnly}
            selected={selected}
            onSelect={setSelected}
            onChange={(next) => {
              changeSection(index, next);
            }}
            onChangeBlock={(blockId, next) => {
              changeBlock(index, blockId, next);
            }}
            onRemoveChoice={(blockId, optionId) => {
              change(withoutChoice(draft, blockId, optionId));
            }}
            onMove={(to) => {
              change({ ...draft, sections: moved(draft.sections, index, to) });
            }}
            onRemove={() => {
              change({ ...draft, sections: draft.sections.filter((_, i) => i !== index) });
            }}
            onAddBlock={(type) => {
              const blockId = freshId("block", ids);
              changeSection(index, { blocks: [...section.blocks, newBlock(type, blockId)] });
              setSelected(blockId);
            }}
          />
        ))}
        {readOnly ? null : (
          <div className={records.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                change({
                  ...draft,
                  sections: [
                    ...draft.sections,
                    {
                      id: freshId("section", ids),
                      title: t("admin.deeds.deed_templates.new_section"),
                      blocks: [],
                    },
                  ],
                });
              }}
            >
              {"+ "}
              {t("admin.deeds.deed_templates.add_a_section")}
            </Button>
          </div>
        )}
      </div>
      <aside
        className={records.panel}
        aria-label={t("admin.deeds.deed_templates.saving_and_approval")}
      >
        {readOnly ? null : (
          <div className={records.actions}>
            <Button
              variant="primary"
              isDisabled={busy || !edited}
              onPress={() => {
                void save();
              }}
            >
              {busy
                ? t("admin.deeds.deed_templates.saving")
                : t("admin.deeds.deed_templates.save_draft")}
            </Button>
          </div>
        )}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        <ProblemList title={t("admin.deeds.deed_templates.can_t_be_saved")} problems={saveIssues} />
        {view.status === "retired" ? null : edited ? (
          <p className={records.meta}>{t("admin.deeds.deed_templates.save_the_draft_to_see")}</p>
        ) : view.problems.length > 0 ? (
          <ProblemList
            title={t("admin.deeds.deed_templates.before_it_can_be_approved")}
            problems={view.problems}
          />
        ) : (
          <Note tone="green">{t("admin.deeds.deed_templates.nothing_stops_approval")}</Note>
        )}
        {reauth.form}
        {readOnly ? null : (
          <div className={records.actions}>
            <Button
              variant="secondary"
              isDisabled={busy || edited || view.problems.length > 0}
              onPress={() => {
                void status("approve");
              }}
            >
              {t("admin.deeds.deed_templates.approve_this_version")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy || edited}
              onPress={() => {
                void status("retire");
              }}
            >
              {t("admin.deeds.deed_templates.retire")}
            </Button>
          </div>
        )}
      </aside>
    </div>
  );
}

function SectionEditor(props: {
  readonly template: DeedTemplate;
  readonly section: DeedSection;
  readonly index: number;
  readonly count: number;
  readonly readOnly: boolean;
  readonly selected: string | undefined;
  readonly onSelect: (id: string | undefined) => void;
  readonly onChange: (next: Edit<DeedSection>) => void;
  readonly onChangeBlock: (blockId: string, next: DeedBlock) => void;
  readonly onRemoveChoice: (blockId: string, optionId: string) => void;
  readonly onMove: (to: number) => void;
  readonly onRemove: () => void;
  readonly onAddBlock: (type: BlockType) => void;
}) {
  const { section, index, readOnly } = props;
  const [type, setType] = useState<string>("text");
  const name = section.title || t("admin.deeds.deed_templates.section_index", { index: index + 1 });
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ "text/plain": String(key) })),
    onReorder: (event) => {
      const from = section.blocks.findIndex((b) => event.keys.has(b.id));
      const target = section.blocks.findIndex((b) => b.id === event.target.key);
      if (from < 0 || target < 0) return;
      const to = event.target.dropPosition === "before" ? target : target + 1;
      props.onChange({ blocks: moved(section.blocks, from, from < to ? to - 1 : to) });
    },
    isDisabled: readOnly,
  });
  const block = section.blocks.find((b) => b.id === props.selected);
  return (
    <section className={records.panel} aria-label={name}>
      <div className={settings.fieldHead}>
        <h2 className={records.sectionTitle}>{name}</h2>
        {readOnly ? null : (
          <div className={records.actions}>
            <Button
              variant="link"
              isDisabled={index === 0}
              onPress={() => {
                props.onMove(index - 1);
              }}
            >
              {t("admin.deeds.deed_templates.move_section_up")}
            </Button>
            <Button
              variant="link"
              isDisabled={index === props.count - 1}
              onPress={() => {
                props.onMove(index + 1);
              }}
            >
              {t("admin.deeds.deed_templates.move_section_down")}
            </Button>
            <Button variant="link" onPress={props.onRemove}>
              {t("admin.deeds.deed_templates.remove_section")}
            </Button>
          </div>
        )}
      </div>
      <TextInput
        label={t("admin.deeds.deed_templates.section_title")}
        value={section.title}
        isReadOnly={readOnly}
        onChange={(title) => {
          props.onChange({ title });
        }}
      />
      <Check
        label={t("admin.deeds.deed_templates.staff_only_filled_in_by")}
        isSelected={section.staffOnly === true}
        isDisabled={readOnly}
        onChange={(staffOnly) => {
          props.onChange({ staffOnly: staffOnly ? true : undefined });
        }}
      />
      {section.blocks.length === 0 ? (
        <p className={records.meta}>{t("admin.deeds.deed_templates.no_blocks_yet")}</p>
      ) : (
        <GridList
          aria-label={t("admin.deeds.deed_templates.blocks_of_name_in_order_drag", { name })}
          items={section.blocks}
          selectionMode="single"
          selectedKeys={props.selected === undefined ? [] : [props.selected]}
          onSelectionChange={(keys) => {
            const [first] = keys === "all" ? [] : [...keys];
            props.onSelect(first === undefined ? undefined : String(first));
          }}
          dragAndDropHooks={dragAndDropHooks}
          className={settings.fieldList}
        >
          {(item) => (
            <GridListItem
              id={item.id}
              textValue={blockSummary(item)}
              className={settings.fieldCard}
            >
              <div className={settings.row}>
                {readOnly ? null : (
                  <AriaButton
                    slot="drag"
                    aria-label={t("admin.deeds.deed_templates.drag_item", {
                      item: blockSummary(item),
                    })}
                  >
                    ≡
                  </AriaButton>
                )}
                <span className={settings.grow}>{blockSummary(item)}</span>
                {readOnly ? null : (
                  <>
                    <AriaButton
                      className={records.downloadLink}
                      isDisabled={section.blocks[0]?.id === item.id}
                      onPress={() => {
                        const at = section.blocks.findIndex((b) => b.id === item.id);
                        props.onChange({ blocks: moved(section.blocks, at, at - 1) });
                      }}
                    >
                      {t("admin.deeds.deed_templates.move_up")}
                    </AriaButton>
                    <AriaButton
                      className={records.downloadLink}
                      isDisabled={section.blocks.at(-1)?.id === item.id}
                      onPress={() => {
                        const at = section.blocks.findIndex((b) => b.id === item.id);
                        props.onChange({ blocks: moved(section.blocks, at, at + 1) });
                      }}
                    >
                      {t("admin.deeds.deed_templates.move_down")}
                    </AriaButton>
                    <AriaButton
                      className={records.downloadLink}
                      onPress={() => {
                        props.onChange({ blocks: section.blocks.filter((b) => b.id !== item.id) });
                        props.onSelect(undefined);
                      }}
                    >
                      {t("admin.deeds.deed_templates.remove")}
                    </AriaButton>
                  </>
                )}
              </div>
            </GridListItem>
          )}
        </GridList>
      )}
      {block === undefined ? null : (
        <BlockEditor
          template={props.template}
          block={block}
          readOnly={readOnly}
          onChange={(next) => {
            props.onChangeBlock(block.id, next);
          }}
          onRemoveChoice={(optionId) => {
            props.onRemoveChoice(block.id, optionId);
          }}
        />
      )}
      {readOnly ? null : (
        <div className={settings.row}>
          <Choice
            label={t("admin.deeds.deed_templates.new_block")}
            value={type}
            options={BLOCK_TYPES.map((t) => ({ id: t, label: BLOCK_LABELS[t] }))}
            onChange={setType}
          />
          <Button
            variant="secondary"
            onPress={() => {
              props.onAddBlock(type as BlockType);
            }}
          >
            {"+ "}
            {t("admin.deeds.deed_templates.add_block")}
          </Button>
        </div>
      )}
    </section>
  );
}

/** Earlier choice blocks a block can depend on. */
function earlierChoices(template: DeedTemplate, blockId: string): DeedBlock[] {
  const out: DeedBlock[] = [];
  for (const s of template.sections) {
    for (const b of s.blocks) {
      if (b.id === blockId) return out;
      if (CHOICE_TYPES.has(b.type)) out.push(b);
    }
  }
  return out;
}

function BlockEditor(props: {
  readonly template: DeedTemplate;
  readonly block: DeedBlock;
  readonly readOnly: boolean;
  readonly onChange: (next: DeedBlock) => void;
  readonly onRemoveChoice: (optionId: string) => void;
}) {
  const { block, readOnly } = props;
  const [merge, setMerge] = useState("");
  const set = (next: Edit<DeedBlock>) => {
    props.onChange(withEdit(block, next));
  };

  const choices = earlierChoices(props.template, block.id);
  const condition = block.showIf;
  const conditionBlock = choices.find((c) => c.id === condition?.block);
  const conditionIds =
    condition === undefined ? [] : "is" in condition ? condition.is : condition.isNot;
  const targets = LINK_TARGETS.filter((t) => t.types.includes(block.type));

  return (
    <fieldset className={records.fieldset}>
      <legend className={records.legend}>
        {t("admin.deeds.deed_templates.type_block_settings", { type: BLOCK_LABELS[block.type] })}
      </legend>
      {TEXT_TYPES.has(block.type) ? (
        <>
          <TextInput
            label={t("admin.deeds.deed_templates.wording")}
            multiline={block.type !== "heading"}
            value={block.text ?? ""}
            isReadOnly={readOnly}
            help={t("admin.deeds.deed_templates.plain_text_merge_fields_like")}
            onChange={(text) => {
              set({ text });
            }}
          />
          {readOnly ? null : (
            <div className={settings.row}>
              <Choice
                label={t("admin.deeds.deed_templates.merge_field")}
                value={merge}
                options={MERGE_FIELDS.map((m) => ({ id: m.key, label: m.label }))}
                onChange={setMerge}
              />
              <Button
                variant="secondary"
                isDisabled={merge === ""}
                onPress={() => {
                  set({ text: `${block.text ?? ""}{{${merge}}}` });
                }}
              >
                {t("admin.deeds.deed_templates.insert")}
              </Button>
            </div>
          )}
        </>
      ) : block.type === "pageBreak" ? null : (
        <TextInput
          label={t("admin.deeds.deed_templates.label")}
          value={block.label ?? ""}
          isReadOnly={readOnly}
          onChange={(label) => {
            set({ label });
          }}
        />
      )}
      {ANSWER_TYPES.has(block.type) ? (
        <Check
          label={t("admin.deeds.deed_templates.required")}
          isSelected={block.required === true}
          isDisabled={readOnly}
          onChange={(required) => {
            set({ required: required ? true : undefined });
          }}
        />
      ) : null}
      {CHOICE_TYPES.has(block.type) ? (
        <div>
          <h4 className={records.sectionTitle}>{t("admin.deeds.deed_templates.choices")}</h4>
          {(block.options ?? []).map((option, i) => (
            <div key={option.id} className={settings.row}>
              <TextInput
                label={t("admin.deeds.deed_templates.choice_value", { value: i + 1 })}
                value={option.label}
                isReadOnly={readOnly}
                onChange={(label) => {
                  set({
                    options: (block.options ?? []).map((o) =>
                      o.id === option.id ? { ...o, label } : o,
                    ),
                  });
                }}
              />
              {readOnly ? null : (
                <Button
                  variant="link"
                  onPress={() => {
                    props.onRemoveChoice(option.id);
                  }}
                >
                  {t("admin.deeds.deed_templates.remove_choice_value", { value: i + 1 })}
                </Button>
              )}
            </div>
          ))}
          {readOnly ? null : (
            <Button
              variant="secondary"
              onPress={() => {
                const taken = new Set((block.options ?? []).map((o) => o.id));
                set({
                  options: [
                    ...(block.options ?? []),
                    {
                      id: freshId("option", taken),
                      label: t("admin.deeds.deed_templates.new_choice"),
                    },
                  ],
                });
              }}
            >
              {"+ "}
              {t("admin.deeds.deed_templates.add_a_choice")}
            </Button>
          )}
        </div>
      ) : null}
      {block.type === "itemList" ? (
        <div className={settings.checks}>
          {ITEM_COLUMNS.map((c) => (
            <Check
              key={c.id}
              label={c.label}
              isDisabled={readOnly || c.id === "description"}
              isSelected={(block.columns ?? []).includes(c.id)}
              onChange={(on) => {
                const columns = ITEM_COLUMNS.map((x) => x.id).filter((x) =>
                  x === c.id ? on : (block.columns ?? []).includes(x),
                );
                set({ columns });
              }}
            />
          ))}
        </div>
      ) : null}
      {block.type === "signature" ? (
        <>
          <Choice
            label={t("admin.deeds.deed_templates.who_signs")}
            value={block.signer ?? ""}
            options={SIGNERS}
            isDisabled={readOnly}
            onChange={(signer) => {
              set({ signer });
            }}
          />
          <Check
            label={t("admin.deeds.deed_templates.they_may_type_their_name")}
            isSelected={block.allowTyped === true}
            isDisabled={readOnly}
            onChange={(allowTyped) => {
              set({ allowTyped });
            }}
          />
        </>
      ) : null}
      {targets.length > 0 ? (
        <Choice
          label={t("admin.deeds.deed_templates.fills_the_accession_s_field")}
          value={block.linkTo ?? ""}
          options={[
            { id: "", label: t("admin.deeds.deed_templates.none") },
            ...targets.map((t) => ({ id: t.id, label: t.label })),
          ]}
          isDisabled={readOnly}
          onChange={(linkTo) => {
            set({ linkTo: linkTo === "" ? undefined : linkTo });
          }}
        />
      ) : null}
      {choices.length > 0 || condition !== undefined ? (
        <div>
          {/* Its question was removed, or moved below it: said here, where it can
              be put right, not only as a refusal to save (S-1803). */}
          {condition !== undefined && conditionBlock === undefined ? (
            <Note tone="amber">{t("admin.deeds.deed_templates.condition_lost")}</Note>
          ) : null}
          <Choice
            label={t("admin.deeds.deed_templates.show_only_if_an_earlier")}
            value={condition?.block ?? ""}
            options={[
              { id: "", label: t("admin.deeds.deed_templates.always_show") },
              ...choices.map((c) => ({ id: c.id, label: c.label ?? c.id })),
            ]}
            isDisabled={readOnly}
            onChange={(choice) => {
              set({ showIf: choice === "" ? undefined : { block: choice, is: [] } });
            }}
          />
          {conditionBlock === undefined || condition === undefined ? null : (
            <>
              <Check
                label={t("admin.deeds.deed_templates.show_when_the_answer_is")}
                isSelected={"isNot" in condition}
                isDisabled={readOnly}
                onChange={(not) => {
                  set({
                    showIf: not
                      ? { block: condition.block, isNot: conditionIds }
                      : { block: condition.block, is: conditionIds },
                  });
                }}
              />
              <div className={settings.checks}>
                {(conditionBlock.options ?? []).map((o) => (
                  <Check
                    key={o.id}
                    label={o.label}
                    isSelected={conditionIds.includes(o.id)}
                    isDisabled={readOnly}
                    onChange={(on) => {
                      const next = on
                        ? [...conditionIds, o.id]
                        : conditionIds.filter((x) => x !== o.id);
                      set({
                        showIf:
                          "isNot" in condition
                            ? { block: condition.block, isNot: next }
                            : { block: condition.block, is: next },
                      });
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      ) : null}
    </fieldset>
  );
}
