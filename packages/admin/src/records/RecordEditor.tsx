/**
 * The record editor (DESIGN.md §8 "Record editor", T-046) and the screen for
 * a new record.
 *
 * - The form comes from the record's template (one input per field kind),
 *   with the record's own properties for its kind and the values it
 *   inherits (D-013) under the fields it has none of its own for.
 * - Fields are checked by the server's dry run (`POST /api/records/check`,
 *   D-073: core stays the only judge) when a field loses focus and before
 *   saving; problems show beside their field.
 * - Saving sends `If-Match` (D-079). A 412 says that someone else changed
 *   the record and offers to reload; nothing is ever overwritten silently.
 * - Saving a published record puts the change on the public sites at once
 *   (John, D-076): the editor says so before saving.
 * - The workflow moves (D-075) and Delete show only where the server says
 *   the person may (`can`), and the server decides again on every request.
 *   The history panel shows only for people who may read history.
 *   A save the approval step holds (`409 review_required`) is offered as a
 *   proposal instead: "Propose this change", with an optional reason
 *   (S-098b; `POST /api/records/:id/proposals`). The proposed draft stays on
 *   screen and no longer counts as unsaved work.
 *   While the organization's approval step is on (read from
 *   `/api/organization/approval-step`, S-085b), Publish is offered only for
 *   a record that is ready for review, and a line says why it is missing.
 * - Leaving with unsaved changes asks first (in the app and on reload).
 *
 * Record text is shown as text only. The page's address holds nothing but
 * the record's ID.
 */
import { RecordEvents } from "../events/RecordEvents";
import { TargetAssessments } from "../assessments/Assessments";
import { RecordConservationLazy } from "../conservation/lazy";
import { RecordExhibitions } from "../exhibitions/Exhibitions";
import { NameComposer } from "./NameComposer";
import { useMe } from "../frame/useMe";
import { Suspense, lazy, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBlocker, useLocation, useNavigate, useSearchParams } from "react-router";
import { isSessionEnding, useUnsavedChanges } from "../idle/unsaved";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { t } from "../i18n";
import { KeptPromptPlace } from "../frame/kept";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, ConfirmPanel, StatePill, TextInput } from "./controls";
import { FieldInput } from "./FieldInput";
import { StoragePanel } from "../storage/StoragePanel";
import { EadPanel } from "./EadPanel";
import { EacCpfPanel } from "./EacCpfPanel";
import { FilesPanel } from "./FilesPanel";
import { HiddenAssetPanel } from "./HiddenAssetPanel";
import { SignInPicturePanel } from "./SignInPicturePanel";
import { ItemFiles } from "./ItemFiles";
import { HistoryPanel } from "./HistoryPanel";
import { BookLookup, filledFrom, isBookForm } from "./BookLookup";
import { StagePanel } from "../stages/StagePanel";
import { PhotoTagger } from "../phototags/PhotoTagger";
import { ItemMessageBeside, ItemMessageCount } from "../itemmessages/lazy";
import { SharingPanel } from "../shares/SharingPanel";
import { SiteShowingsPanel } from "../shares/SiteShowingsPanel";
import { DeedOfGiftPanel } from "../accessions/DeedScans";
import {
  AGENT_TYPES,
  KIND_LABELS,
  LEVELS,
  MOVE_LABELS,
  REVIEW_FIRST,
  draftOf,
  fieldsShown,
  issuesByTarget,
  issuesIn,
  newDraft,
  offeredMoves,
  recordDraft,
  screenForRoles,
  isRecordId,
  recordPath,
  sameDraft,
  type Draft,
  type FieldTemplate,
  type Issue,
  type ReadRecordReply,
  type RecordScreen,
  type RecordTypeSummary,
  type WorkflowMove,
} from "./model";
import {
  approvalStepKey,
  mappingFits,
  proposalsKey,
  proposeChange,
  recordKey,
  useApprovalStep,
  useDublinCoreMapping,
  useRecord,
  useRecordTypes,
  useSiteAbilities,
  useTemplates,
} from "./queries";
import styles from "./Records.module.css";

/** Turning and fixing pictures (S-437c): its own chunk, loaded on a digital asset's screen. */
const ImageAdjustmentsPanel = lazy(() =>
  import("./ImageAdjustmentsPanel").then((m) => ({ default: m.ImageAdjustmentsPanel })),
);
/** Picture size and watermark (T-158b2): its own chunk, loaded where it is shown. */
const ImageRightsPanel = lazy(() =>
  import("./ImageRightsPanel").then((m) => ({ default: m.ImageRightsPanel })),
);

interface Status {
  readonly tone: "green" | "amber" | "blue";
  readonly text: string;
}

/** An imported unit its finding aid marked staff-only, not yet confirmed (S-096b, D-188). */
const STAFF_ONLY_UNIT =
  "The finding aid this unit was imported from marked it staff-only. Its title, dates, names, identifiers and links are in ordinary fields, which the public site shows once it is published: read it through before publishing.";
/** A unit under one that is marked and unconfirmed: its inherited values would go public. */
const STAFF_ONLY_ABOVE =
  "A unit above this one was marked staff-only in the finding aid it was imported from, and nobody has confirmed reading it yet. This unit can't be published until that one has been published once, with the confirmation.";

/** After publishing a record whose template has no Dublin Core mapping (D-096). */
const PUBLISHED_UNSHOWN =
  "Published, but no public site shows it yet: its template has no Dublin Core mapping that fits it.";

const MOVE_DONE: Readonly<Record<WorkflowMove, string>> = {
  "submit-for-review": "Sent for review.",
  "return-to-draft": "Returned to draft.",
  publish: "Published. It is on the public site now.",
  withdraw: "Unpublished. It is off the public sites now.",
};

// ---------------------------------------------------------------------------

/** `/sites/:siteId/records/:recordId`. */
export function RecordScreen(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly userId: string;
}) {
  const location = useLocation();
  const record = useRecord(props.siteId, props.recordId);
  const templates = useTemplates(props.siteId);
  const types = useRecordTypes(props.siteId);
  const notice = (location.state as { notice?: unknown } | null)?.notice;
  const [status, setStatus] = useState<Status | undefined>(
    typeof notice === "string" ? { tone: "green", text: notice } : undefined,
  );

  if (record.isPending || templates.isPending) {
    return <p role="status">Loading the record…</p>;
  }
  if (record.isError) {
    const missing = record.error instanceof ApiError && record.error.status === 404;
    return (
      <>
        <h1 className={styles.pageTitle}>{missing ? "Record not found" : "Record not loaded"}</h1>
        <Note tone="amber" alert>
          {missing
            ? "There is no such record, or it isn't one you can open."
            : `The record couldn't be loaded. ${problemText(record.error)}`}
        </Note>
        <TextLink href={`/sites/${props.siteId}`}>Back to item records</TextLink>
      </>
    );
  }
  const reply = record.data;
  const template = templates.data?.find((t) => t.key === reply.record.templateKey)?.template;
  return (
    <Editor
      // A new version starts a fresh form (only after a save, a move, a
      // restore or an explicit reload: the record never refetches by itself).
      key={`${props.recordId}:${String(reply.version)}`}
      siteId={props.siteId}
      userId={props.userId}
      reply={reply}
      template={template}
      templateMissing={template === undefined}
      recordTypes={types.data ?? []}
      status={status}
      setStatus={setStatus}
    />
  );
}

/**
 * A record that lives on another site than the working one (opened from a
 * link, S-242): says so, with a link to open it there when the person works
 * on that site.
 */
function ElsewhereNote(props: {
  readonly siteId: string;
  readonly recordId: string;
  readonly recordSiteId: string | undefined;
}) {
  const me = useMe();
  if (props.recordSiteId === undefined || props.recordSiteId === props.siteId) return null;
  const home = me.data?.sites.find((s) => s.siteId === props.recordSiteId);
  return (
    <Note tone="blue">
      This record lives on {home === undefined ? "another site" : home.siteName}.{" "}
      {home === undefined ? null : (
        <TextLink href={`/sites/${home.siteId}/records/${encodeURIComponent(props.recordId)}`}>
          Open it there
        </TextLink>
      )}
    </Note>
  );
}

/** `/sites/:siteId/records/new`: choose what to catalog, then the same form. */
/**
 * A wizard's answers handed to the full form (T-179, D-385) in the router's
 * state, `{ fromWizard: Draft }`: kept only when it has a draft's shape.
 * The form shows them as a new, unsaved record, so the server checks them
 * at the save exactly as typed ones.
 */
/** The sender's name handed by "Make a person record" (T-196c4), or undefined. */
export function fromItemMessage(state: unknown): string | undefined {
  if (typeof state !== "object" || state === null) return undefined;
  const handed = (state as { fromItemMessage?: unknown }).fromItemMessage;
  if (typeof handed !== "object" || handed === null) return undefined;
  const name = (handed as { name?: unknown }).name;
  return typeof name === "string" && name.trim() !== "" && name.length <= 200 ? name : undefined;
}

export function fromWizard(state: unknown): Draft | undefined {
  if (typeof state !== "object" || state === null) return undefined;
  const d = (state as { fromWizard?: unknown }).fromWizard;
  if (typeof d !== "object" || d === null) return undefined;
  const draft = d as Record<string, unknown>;
  const texts = [
    "kind",
    "title",
    "templateKey",
    "recordTypeKey",
    "level",
    "parentId",
    "mediaType",
    "represents",
    "agentType",
    "lat",
    "lng",
  ];
  if (!texts.every((k) => typeof draft[k] === "string")) return undefined;
  if (typeof draft.fields !== "object" || draft.fields === null || Array.isArray(draft.fields)) {
    return undefined;
  }
  return d as Draft;
}

/** A handed draft with every field of its template, and only those. */
function withTemplateFields(draft: Draft, template: FieldTemplate): Draft {
  const empty = newDraft(draft.kind, template, draft.recordTypeKey);
  const fields: Record<string, Draft["fields"][string]> = { ...empty.fields };
  for (const key of Object.keys(empty.fields)) {
    const value = draft.fields[key];
    if (value !== undefined) fields[key] = value;
  }
  return { ...draft, fields };
}

export function NewRecordScreen(props: { readonly siteId: string; readonly userId: string }) {
  const abilities = useSiteAbilities(props.siteId);
  const templates = useTemplates(props.siteId);
  const types = useRecordTypes(props.siteId);
  // `?kind=agent` from the Authorities screen (T-138b2): a starting choice only.
  const [search] = useSearchParams();
  const [askedKind, setKind] = useState(() => search.get("kind") ?? "");
  const [typeKey, setTypeKey] = useState("");
  const [templateKey, setTemplateKey] = useState("");
  const [started, setStarted] = useState<{ draft: Draft; template: FieldTemplate }>();
  const [status, setStatus] = useState<Status>();
  // "Use the full form" from a wizard (T-179): everything it was told, as a
  // new draft, taken once; then cleared from the browser's history entry,
  // where staff-only answers would otherwise stay after sign-out.
  const location = useLocation();
  const navigate = useNavigate();
  const [handed] = useState(() => fromWizard(location.state));
  // "Make a person record" from a message from the public (T-196c4): the
  // sender's name only, taken once and cleared from the history entry.
  const [senderName] = useState(() => fromItemMessage(location.state));
  useEffect(() => {
    if (fromWizard(location.state) === undefined && fromItemMessage(location.state) === undefined) {
      return;
    }
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location, navigate]);

  if (abilities.isPending || templates.isPending) return <p role="status">Loading…</p>;
  if (abilities.isError || templates.isError) {
    return (
      <Note tone="amber" alert>
        This screen couldn't be loaded. {problemText(abilities.error ?? templates.error)}
      </Note>
    );
  }
  const kinds = abilities.data.createKinds;
  // Only a kind this person may make, whatever the address asked for.
  const kind = kinds.includes(askedKind) ? askedKind : "";
  if (kinds.length === 0) {
    return (
      <>
        <h1 className={styles.pageTitle}>Catalog an item</h1>
        <Note tone="blue">Your role on this site doesn't include making records.</Note>
      </>
    );
  }
  const handedTemplate =
    handed === undefined || !kinds.includes(handed.kind)
      ? undefined
      : templates.data.find(
          (t) => t.key === handed.templateKey && t.template.appliesTo.includes(handed.kind),
        )?.template;
  const begun =
    started ??
    (handed === undefined || handedTemplate === undefined
      ? undefined
      : { draft: withTemplateFields(handed, handedTemplate), template: handedTemplate });
  if (begun !== undefined) {
    return (
      <Editor
        siteId={props.siteId}
        userId={props.userId}
        template={begun.template}
        templateMissing={false}
        initial={begun.draft}
        screen={screenForRoles(begun.template, abilities.data.roles)}
        recordTypes={types.data ?? []}
        status={status}
        setStatus={setStatus}
      />
    );
  }
  const kindTypes = (types.data ?? []).filter((t) => t.kind === kind);
  const kindTemplates = templates.data.filter((t) => t.template.appliesTo.includes(kind));
  const chosenTemplate =
    kindTemplates.find((t) => t.key === templateKey) ??
    kindTemplates.find(
      (t) => t.key === kindTypes.find((x) => x.key === typeKey)?.defaultTemplateKey,
    ) ??
    kindTemplates[0];

  return (
    <>
      <div>
        <TextLink href={`/sites/${props.siteId}`}>← Item records</TextLink>
        <h1 className={styles.pageTitle}>Catalog an item</h1>
        <p className={styles.lead}>
          Choose what you are cataloging. The form then asks for what that kind of record needs.
        </p>
        {senderName === undefined ? null : (
          <Note tone="blue">{t("itemmessages.contact.prefilled", { name: senderName })}</Note>
        )}
      </div>
      <form
        className={styles.panel}
        onSubmit={(event) => {
          event.preventDefault();
          if (chosenTemplate === undefined) return;
          const fresh = newDraft(kind, chosenTemplate.template, typeKey);
          setStarted({
            draft:
              senderName !== undefined && kind === "agent"
                ? { ...fresh, title: senderName }
                : fresh,
            template: chosenTemplate.template,
          });
        }}
      >
        <Choice
          label="Kind of record"
          value={kind}
          isRequired
          onChange={(k) => {
            setKind(k);
            setTypeKey("");
            setTemplateKey("");
          }}
          options={kinds.map((k) => ({ id: k, label: KIND_LABELS[k] ?? k }))}
        />
        {kindTypes.length === 0 ? null : (
          <Choice
            label="Record type"
            value={typeKey}
            help="Optional: your organization's own types, such as Photograph or Oral history."
            onChange={(t) => {
              setTypeKey(t);
              setTemplateKey("");
            }}
            options={[
              { id: "", label: "No type" },
              ...kindTypes.map((t) => ({ id: t.key, label: t.label })),
            ]}
          />
        )}
        {kind === "" ? null : kindTemplates.length === 0 ? (
          <Note tone="amber">
            There is no template for this kind of record yet. A system manager adds templates.
          </Note>
        ) : (
          <Choice
            label="Template"
            value={chosenTemplate?.key ?? ""}
            help="The fields the record has."
            onChange={setTemplateKey}
            options={kindTemplates.map((t) => ({ id: t.key, label: t.template.label }))}
          />
        )}
        <div>
          <Button variant="primary" type="submit" isDisabled={chosenTemplate === undefined}>
            Start cataloging
          </Button>
        </div>
      </form>
    </>
  );
}

// ---------------------------------------------------------------------------

/** Only for a misuse: an editor given neither a record nor a starting form. */
const EMPTY_RECORD = {
  id: "",
  organizationId: "",
  kind: "object",
  title: "",
  createdAt: "",
  updatedAt: "",
  fields: {},
} as const;

interface EditorProps {
  readonly siteId: string;
  readonly userId: string;
  /** The stored record (edit), or none (create, with `initial`). */
  readonly reply?: ReadRecordReply;
  readonly initial?: Draft;
  readonly template: FieldTemplate | undefined;
  readonly templateMissing: boolean;
  /** A new record's simpler form for the person's roles (T-155e); a saved record's comes with its read. */
  readonly screen?: RecordScreen | undefined;
  readonly recordTypes: readonly RecordTypeSummary[];
  readonly status: Status | undefined;
  readonly setStatus: (status: Status | undefined) => void;
}

function Editor(props: EditorProps) {
  const { reply, template, siteId, setStatus } = props;
  const creating = reply === undefined;
  const navigate = useNavigate();
  // A message from the public opened beside the photo tagger (T-196c4).
  const [search] = useSearchParams();
  const askedMessage = search.get("itemMessage") ?? "";
  const besideMessage = isRecordId(askedMessage) ? askedMessage : undefined;
  const queries = useQueryClient();
  const approval = useApprovalStep();
  const initial = props.initial;
  const start = useMemo(
    () =>
      reply === undefined || initial !== undefined
        ? (initial ?? draftOf({ ...EMPTY_RECORD }, template))
        : draftOf(reply.record, template),
    [reply, template, initial],
  );
  const [draft, setDraft] = useState<Draft>(start);
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  // A screen (T-155e) shows some fields first; "Show all fields" shows the rest.
  const screen = reply?.screen ?? props.screen;
  const [allFields, setAllFields] = useState(false);
  // A hidden field shown for a problem stays shown once fixed, so it doesn't vanish mid-edit.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const [conflict, setConflict] = useState<{ changed: readonly string[] }>();
  const [moveIssues, setMoveIssues] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  // Publishing an imported staff-only unit asks first (S-096b, D-188).
  const [askStaffOnly, setAskStaffOnly] = useState(false);
  // Publishing with a recording that has no captions asks first (T-141e2):
  // the server's words for each recording, or nothing while not asking.
  const [askNoCaptions, setAskNoCaptions] = useState<readonly string[]>([]);
  const [noCaptionsStaffOnly, setNoCaptionsStaffOnly] = useState(false);
  // A save the approval step held (S-098b): the offer to propose it instead,
  // with the reason typed so far and why the last try wasn't taken.
  const [propose, setPropose] = useState<{ reason: string; problem?: string }>();
  // The draft as it was proposed: on screen still, but no longer unsaved work.
  const [proposedAs, setProposedAs] = useState<Draft>();
  const lastChecked = useRef("");
  const leaving = useRef(false);

  const can = reply?.can ?? { edit: true, history: false, publish: false, delete: false };
  const state = reply?.state ?? "draft";
  // A published record whose template has no mapping, or one that no
  // longer fits it, isn't on any public site (T-050e, D-096).
  const mappingReply = useDublinCoreMapping(siteId, reply?.record.templateKey);
  const unmapped =
    mappingReply.data !== undefined &&
    template !== undefined &&
    !mappingFits(mappingReply.data, template);
  const dirty =
    !sameDraft(draft, start, template) &&
    !(proposedAs !== undefined && sameDraft(draft, proposedAs, template));
  const readOnly = !can.edit;
  const fieldKeys = useMemo(() => new Set((template?.fields ?? []).map((f) => f.key)), [template]);
  const byTarget = issuesByTarget(issues, fieldKeys);
  const shownErrors = (target: string) =>
    showAll || touched.has(target) ? byTarget.get(target) : undefined;
  const formProblems = showAll ? (byTarget.get("form") ?? []) : [];
  const withProblems = (template?.fields ?? [])
    .filter((f) => (shownErrors(`fields.${f.key}`)?.length ?? 0) > 0)
    .map((f) => f.key);
  // Adjusting state while rendering (React's pattern for state derived from props).
  if (withProblems.some((k) => !revealed.has(k))) {
    setRevealed(new Set([...revealed, ...withProblems]));
  }

  // Leaving with unsaved changes: ask in the app; the browser asks on reload.
  const promptPlace = useContext(KeptPromptPlace);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      !leaving.current &&
      !isSessionEnding() &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  // The idle warning says these changes will be lost (T-062, D-098).
  useUnsavedChanges(dirty);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);

  const base = reply === undefined ? "" : `/api/records/${encodeURIComponent(reply.record.id)}`;

  async function check(force = false): Promise<readonly Issue[] | undefined> {
    if (readOnly) return [];
    const body = {
      record: recordDraft(draft, template, reply?.record),
      ...(reply === undefined ? {} : { recordId: reply.record.id }),
    };
    const text = JSON.stringify(body);
    if (!force && text === lastChecked.current) return issues;
    try {
      const answer = await api<{ issues: Issue[] }>("/api/records/check", {
        method: "POST",
        body,
        site: siteId,
      });
      lastChecked.current = text;
      setIssues(answer.issues);
      return answer.issues;
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) {
        const found = issuesIn(error.body);
        setIssues(found);
        return found;
      }
      // The check couldn't run: say so, but let the save decide.
      setStatus({ tone: "amber", text: `The fields couldn't be checked. ${problemText(error)}` });
      return undefined;
    }
  }

  function touch(target: string) {
    setTouched((t) => (t.has(target) ? t : new Set([...t, target])));
    void check();
  }

  function update(change: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...change }));
  }

  async function save(event?: { preventDefault: () => void }) {
    event?.preventDefault();
    if (busy || readOnly) return;
    setBusy(true);
    setStatus(undefined);
    setConflict(undefined);
    setShowAll(true);
    try {
      const found = await check(true);
      if (found !== undefined && found.length > 0) {
        setStatus({
          tone: "amber",
          text: "Not saved yet: fix the problems marked beside the fields.",
        });
        return;
      }
      const record = recordDraft(draft, template, reply?.record);
      if (reply === undefined) {
        const saved = await api<{ record: { id: string }; version: number }>("/api/records", {
          method: "POST",
          body: { record },
          site: siteId,
        });
        const path = recordPath(siteId, saved.record.id);
        leaving.current = true;
        await queries.invalidateQueries({ queryKey: ["items", siteId] });
        if (path !== undefined) {
          await navigate(path, { replace: true, state: { notice: "Saved as a draft." } });
        }
        return;
      }
      await api(base, { method: "PUT", body: { record }, ifMatch: reply.version, site: siteId });
      setStatus({
        tone: "green",
        text: state === "published" ? "Saved. The public site shows the change now." : "Saved.",
      });
      await queries.invalidateQueries({ queryKey: ["items", siteId] });
      await queries.invalidateQueries({ queryKey: recordKey(reply.record.id) });
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        const differences = (error.body.conflict as { differences?: unknown } | undefined)
          ?.differences;
        const changed = Array.isArray(differences)
          ? differences
              .map((d: unknown) =>
                typeof d === "object" && d !== null ? (d as { name?: unknown }).name : undefined,
              )
              .filter((n): n is string => typeof n === "string")
              .map((n) =>
                n.startsWith("fields.")
                  ? (template?.fields.find((f) => `fields.${f.key}` === n)?.label ?? n.slice(7))
                  : n === "workflowState"
                    ? "status"
                    : n.startsWith("identifiers.")
                      ? `ID numbers (${n.slice(12)})`
                      : n,
              )
          : [];
        setConflict({ changed });
        return;
      }
      if (error instanceof ApiError && error.code === "review_required") {
        // The approval step holds changes of this published record (D-140):
        // nothing was saved; offer to propose the change for review instead.
        setPropose({ reason: "" });
        setStatus({
          tone: "blue",
          text: "Not saved: changes to this published record are reviewed before they are published.",
        });
        void queries.invalidateQueries({ queryKey: approvalStepKey });
        return;
      }
      const found = error instanceof ApiError ? issuesIn(error.body) : [];
      if (found.length > 0) {
        setIssues(found);
        setStatus({ tone: "amber", text: "Not saved: fix the problems marked beside the fields." });
      } else {
        setStatus({ tone: "amber", text: `Not saved. ${problemText(error)}` });
      }
    } finally {
      setBusy(false);
    }
  }

  /** Sends the held change for review as it stands on screen (S-098b). */
  async function proposeNow() {
    if (reply === undefined || propose === undefined || busy) return;
    setBusy(true);
    try {
      await proposeChange(
        siteId,
        reply.record.id,
        recordDraft(draft, template, reply.record),
        reply.version,
        propose.reason,
      );
      setProposedAs(draft);
      setPropose(undefined);
      setStatus({
        tone: "green",
        text: "Proposed for review. The published record stays as it is until someone who may publish approves your change. You can withdraw it on the Review page.",
      });
      await queries.invalidateQueries({ queryKey: proposalsKey });
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        setPropose(undefined);
        setConflict({ changed: [] });
        return;
      }
      const found = error instanceof ApiError ? issuesIn(error.body) : [];
      const problem =
        error instanceof ApiError && error.code === "already_pending"
          ? "A change of this record is already waiting for review. Withdraw it on the Review page, or wait until it is decided, then propose this one."
          : found.length > 0
            ? found.map((i) => i.message).join(" ")
            : problemText(error);
      setPropose({ reason: propose.reason, problem });
    } finally {
      setBusy(false);
    }
  }

  async function reload() {
    if (reply === undefined) return;
    setConflict(undefined);
    setStatus({
      tone: "blue",
      text: "Showing the latest saved version. Your changes were discarded.",
    });
    await queries.invalidateQueries({ queryKey: recordKey(reply.record.id) });
  }

  async function move(which: WorkflowMove, confirmedStaffOnly = false, confirmedWarnings = false) {
    if (reply === undefined || busy) return;
    // An imported unit its finding aid marked staff-only: the server
    // publishes it only with the person's word that they have read it.
    if (which === "publish" && reply.staffOnlyImport?.unit === true && !confirmedStaffOnly) {
      setAskStaffOnly(true);
      return;
    }
    setBusy(true);
    setStatus(undefined);
    setMoveIssues([]);
    try {
      await api(`${base}/${which}`, {
        method: "POST",
        body: {
          ...(confirmedStaffOnly ? { confirmStaffOnlyRead: true } : {}),
          ...(confirmedWarnings ? { confirm: true } : {}),
        },
        ifMatch: reply.version,
        site: siteId,
      });
      setStatus(
        which === "publish" && unmapped
          ? { tone: "amber", text: PUBLISHED_UNSHOWN }
          : { tone: "green", text: MOVE_DONE[which] },
      );
      await queries.invalidateQueries({ queryKey: ["items", siteId] });
      await queries.invalidateQueries({ queryKey: ["review-queue"] });
      await queries.invalidateQueries({ queryKey: recordKey(reply.record.id) });
    } catch (error) {
      if (error instanceof ApiError && error.status === 412) {
        setConflict({ changed: [] });
      } else if (
        which === "publish" &&
        !confirmedStaffOnly &&
        error instanceof ApiError &&
        error.status === 409 &&
        error.code === "staff_only_unconfirmed"
      ) {
        // The page didn't know yet (it was loaded before the import's mark was read): ask now.
        setAskStaffOnly(true);
      } else if (
        which === "publish" &&
        !confirmedWarnings &&
        error instanceof ApiError &&
        error.status === 409 &&
        error.code === "confirmation_required"
      ) {
        // A recording without captions (T-141e2, D-027): a warning to confirm, never a block.
        setAskNoCaptions(
          issuesIn(error.body)
            .filter((i) => i.code === "confirmation_required")
            .map((i) => i.message),
        );
        // Kept for the second try: the staff-only confirmation already given.
        setNoCaptionsStaffOnly(confirmedStaffOnly);
      } else if (error instanceof ApiError && error.code === "review_required") {
        // The approval step was turned on since this page read it: say so
        // in the server's words and read the setting again, so Publish goes.
        const said = issuesIn(error.body).find((i) => i.code === "review_required");
        setStatus({ tone: "amber", text: said?.message ?? REVIEW_FIRST });
        void queries.invalidateQueries({ queryKey: approvalStepKey });
      } else {
        const found = error instanceof ApiError ? issuesIn(error.body) : [];
        if (found.length > 0) {
          setMoveIssues(found.map((i) => i.message));
          setStatus({
            tone: "amber",
            text: which === "publish" ? "Can't publish yet:" : `${MOVE_LABELS[which]} didn't work:`,
          });
        } else {
          setStatus({ tone: "amber", text: problemText(error) });
        }
      }
    } finally {
      setBusy(false);
    }
  }

  /** "Duplicate this record" (T-153a): a new draft from the saved record, then open it. */
  async function duplicate() {
    if (reply === undefined) return;
    setBusy(true);
    try {
      const made = await api<{ record: { id: string } }>(`${base}/duplicate`, {
        method: "POST",
        body: {},
        site: siteId,
      });
      await queries.invalidateQueries({ queryKey: ["items", siteId] });
      const path = recordPath(siteId, made.record.id);
      if (path !== undefined) {
        leaving.current = true;
        await navigate(path, {
          state: {
            notice:
              "This is a new draft copied from the saved record, without its identifiers or files.",
          },
        });
      }
    } catch (error) {
      setStatus({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (reply === undefined) return;
    setBusy(true);
    try {
      await api(base, { method: "DELETE", ifMatch: reply.version, site: siteId });
      leaving.current = true;
      setAskDelete(false);
      queries.removeQueries({ queryKey: recordKey(reply.record.id) });
      await queries.invalidateQueries({ queryKey: ["items", siteId] });
      await navigate(`/sites/${siteId}`, { state: { notice: "The record was deleted." } });
    } catch (error) {
      setAskDelete(false);
      if (error instanceof ApiError && error.status === 412) {
        setConflict({ changed: [] });
      } else {
        const found = error instanceof ApiError ? issuesIn(error.body) : [];
        setStatus({
          tone: "amber",
          text:
            found.length > 0
              ? `Not deleted: ${found.map((i) => i.message).join(" ")}`
              : `Not deleted. ${problemText(error)}`,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  const inheritedFor = (key: string) => reply?.inherited.find((v) => v.key === key);
  const typeOptions = props.recordTypes.filter((t) => t.kind === draft.kind);
  const approvalRequired = approval.data?.required === true;
  const moves = reply === undefined ? [] : offeredMoves(state, can, { approvalRequired });
  // Publish left out by the approval step, for someone who could publish.
  const reviewFirst =
    reply !== undefined &&
    approvalRequired &&
    can.publish &&
    (state === "draft" || state === "withdrawn");
  const title = reply?.record.title ?? "New record";

  return (
    <>
      <div className={styles.header}>
        <div>
          <TextLink href={`/sites/${siteId}`}>← Item records</TextLink>
          <h1 className={styles.pageTitle}>{title}</h1>
          <p className={styles.meta}>
            {KIND_LABELS[draft.kind] ?? draft.kind}
            {template === undefined ? "" : ` · ${template.label}`}
            {reply === undefined ? null : <> · Version {String(reply.version)} </>}{" "}
            {reply === undefined ? null : <StatePill state={state} />}
          </p>
        </div>
        {moves.length === 0 ? null : (
          <div className={styles.actions} role="group" aria-label="Status">
            {moves.map((m) => (
              <Button
                key={m}
                variant={m === "publish" ? "primary" : "secondary"}
                isDisabled={busy || dirty}
                onPress={() => void move(m)}
              >
                {MOVE_LABELS[m]}
              </Button>
            ))}
          </div>
        )}
      </div>
      {moves.length > 0 && dirty ? (
        <p className={styles.meta}>Save or discard your changes before changing the status.</p>
      ) : null}
      {reply === undefined ? null : (
        <ElsewhereNote
          siteId={props.siteId}
          recordId={reply.record.id}
          recordSiteId={reply.record.siteId}
        />
      )}
      {reply?.staffOnlyImport !== undefined && state !== "published" ? (
        <Note tone="amber">
          {reply.staffOnlyImport.above
            ? STAFF_ONLY_ABOVE
            : can.publish
              ? `${STAFF_ONLY_UNIT} You will be asked to confirm that you have read it when you publish it.`
              : `${STAFF_ONLY_UNIT} Someone who may publish has to confirm that they have read it first.`}
        </Note>
      ) : null}
      <ConfirmPanel
        isOpen={askStaffOnly}
        title="Publish a unit that was marked staff-only?"
        confirmLabel="I have read it. Publish"
        cancelLabel="Don't publish"
        busy={busy}
        onCancel={() => {
          setAskStaffOnly(false);
        }}
        onConfirm={() => {
          setAskStaffOnly(false);
          void move("publish", true);
        }}
      >
        <p>
          The finding aid this unit was imported from marked it staff-only. Its title, dates, names,
          identifiers and links are in ordinary fields, so publishing puts them on the public site.
          Your confirmation is kept in the record's history with your name.
        </p>
      </ConfirmPanel>
      <ConfirmPanel
        isOpen={askNoCaptions.length > 0}
        title={t("records.no_captions.title")}
        confirmLabel={t("records.no_captions.confirm")}
        cancelLabel={t("records.no_captions.cancel")}
        busy={busy}
        onCancel={() => {
          setAskNoCaptions([]);
        }}
        onConfirm={() => {
          setAskNoCaptions([]);
          void move("publish", noCaptionsStaffOnly, true);
        }}
      >
        <p>{t("records.no_captions.lead")}</p>
        <ul>
          {askNoCaptions.map((said, n) => (
            <li key={n}>{said}</li>
          ))}
        </ul>
      </ConfirmPanel>
      {reviewFirst ? <p className={styles.meta}>{REVIEW_FIRST}</p> : null}
      {unmapped && (state === "published" || can.publish) ? (
        <Note tone="amber">
          {state === "published"
            ? "This record is published, but no public site shows it yet: its template has no Dublin Core mapping that fits it."
            : "If you publish this record, no public site will show it yet: its template has no Dublin Core mapping that fits it."}{" "}
          Someone who may change templates can fix this under Settings, Templates.
        </Note>
      ) : null}

      <div aria-live="polite">
        {props.status === undefined ? null : (
          <Note tone={props.status.tone} alert={props.status.tone === "amber"}>
            {props.status.text}
          </Note>
        )}
        {moveIssues.length === 0 ? null : (
          <ul className={styles.issues}>
            {moveIssues.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        )}
      </div>

      {/* In sight even while this screen waits hidden behind a site's password page (S-099). */}
      {(() => {
        const leave = (
          <ConfirmPanel
            isOpen={blocker.state === "blocked"}
            title="Leave without saving?"
            confirmLabel="Leave and discard my changes"
            cancelLabel="Stay on this record"
            danger
            onCancel={() => {
              blocker.reset?.();
            }}
            onConfirm={() => {
              blocker.proceed?.();
            }}
          >
            <p>You have changes to this record that are not saved.</p>
          </ConfirmPanel>
        );
        return promptPlace === null ? leave : createPortal(leave, promptPlace);
      })()}
      <ConfirmPanel
        isOpen={propose !== undefined}
        title="Propose this change for review?"
        confirmLabel="Propose this change"
        cancelLabel="Not now"
        busy={busy}
        onCancel={() => {
          setPropose(undefined);
        }}
        onConfirm={() => {
          void proposeNow();
        }}
      >
        <p>
          This record is published, and this organization reviews changes before they reach the
          public site. Your change was not saved. Propose it, and someone who may publish here
          approves or rejects it; until then the published record stays as it is and your changes
          stay on this screen.
        </p>
        <TextInput
          label="Why this change is needed (optional)"
          value={propose?.reason ?? ""}
          onChange={(reason) => {
            setPropose({ reason });
          }}
          multiline
          maxLength={2000}
          help="The reviewer sees this with your change."
        />
        {propose?.problem === undefined ? null : (
          <Note tone="amber" alert>
            {propose.problem}
          </Note>
        )}
      </ConfirmPanel>
      {conflict === undefined ? null : (
        <div className={styles.panel} role="alert">
          <Note tone="amber">
            Someone else changed this record since you opened it
            {conflict.changed.length === 0 ? "" : ` (${conflict.changed.join(", ")})`}. Nothing was
            overwritten, and your changes here are not saved.
          </Note>
          <div className={styles.actions}>
            <Button variant="dark" onPress={() => void reload()}>
              Reload the latest version
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setConflict(undefined);
              }}
            >
              Keep my changes on screen
            </Button>
          </div>
          <p className={styles.meta}>
            Reloading discards your changes. To keep them, copy them first, reload, then make them
            again.
          </p>
        </div>
      )}

      {props.templateMissing ? (
        <Note tone="amber">
          This record's template can't be read, so its fields can't be edited here.
        </Note>
      ) : null}

      <div className={reply !== undefined && can.history ? styles.layout : undefined}>
        <form className={styles.panel} onSubmit={(e) => void save(e)} aria-label="Record">
          {readOnly ? (
            <Note tone="blue">You can read this record. Your role doesn't include editing it.</Note>
          ) : null}
          {formProblems.length === 0 ? null : (
            <ul className={styles.issues} role="alert">
              {formProblems.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
          <div className={styles.grid}>
            <TextInput
              className={styles.wide}
              label="Title (required)"
              value={draft.title}
              isRequired
              isReadOnly={readOnly}
              onChange={(v) => {
                update({ title: v });
              }}
              onBlur={() => {
                touch("title");
              }}
              errors={shownErrors("title")}
              maxLength={1000}
            />
            {typeOptions.length === 0 && draft.recordTypeKey === "" ? null : (
              <Choice
                label="Record type"
                value={draft.recordTypeKey}
                isDisabled={readOnly}
                errors={shownErrors("recordTypeKey")}
                onChange={(v) => {
                  update({ recordTypeKey: v });
                  touch("recordTypeKey");
                }}
                options={[
                  { id: "", label: "No type" },
                  ...typeOptions.map((t) => ({ id: t.key, label: t.label })),
                  ...(draft.recordTypeKey !== "" &&
                  !typeOptions.some((t) => t.key === draft.recordTypeKey)
                    ? [{ id: draft.recordTypeKey, label: draft.recordTypeKey }]
                    : []),
                ]}
              />
            )}
            {draft.kind === "archival_unit" ? (
              <>
                <Choice
                  label="Level (required)"
                  value={draft.level}
                  isDisabled={readOnly}
                  help="Fonds holds everything from one source; series, collection, file and item sit below."
                  errors={shownErrors("level")}
                  onChange={(v) => {
                    update({ level: v });
                    touch("level");
                  }}
                  options={LEVELS.map((l) => ({
                    id: l,
                    label: l.charAt(0).toUpperCase() + l.slice(1),
                  }))}
                />
                <TextInput
                  label="Filed under (record ID)"
                  help="The ID of the unit this one sits in. Leave empty for a fonds."
                  value={draft.parentId}
                  isReadOnly={readOnly}
                  onChange={(v) => {
                    update({ parentId: v });
                  }}
                  onBlur={() => {
                    touch("parentId");
                  }}
                  errors={shownErrors("parentId")}
                />
              </>
            ) : null}
            {draft.kind === "object" ? (
              <TextInput
                label="Filed in collection (record ID)"
                help="The ID of the one collection, series, file or fonds this item belongs to. Leave empty if it is in none. The Collections screen and batch filing file items too."
                value={draft.parentId}
                isReadOnly={readOnly}
                onChange={(v) => {
                  update({ parentId: v });
                }}
                onBlur={() => {
                  touch("parentId");
                }}
                errors={shownErrors("parentId")}
              />
            ) : null}
            {draft.kind === "digital_asset" ? (
              <>
                <TextInput
                  label="File type (required)"
                  help="The media type, such as image/tiff or audio/wav."
                  value={draft.mediaType}
                  isReadOnly={readOnly}
                  onChange={(v) => {
                    update({ mediaType: v });
                  }}
                  onBlur={() => {
                    touch("mediaType");
                  }}
                  errors={shownErrors("mediaType")}
                />
                <TextInput
                  label="Scan of (record ID)"
                  help="The ID of the record this file is a scan or recording of, if any."
                  value={draft.represents}
                  isReadOnly={readOnly}
                  onChange={(v) => {
                    update({ represents: v });
                  }}
                  onBlur={() => {
                    touch("represents");
                  }}
                  errors={shownErrors("represents")}
                />
                {/^[0-9a-f-]{36}$/.test(draft.represents.trim()) ? (
                  <TextLink href={`/sites/${props.siteId}/records/${draft.represents.trim()}`}>
                    Open the item this is a scan of
                  </TextLink>
                ) : null}
              </>
            ) : null}
            {draft.kind === "agent" ? (
              <Choice
                label="Person, family or organization"
                value={draft.agentType}
                isDisabled={readOnly}
                errors={shownErrors("agentType")}
                onChange={(v) => {
                  update({ agentType: v });
                  touch("agentType");
                }}
                options={AGENT_TYPES.map((a) => ({
                  id: a,
                  label: a.charAt(0).toUpperCase() + a.slice(1),
                }))}
              />
            ) : null}
            {draft.kind === "agent" && !readOnly ? (
              <NameComposer
                agentType={draft.agentType}
                onUse={(name) => {
                  update({ title: name });
                  touch("title");
                }}
              />
            ) : null}
            {draft.kind === "place" ? (
              <>
                <TextInput
                  label="Latitude"
                  help="Decimal degrees, such as 29.46."
                  value={draft.lat}
                  isReadOnly={readOnly}
                  onChange={(v) => {
                    update({ lat: v });
                  }}
                  onBlur={() => {
                    touch("coordinates");
                  }}
                  errors={shownErrors("coordinates")}
                />
                <TextInput
                  label="Longitude"
                  help="Decimal degrees, such as -95.05."
                  value={draft.lng}
                  isReadOnly={readOnly}
                  onChange={(v) => {
                    update({ lng: v });
                  }}
                  onBlur={() => {
                    touch("coordinates");
                  }}
                />
              </>
            ) : null}
            {screen !== undefined ? (
              <div className={styles.screenNote}>
                <span>
                  {allFields
                    ? `Showing every field. The ${screen.label} form shows ${String(screen.fields.length)} of them.`
                    : `Showing the ${screen.label} form. Other fields keep their values.`}
                </span>
                <Button
                  variant="link"
                  onPress={() => {
                    setAllFields((all) => !all);
                  }}
                >
                  {allFields ? `Show the ${screen.label} form` : "Show all fields"}
                </Button>
              </div>
            ) : null}
            {/* Copy cataloguing (T-149b, D-476): a book's form, look-ups on. */}
            {!readOnly && template !== undefined && isBookForm(template) ? (
              <BookLookup
                siteId={siteId}
                template={template}
                onFill={(book, replace) => {
                  setDraft((d) => ({ ...d, ...filledFrom(book, template, d, replace) }));
                }}
              />
            ) : null}
            {fieldsShown(
              template?.fields ?? [],
              screen,
              allFields,
              new Set([...revealed, ...withProblems]),
            ).map((field) => (
              <FieldInput
                key={field.key}
                field={field}
                siteId={siteId}
                value={draft.fields[field.key] ?? ""}
                isReadOnly={readOnly}
                errors={shownErrors(`fields.${field.key}`)}
                inherited={inheritedFor(field.key)}
                onChange={(value) => {
                  setDraft((d) => ({ ...d, fields: { ...d.fields, [field.key]: value } }));
                }}
                onBlur={() => {
                  touch(`fields.${field.key}`);
                }}
              />
            ))}
          </div>

          {readOnly || props.templateMissing ? null : (
            <>
              {state === "published" ? (
                <Note tone="amber">
                  This record is published. When you save, your changes appear on the public site
                  straight away.
                </Note>
              ) : null}
              <div className={styles.actions}>
                <Button variant="primary" type="submit" isDisabled={busy || (!dirty && !creating)}>
                  {creating
                    ? "Save as a draft"
                    : state === "published"
                      ? "Save and update the public site"
                      : "Save changes"}
                </Button>
                {dirty ? (
                  <Button
                    variant="secondary"
                    isDisabled={busy}
                    onPress={() => {
                      setDraft(start);
                      setIssues([]);
                      setTouched(new Set());
                      setShowAll(false);
                    }}
                  >
                    Discard changes
                  </Button>
                ) : null}
                {busy ? <span role="status">Working…</span> : null}
              </div>
            </>
          )}

          {reply !== undefined && can.edit && reply.record.kind !== "digital_asset" ? (
            <div className={styles.actions}>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  void duplicate();
                }}
              >
                Duplicate this record
              </Button>
              <span className={styles.meta}>
                A new draft with the same fields, without identifiers or files.
              </span>
            </div>
          ) : null}
          {reply !== undefined && can.delete ? (
            <div className={styles.actions}>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  setAskDelete(true);
                }}
              >
                Delete this record
              </Button>
              {state === "published" ? (
                <span className={styles.meta}>A published record must be unpublished first.</span>
              ) : null}
            </div>
          ) : null}
          <ConfirmPanel
            isOpen={askDelete}
            title="Delete this record?"
            confirmLabel="Delete the record"
            danger
            busy={busy}
            onCancel={() => {
              setAskDelete(false);
            }}
            onConfirm={() => void remove()}
          >
            <p>
              It disappears from the catalog. Its history is kept, but only a system manager can see
              it.
            </p>
          </ConfirmPanel>
        </form>

        {reply !== undefined && can.edit ? (
          <SharingPanel
            key={reply.record.id}
            siteId={siteId}
            recordId={reply.record.id}
            published={state === "published"}
          />
        ) : null}

        {/* "Show on these sites" (T-122, D-288): the server says which ticks the person may change. */}
        {reply !== undefined && (can.edit || can.publish) ? (
          <SiteShowingsPanel
            key={`${reply.record.id}-sites`}
            siteId={siteId}
            recordId={reply.record.id}
            published={state === "published"}
          />
        ) : null}

        {/* "Hide from the public" (T-132b, D-403): the server says who may hide or show it. */}
        {reply?.record.kind === "digital_asset" && (can.edit || can.publish) ? (
          <HiddenAssetPanel
            key={`${reply.record.id}-hidden`}
            siteId={siteId}
            recordId={reply.record.id}
          />
        ) : null}

        {/* Turning and fixing the pictures (S-437c, D-430): the server says who may. */}
        {reply?.record.kind === "digital_asset" && can.edit ? (
          <Suspense fallback={null}>
            <ImageAdjustmentsPanel
              key={`${reply.record.id}-adjust`}
              siteId={siteId}
              recordId={reply.record.id}
            />
          </Suspense>
        ) : null}

        {/* Picture size and watermark (T-158b2, D-436): the server says who may change them. */}
        {reply !== undefined &&
        ["digital_asset", "object", "archival_unit"].includes(reply.record.kind) &&
        (can.edit || can.publish) ? (
          <Suspense fallback={null}>
            <ImageRightsPanel
              key={`${reply.record.id}-image-rights`}
              siteId={siteId}
              target={{ recordId: reply.record.id }}
            />
          </Suspense>
        ) : null}
        {/* Its cultural protocol (T-172d, D-507): CulturalProtocolPanel.tsx is built and
            tested but not shown yet, so the admin stays within its budget (D-508, S-508). */}

        {/* The sign-in screens' pictures (T-124k2, D-409): system managers only (the server says). */}
        {reply?.record.kind === "digital_asset" ? (
          <SignInPicturePanel
            key={`${reply.record.id}-sign-in`}
            siteId={siteId}
            recordId={reply.record.id}
          />
        ) : null}

        {reply?.record.kind === "digital_asset" ? (
          <FilesPanel
            siteId={siteId}
            recordId={reply.record.id}
            version={reply.version}
            canUpload={can.edit}
            canPublish={can.publish}
            published={state === "published"}
          />
        ) : null}

        {/* An item's files (D-224): each kept as a scan that represents it. */}
        {reply !== undefined &&
        (reply.record.kind === "object" || reply.record.kind === "archival_unit") ? (
          <ItemFiles
            siteId={siteId}
            recordId={reply.record.id}
            {...(reply.record.templateKey === undefined
              ? {}
              : { templateKey: reply.record.templateKey })}
            canAdd={can.edit}
            published={state === "published"}
          />
        ) : null}

        {reply?.record.kind === "archival_unit" && can.edit ? (
          <p>
            <TextLink href={`/sites/${siteId}/records/${reply.record.id}/rapid-entry`}>
              Add many records below this one
            </TextLink>
          </p>
        ) : null}
        {reply?.record.kind === "archival_unit" ? <EadPanel recordId={reply.record.id} /> : null}
        {reply?.record.kind === "agent" ? <EacCpfPanel recordId={reply.record.id} /> : null}
        {reply === undefined ? null : <StoragePanel recordId={reply.record.id} />}

        {/* The deed of gift of the accession that produced it (T-066b): only for people who work with donors. */}
        {reply !== undefined ? (
          <DeedOfGiftPanel
            key={`deed-${reply.record.id}`}
            recordId={reply.record.id}
            siteId={siteId}
          />
        ) : null}

        {/* Its exhibition history (T-154b): only exhibitions the person sees whole. */}
        {reply !== undefined ? <RecordExhibitions recordId={reply.record.id} /> : null}

        {/* What was done to it and when (T-159b1, D-331): staff who may view it read, editors add. */}
        {reply !== undefined ? (
          <RecordEvents
            key={`events-${reply.record.id}`}
            recordId={reply.record.id}
            canAdd={can.edit}
            userId={props.userId}
          />
        ) : null}

        {/* Its treatments, valuations and policies (T-170d1): each panel only when the server answers. */}
        {reply !== undefined &&
        (reply.record.kind === "object" || reply.record.kind === "archival_unit") ? (
          <RecordConservationLazy
            key={`conservation-${reply.record.id}`}
            recordId={reply.record.id}
            canEdit={can.edit}
            canPublish={can.publish}
            userId={props.userId}
            siteId={props.siteId}
          />
        ) : null}

        {/* Its assessments (T-134, D-405): staff who may view it read, editors add. */}
        {reply !== undefined &&
        (reply.record.kind === "object" || reply.record.kind === "archival_unit") ? (
          <TargetAssessments
            key={`assessments-${reply.record.id}`}
            target={{ recordId: reply.record.id }}
            canAdd={can.edit}
            userId={props.userId}
          />
        ) : null}

        {/* People tagged in its photos (T-195c, D-471): only when it has images or tags. */}
        {reply !== undefined &&
        (reply.record.kind === "object" ||
          reply.record.kind === "archival_unit" ||
          reply.record.kind === "digital_asset") ? (
          <>
            {besideMessage === undefined ? null : (
              <ItemMessageBeside
                siteId={siteId}
                recordId={reply.record.id}
                messageId={besideMessage}
              />
            )}
            <PhotoTagger
              key={`tags-${reply.record.id}`}
              siteId={siteId}
              recordId={reply.record.id}
              kind={reply.record.kind}
              title={reply.record.title}
              canEdit={can.edit}
              fromMessage={
                besideMessage === undefined ? undefined : { siteId, messageId: besideMessage }
              }
            />
          </>
        ) : null}

        {/* What visitors sent about it (T-196b): only when there is something to read. */}
        {reply !== undefined ? (
          <ItemMessageCount
            key={`messages-${reply.record.id}`}
            siteId={siteId}
            recordId={reply.record.id}
          />
        ) : null}

        {/* Its working stage (T-193b, D-470): only when a stage set applies to it. */}
        {reply !== undefined ? (
          <StagePanel
            key={`stage-${reply.record.id}`}
            siteId={siteId}
            recordId={reply.record.id}
            template={template}
            userId={props.userId}
          />
        ) : null}

        {reply !== undefined && can.history ? (
          <HistoryPanel
            siteId={siteId}
            recordId={reply.record.id}
            currentVersion={reply.version}
            template={template}
            userId={props.userId}
            canRestore={can.edit}
            dirty={dirty}
            onConflict={() => {
              setConflict({ changed: [] });
            }}
            onRestored={(version) => {
              setStatus({
                tone: "green",
                text: `Restored. The record is now at version ${String(version)}.`,
              });
            }}
          />
        ) : null}
      </div>
    </>
  );
}
