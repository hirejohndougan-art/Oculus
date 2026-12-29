/**
 * People tagged in a photo, on the record page (T-195c; D-471, D-475): the
 * record's images (a digital asset's own, an item's scans'), each with its
 * tags drawn over it as numbered boxes and listed by number; staff who may
 * edit the asset draw a box (drag on the picture, or type its four
 * percentages), name a person record (search), type a name, or mark it
 * unidentified with a note, choose whether it is staff only, and change or
 * remove a tag; and the last tag changes. A PDF's tags name a page and take
 * the typed box only. The server decides who may do what; a tagged person
 * the reader can't see shows as "someone you can't see", never by name.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { fileUrl } from "../records/FileViewer";
import { RecordPicker } from "../records/RecordPicker";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import { recordPath, whenText } from "../records/model";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { stageErrorText } from "../stages/model";
import own from "./PhotoTagger.module.css";
import {
  boxFromCorners,
  boxFromPercent,
  newTagId,
  percentText,
  photoTagsKey,
  subjectOf,
  tagBody,
  taggableFiles,
  taggableKey,
  type PhotoTagList,
  type PhotoTagView,
  type SubjectDraft,
  type TagRegion,
  type TaggableFile,
} from "./model";

interface Props {
  readonly siteId: string;
  readonly recordId: string;
  readonly kind: string;
  readonly title: string;
  /** Whether the person may edit the record (the server checks each tag's asset again). */
  readonly canEdit: boolean;
  /** The message from the public open beside it (T-196c4): tags saved name it in their log. */
  readonly fromMessage?: { readonly siteId: string; readonly messageId: string } | undefined;
}

/** A tag's name as staff read it. */
export function tagLabel(tag: PhotoTagView): string {
  if (tag.person !== undefined) return tag.person.title;
  if (tag.hiddenPerson === true) return t("phototags.hidden_person");
  if (tag.name !== null) return tag.name;
  return t("phototags.unidentified");
}

const pct = (v: number) => `${String(v * 100)}%`;

function Boxes(props: {
  readonly tags: readonly PhotoTagView[];
  readonly drawing?: TagRegion | undefined;
}) {
  return (
    <>
      {props.tags.map((tag, i) => (
        <span
          key={tag.id}
          className={own.box}
          aria-hidden="true"
          style={{
            left: pct(tag.region.x),
            top: pct(tag.region.y),
            width: pct(tag.region.w),
            height: pct(tag.region.h),
          }}
        >
          <span className={own.number}>{String(i + 1)}</span>
        </span>
      ))}
      {props.drawing === undefined ? null : (
        <span
          className={`${own.box} ${own.chosen}`}
          aria-hidden="true"
          style={{
            left: pct(props.drawing.x),
            top: pct(props.drawing.y),
            width: pct(props.drawing.w),
            height: pct(props.drawing.h),
          }}
        />
      )}
    </>
  );
}

interface Editing {
  /** The tag changed, or undefined for a new one. */
  readonly tag?: PhotoTagView;
  readonly box: { x: string; y: string; w: string; h: string };
  readonly page: string;
  readonly subject: SubjectDraft;
  readonly note: string;
  readonly staffOnly: boolean;
}

const EMPTY_BOX = { x: "", y: "", w: "", h: "" };

function TagForm(props: {
  readonly siteId: string;
  readonly target: TaggableFile;
  readonly editing: Editing;
  readonly onChange: (editing: Editing) => void;
  readonly onDone: () => void;
  readonly onSaved: () => Promise<void>;
  readonly fromMessage?: Props["fromMessage"];
}) {
  const e = props.editing;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function save() {
    setProblem(undefined);
    const region = boxFromPercent(e.box);
    if (region === undefined) {
      setProblem(t("phototags.bad_box"));
      return;
    }
    const page = props.target.image ? undefined : Number(e.page);
    if (page !== undefined && (!Number.isInteger(page) || page < 1)) {
      setProblem(t("phototags.bad_page"));
      return;
    }
    const tag = tagBody({
      fileId: props.target.file.id,
      page,
      region,
      subject: e.subject,
      note: e.note,
      staffOnly: e.staffOnly,
    });
    if (tag === "no_person") {
      setProblem(t("phototags.no_person"));
      return;
    }
    if (tag === "no_name") {
      setProblem(t("phototags.no_name"));
      return;
    }
    setBusy(true);
    try {
      await api(`/api/photo-tags/${encodeURIComponent(e.tag?.id ?? newTagId())}`, {
        method: "PUT",
        body: {
          tag,
          expectedVersion: e.tag?.version ?? 0,
          ...(props.fromMessage === undefined ? {} : { fromMessage: props.fromMessage }),
        },
        site: props.siteId,
      });
      await props.onSaved();
      props.onDone();
    } catch (error) {
      setProblem(stageErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  const set = (change: Partial<Editing>) => {
    props.onChange({ ...e, ...change });
  };

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>
        {e.tag === undefined
          ? t("phototags.add_title")
          : t("phototags.change_title", { name: tagLabel(e.tag) })}
      </legend>
      <p className={styles.meta}>
        {props.target.image ? t("phototags.draw_help") : t("phototags.pdf_help")}
      </p>
      {props.target.image ? null : (
        <TextInput
          label={t("phototags.page")}
          value={e.page}
          onChange={(page) => {
            set({ page });
          }}
          maxLength={5}
        />
      )}
      <div className={own.boxFields}>
        {(["x", "y", "w", "h"] as const).map((k) => (
          <TextInput
            key={k}
            label={t(`phototags.box_${k}`)}
            value={e.box[k]}
            onChange={(v) => {
              set({ box: { ...e.box, [k]: v } });
            }}
            maxLength={8}
          />
        ))}
      </div>
      <Choice
        label={t("phototags.who")}
        value={e.subject.kind}
        options={[
          { id: "person", label: t("phototags.who_person") },
          { id: "name", label: t("phototags.who_name") },
          { id: "unidentified", label: t("phototags.who_unidentified") },
        ]}
        onChange={(kind) => {
          set({
            subject:
              kind === "person"
                ? { kind: "person" }
                : kind === "name"
                  ? { kind: "name", name: "" }
                  : { kind: "unidentified" },
          });
        }}
      />
      {e.subject.kind === "person" ? (
        <RecordPicker
          label={t("phototags.person")}
          siteId={props.siteId}
          source="agents"
          value={e.subject.person}
          onChange={(person) => {
            set({ subject: { kind: "person", ...(person === undefined ? {} : { person }) } });
          }}
        />
      ) : null}
      {e.subject.kind === "name" ? (
        <TextInput
          label={t("phototags.name")}
          value={e.subject.name}
          onChange={(name) => {
            set({ subject: { kind: "name", name } });
          }}
          maxLength={200}
        />
      ) : null}
      <TextInput
        label={t("phototags.note")}
        value={e.note}
        onChange={(note) => {
          set({ note });
        }}
        maxLength={500}
        help={
          e.subject.kind === "unidentified"
            ? t("phototags.note_public_help")
            : t("phototags.note_staff_help")
        }
      />
      <CheckboxField
        isSelected={e.staffOnly}
        onChange={(staffOnly) => {
          set({ staffOnly });
        }}
      >
        <CheckboxButton className={settings.check}>
          <span className={settings.box} aria-hidden="true" />
          {t("phototags.staff_only")}
        </CheckboxButton>
      </CheckboxField>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={styles.actions}>
        <Button variant="primary" isDisabled={busy} onPress={() => void save()}>
          {t("common.save")}
        </Button>
        <Button variant="secondary" isDisabled={busy} onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

export function PhotoTagger(props: Props) {
  const queries = useQueryClient();
  const enc = encodeURIComponent(props.recordId);
  const list = useQuery({
    queryKey: photoTagsKey(props.recordId),
    queryFn: () => api<PhotoTagList>(`/api/records/${enc}/photo-tags`, { site: props.siteId }),
    retry: false,
  });
  const files = useQuery({
    queryKey: taggableKey(props.recordId),
    queryFn: () => taggableFiles(props.siteId, props.recordId, props.kind, props.title),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [chosen, setChosen] = useState<string>();
  const [editing, setEditing] = useState<Editing>();
  const [removing, setRemoving] = useState<PhotoTagView>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const start = useRef<{ x: number; y: number }>(undefined);
  const [drag, setDrag] = useState<TagRegion>();

  if (list.data === undefined || files.data === undefined) return null;
  const all = files.data;
  if (all.length === 0 && list.data.tags.length === 0) return null;
  const target = all.find((f) => f.file.id === chosen) ?? all[0];
  const canAdd = props.canEdit;
  const here =
    target === undefined ? [] : list.data.tags.filter((tg) => tg.fileId === target.file.id);
  const titleId = `photo-tags-${props.recordId}`;
  const refresh = () => queries.invalidateQueries({ queryKey: photoTagsKey(props.recordId) });
  const drawing = drag ?? (editing === undefined ? undefined : boxFromPercent(editing.box));

  const point = (event: ReactPointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return undefined;
    return {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    };
  };

  async function remove(tag: PhotoTagView) {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/photo-tags/${encodeURIComponent(tag.id)}?version=${String(tag.version)}`, {
        method: "DELETE",
        site: props.siteId,
      });
      setRemoving(undefined);
      await refresh();
    } catch (error) {
      setRemoving(undefined);
      setProblem(stageErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  const startEditing = (tag?: PhotoTagView) => {
    setEditing(
      tag === undefined
        ? { box: EMPTY_BOX, page: "1", subject: { kind: "person" }, note: "", staffOnly: false }
        : {
            tag,
            box: percentText(tag.region),
            page: String(tag.page ?? 1),
            subject: subjectOf(tag),
            note: tag.note ?? "",
            staffOnly: tag.staffOnly,
          },
    );
  };

  return (
    <RecordPanel
      titleId={titleId}
      title={t("phototags.title")}
      alwaysOpen={props.fromMessage !== undefined}
    >
      <p className={styles.meta}>{t("phototags.lead")}</p>
      {all.length > 1 ? (
        <Choice
          label={t("phototags.file")}
          value={target?.file.id ?? ""}
          options={all.map((f) => ({
            id: f.file.id,
            label: t("phototags.file_label", { asset: f.assetTitle, file: f.file.name }),
          }))}
          onChange={(id) => {
            setChosen(id);
            setEditing(undefined);
          }}
        />
      ) : null}
      {target?.image === true ? (
        <div
          className={own.stage}
          onPointerDown={(event) => {
            if (editing === undefined) return;
            const p = point(event);
            if (p === undefined) return;
            start.current = p;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (start.current === undefined) return;
            const p = point(event);
            if (p !== undefined) setDrag(boxFromCorners(start.current, p));
          }}
          onPointerCancel={() => {
            // Taken over by the browser or the system: no box, and none follows the pointer.
            start.current = undefined;
            setDrag(undefined);
          }}
          onPointerUp={(event) => {
            const from = start.current;
            start.current = undefined;
            const p = point(event);
            setDrag(undefined);
            if (from === undefined || p === undefined || editing === undefined) return;
            const region = boxFromCorners(from, p);
            if (region !== undefined) setEditing({ ...editing, box: percentText(region) });
          }}
        >
          <img
            className={own.picture}
            src={fileUrl(target.assetId, target.file.id, "view")}
            alt={t("phototags.picture_alt", { asset: target.assetTitle })}
            draggable={false}
          />
          <Boxes tags={here} drawing={drawing} />
        </div>
      ) : null}
      {here.length === 0 ? (
        <p className={styles.meta}>{t("phototags.none")}</p>
      ) : (
        <ol aria-label={t("phototags.list")}>
          {here.map((tag) => (
            <li key={tag.id}>
              {tag.person === undefined
                ? tagLabel(tag)
                : (() => {
                    const href = recordPath(props.siteId, tag.person.id);
                    return href === undefined ? (
                      tag.person.title
                    ) : (
                      <TextLink href={href}>{tag.person.title}</TextLink>
                    );
                  })()}
              {tag.page === null ? null : ` ${t("phototags.on_page", { page: tag.page })}`}
              {tag.note === null ? null : ` (${tag.note})`}
              {tag.staffOnly ? ` ${t("common.staff_only")}` : null}{" "}
              {tag.canEdit && tag.hiddenPerson !== true ? (
                <>
                  <Button
                    variant="link"
                    onPress={() => {
                      startEditing(tag);
                    }}
                    aria-label={t("phototags.change_named", { name: tagLabel(tag) })}
                  >
                    {t("common.edit")}
                  </Button>{" "}
                  <Button
                    variant="link"
                    onPress={() => {
                      setRemoving(tag);
                    }}
                    aria-label={t("phototags.remove_named", { name: tagLabel(tag) })}
                  >
                    {t("phototags.remove")}
                  </Button>
                </>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {target === undefined || !canAdd ? null : editing === undefined ? (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              startEditing();
            }}
          >
            {t("phototags.add")}
          </Button>
        </div>
      ) : (
        <TagForm
          siteId={props.siteId}
          target={target}
          editing={editing}
          onChange={setEditing}
          onDone={() => {
            setEditing(undefined);
          }}
          onSaved={refresh}
          fromMessage={props.fromMessage}
        />
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {list.data.history.length === 0 ? null : (
        <>
          <h3 className={styles.legend}>{t("phototags.history")}</h3>
          <ul aria-label={t("phototags.history")}>
            {list.data.history.slice(0, 10).map((h, i) => (
              <li key={`${h.tagId}-${h.occurredAt}-${String(i)}`}>
                {t("phototags.history_line", {
                  action: ["added", "changed", "removed"].includes(h.action)
                    ? t(`phototags.action.${h.action}`)
                    : h.action,
                  who: h.actorName ?? t("stages.someone"),
                  when: whenText(h.occurredAt),
                })}
                {typeof h.tag.itemMessage === "string" ? ` · ${t("phototags.from_message")}` : ""}
              </li>
            ))}
          </ul>
        </>
      )}
      <ConfirmPanel
        isOpen={removing !== undefined}
        title={t("phototags.remove_title")}
        confirmLabel={t("phototags.remove")}
        danger
        busy={busy}
        onConfirm={() => {
          if (removing !== undefined) void remove(removing);
        }}
        onCancel={() => {
          setRemoving(undefined);
        }}
      >
        {removing === undefined ? null : t("phototags.remove_text", { name: tagLabel(removing) })}
      </ConfirmPanel>
    </RecordPanel>
  );
}
