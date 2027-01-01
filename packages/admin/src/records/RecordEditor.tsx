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
 * - Each kind of record has its own facts first and its own tabs (T-204i): a
 *   collection what is in it and its finding aid; a person, place or event
 *   the records that use it, and a person also who they are related to and,
 *   for people who work with donors, their contact details.
 * - Under the title, tabs (S-620): Details (the form and the panels about the
 *   object itself), then Files, Text (S-624: page text and volunteer
 *   transcription; the open file in `?file=`), Access and rights, Images, Community,
 *   Donation, Workflow and History, each only when it has something for this
 *   record. The open tab is in the address (`?tab=`); an old link to a panel
 *   opens its tab. A tab's panels load when it is first opened and then stay
 *   mounted, so switching never loses edits; Details shows a dot while the
 *   form has unsaved changes.
 *
 * Record text is shown as text only. The page's address holds nothing but
 * the record's ID, the open tab and the file whose text is open.
 */
import { RecordEvents } from "../events/RecordEvents";
import { TargetAssessments } from "../assessments/Assessments";
import { CarePanelLazy, ConditionPanelLazy } from "../care/lazy";
import { SalvagePanelLazy } from "../emergency/lazy";
import { RecordIncidentsLazy } from "../incidents/lazy";
import { PrintRecordsLazy } from "../printing/lazy";
import type { DeletionQuestion, FilesAnswer } from "./DeleteWithFiles";
import { RecordRightsLazy } from "../rights/lazy";
import { RecordCopiesLazy } from "../reproductions/lazy";
import { RecordConservationLazy } from "../conservation/lazy";
import { ReportSharesLazy } from "../reportshares/lazy";
import { RecordExhibitions } from "../exhibitions/Exhibitions";
import { NameComposer } from "./NameComposer";
import { useMe } from "../frame/useMe";
import {
  Suspense,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Link, useBlocker, useLocation, useNavigate, useSearchParams } from "react-router";
import { isSessionEnding, useUnsavedChanges } from "../idle/unsaved";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuthorityUses } from "../authorities/queries";
import { LEVEL_NAMES, useCollectionUnit } from "../collections/queries";
import { ApiError, api, problemText } from "../api";
import { t } from "../i18n";
import { ItemWizardsLazy, UseWizardLazy } from "../wizard/lazy";
import { withTranslations } from "../languageNames";
import { KeptPromptPlace } from "../frame/kept";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import { Choice, ConfirmPanel, StatePill, TextInput } from "./controls";
import { FieldInput } from "./FieldInput";
import { PageUseList, readPageUses, type PageUses } from "./PageUses";
import {
  EmptyFields,
  FieldLine,
  FieldTags,
  NamedRecord,
  OpenedField,
  keepEveryFieldOpen,
  lineText,
  readEveryFieldOpen,
  type EmptyField,
} from "./FieldLines";
import { ViewOnPublicSite } from "./ViewOnPublicSite";
import { PanelLines } from "./RecordPanel";
import { KeyFacts } from "./KeyFacts";
import { ItemPhotos, useItemPhotos } from "./ItemPhotos";
import photoStyles from "./ItemPhotos.module.css";
import { PLAYABLE, servable, type StoredFileEntry } from "./FilesPanel";
import { RecordingTop } from "./RecordingTop";
import { StoragePanel } from "../storage/StoragePanel";
import { EadPanel } from "./EadPanel";
import { RecordBagLazy } from "./RecordBagLazy";
import { EacCpfPanel } from "./EacCpfPanel";
import { BookLookup, filledFrom, isBookForm } from "./BookLookup";
import { PhotoTagger } from "../phototags/PhotoTagger";
import { ItemMessageBeside, ItemMessageCount } from "../itemmessages/lazy";
import { deedOfGiftKey, readDeedOfGift } from "../accessions/queries";
import { recordStageKey, type RecordStageView } from "../stages/model";
import { tabRowKeys } from "../components/tabRow";
import {
  AGENT_TYPES,
  KIND_LABELS,
  LEVELS,
  MOVE_LABELS,
  REVIEW_FIRST,
  differenceLabel,
  draftOf,
  fieldsShown,
  formValueOf,
  issueTarget,
  issuesByTarget,
  storedValueOf,
  valueText,
  issuesIn,
  onlyHoldsNumbers,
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
  PLACE_CERTAINTY_KEY,
  type FieldDefinition,
} from "./model";
import {
  calculated,
  hiddenKeys,
  ruleOf,
  ruleText,
  smartRecord,
  translatedField,
} from "./smartFields";
import {
  approvalStepKey,
  mappingFits,
  proposalsKey,
  proposeChange,
  filesKey,
  hasPages,
  recordKey,
  transcriptionKey,
  useApprovalStep,
  useDublinCoreMapping,
  useRecord,
  useRecordTypes,
  useSiteAbilities,
  useTemplates,
} from "./queries";
import styles from "./Records.module.css";
import { MissingNote } from "../inventories/MissingNote";
import { lazyPart } from "../lazyScreen";

/** Turning and fixing pictures (S-437c): its own chunk, loaded on a digital asset's screen. */
const RecordMenu = lazyPart(() => import("./RecordMenu"));
const ImageAdjustmentsPanel = lazyPart(() =>
  import("./ImageAdjustmentsPanel").then((m) => ({ default: m.ImageAdjustmentsPanel })),
);
/** An old map laid over today's (T-215): its own chunk, loaded where there may be pictures. */
const OldMapPanel = lazyPart(() =>
  import("./OldMapPanel").then((m) => ({ default: m.OldMapPanel })),
);
/** Picture size and watermark (T-158b2): its own chunk, loaded where it is shown. */
const ImageRightsPanel = lazyPart(() =>
  import("./ImageRightsPanel").then((m) => ({ default: m.ImageRightsPanel })),
);
// Loaded when shown, outside the admin's first load (S-508 on S-546).
const CulturalLabelsPanel = lazyPart(() =>
  import("./CulturalLabelsPanel").then((m) => ({ default: m.CulturalLabelsPanel })),
);
const CommunityRecordsPanel = lazyPart(() =>
  import("./CommunityRecordsPanel").then((m) => ({ default: m.CommunityRecordsPanel })),
);
const NagpraPanel = lazyPart(() =>
  import("./NagpraPanel").then((m) => ({ default: m.NagpraPanel })),
);
const CulturalProtocolPanel = lazyPart(() =>
  import("./CulturalProtocolPanel").then((m) => ({ default: m.CulturalProtocolPanel })),
);
// The panels of the tabs after Details (S-620): each loaded when its tab is first opened.
const FilesPanel = lazyPart(() => import("./FilesPanel").then((m) => ({ default: m.FilesPanel })));
const DeleteWithFiles = lazyPart(() => import("./DeleteWithFiles"));
const ItemFiles = lazyPart(() => import("./ItemFiles").then((m) => ({ default: m.ItemFiles })));
const TextTab = lazyPart(() => import("./TextTab"));
const HiddenAssetPanel = lazyPart(() =>
  import("./HiddenAssetPanel").then((m) => ({ default: m.HiddenAssetPanel })),
);
// A record's own position on a map (S-493): loaded when shown.
const PlacePoint = lazyPart(() => import("./PlacePoint").then((m) => ({ default: m.PlacePoint })));
const PositionPanel = lazyPart(() =>
  import("./PositionPanel").then((m) => ({ default: m.PositionPanel })),
);
const SignInPicturePanel = lazyPart(() =>
  import("./SignInPicturePanel").then((m) => ({ default: m.SignInPicturePanel })),
);
const HistoryPanel = lazyPart(() =>
  import("./HistoryPanel").then((m) => ({ default: m.HistoryPanel })),
);
const StagePanel = lazyPart(() =>
  import("../stages/StagePanel").then((m) => ({ default: m.StagePanel })),
);
const SharingPanel = lazyPart(() =>
  import("../shares/SharingPanel").then((m) => ({ default: m.SharingPanel })),
);
const SiteShowingsPanel = lazyPart(() =>
  import("../shares/SiteShowingsPanel").then((m) => ({ default: m.SiteShowingsPanel })),
);
const DeedOfGiftPanel = lazyPart(() =>
  import("../accessions/DeedScans").then((m) => ({ default: m.DeedOfGiftPanel })),
);

// The tabs of a collection, a person, a place or an event (T-204i).
const AuthorityScreen = lazyPart(() =>
  import("../authorities/AuthorityScreen").then((m) => ({ default: m.AuthorityScreen })),
);
const CollectionScreen = lazyPart(() =>
  import("../collections/Collections").then((m) => ({ default: m.CollectionScreen })),
);
const DonorDetails = lazyPart(() =>
  import("../accessions/Donors").then((m) => ({ default: m.DonorDetails })),
);

/** The record editor's tabs (S-620), in order. */
export const RECORD_TABS = [
  "details",
  "parts",
  "aid",
  "related",
  "used",
  "files",
  "text",
  "care",
  "access",
  "donation",
  "workflow",
  "history",
] as const;
export type RecordTab = (typeof RECORD_TABS)[number];

function tabLabel(tab: RecordTab, kind: string | undefined): string {
  switch (tab) {
    case "details":
      return t("records.tabs.details");
    case "parts":
      return t("records.tabs.parts");
    case "aid":
      return t("records.tabs.aid");
    case "related":
      return t("records.tabs.related");
    case "used":
      return t("records.tabs.used");
    case "files":
      return t("records.tabs.files");
    case "text":
      return t("records.tabs.text");
    case "care":
      return t("records.tabs.care");
    case "access":
      return t("records.tabs.access");
    case "donation":
      return kind === "agent" ? t("records.tabs.donor") : t("records.tabs.donation");
    case "workflow":
      return t("records.tabs.workflow");
    case "history":
      return t("records.tabs.history");
  }
}

/**
 * The tabs a record has (S-620): each only when it has something for this
 * kind of record and this person, by the same rules its panels show by.
 * A new record has its details only.
 */
export function recordTabs(
  kind: string | undefined,
  has: {
    readonly deed: boolean;
    readonly stage: boolean;
    /** A digital asset has a page image or PDF (S-624). */
    readonly pages?: boolean;
    /** Volunteer transcription has something for this person (open, or theirs to open). */
    readonly transcription?: boolean;
    /** What uses a person, place or event was answered (T-204i). */
    readonly uses?: boolean;
    /** The person works with donors: someone's contact details. */
    readonly donors?: boolean;
  },
): RecordTab[] {
  if (kind === undefined) return ["details"];
  const shown: Record<RecordTab, boolean> = {
    details: true,
    parts: kind === "archival_unit",
    aid: kind === "archival_unit",
    related: kind === "agent" && has.uses === true,
    used: ["agent", "place", "event"].includes(kind) && has.uses === true,
    // A digital asset's files, or an item's scans.
    files: ["digital_asset", "object", "archival_unit"].includes(kind),
    // Page text (S-624): a digital asset's page images and PDFs; volunteer
    // transcription for every other kind.
    text: kind === "digital_asset" ? has.pages === true : has.transcription === true,
    // Where it is kept and the care it is given: anything but a person or a place (T-204b).
    care: kind !== "agent" && kind !== "place",
    // Cultural labels and NAGPRA's handling instructions are for anyone who sees the record.
    access: true,
    donation: kind === "agent" ? has.donors === true : has.deed,
    // Exhibitions, shared reports and the working stage.
    workflow: has.stage || ["digital_asset", "object", "archival_unit"].includes(kind),
    // What was done to it is for anyone who sees the record; its versions by permission.
    history: true,
  };
  return RECORD_TABS.filter((tab) => shown[tab]);
}

/** Tabs that joined others (T-204b), for saved links: the pictures' and the community's. */
const MOVED_TABS: Readonly<Record<string, RecordTab>> = { images: "files", community: "access" };

/** The tab an address asks for, by today's name or the one it had before T-204b. */
export function tabOfName(name: string | null): RecordTab | undefined {
  if (name === null) return undefined;
  if (Object.hasOwn(MOVED_TABS, name)) return MOVED_TABS[name];
  return (RECORD_TABS as readonly string[]).includes(name) ? (name as RecordTab) : undefined;
}

/** Old links to a panel (its heading's anchor, or a recording's moment) open its tab. */
export function tabOfHash(hash: string): RecordTab | undefined {
  if (hash.startsWith("#play=")) return "files";
  const anchor = hash.replace(/^#/, "");
  if (["files-title", "item-files-title"].includes(anchor)) return "files";
  if (anchor === "transcription-title") return "text";
  if (anchor === "history-title") return "history";
  if (anchor === "nagpra-title") return "access";
  if (anchor === "storage-title") return "care";
  return tabOfName(anchor);
}

interface Status {
  readonly tone: "green" | "amber" | "blue";
  readonly text: string;
}

/** An imported unit its finding aid marked staff-only, not yet confirmed (S-096b, D-188). */
const STAFF_ONLY_UNIT = () => t("admin.records.record_editor.the_finding_aid_this_unit_was");
/** A unit under one that is marked and unconfirmed: its inherited values would go public. */
const STAFF_ONLY_ABOVE = () => t("admin.records.record_editor.a_unit_above_this_one_was");

/** After publishing a record whose template has no Dublin Core mapping (D-096). */
const PUBLISHED_UNSHOWN = () => t("admin.records.record_editor.published_but_no_public_site_shows");

/** A person, a family or an organization, in words; nothing before one is chosen. */
const agentTypeName = (type: string): string =>
  (AGENT_TYPES as readonly string[]).includes(type) ? t(`card.kind.${type}`) : type;

const MOVE_DONE: Readonly<Record<WorkflowMove, string>> = {
  get "submit-for-review"() {
    return t("admin.records.record_editor.sent_for_review");
  },
  get "return-to-draft"() {
    return t("admin.records.record_editor.returned_to_draft");
  },
  get publish() {
    return t("admin.records.record_editor.published_it_is_on_the_public");
  },
  get withdraw() {
    return t("admin.records.record_editor.unpublished_it_is_off_the_public");
  },
};

/** While a tab's panels are being fetched (S-3710). */
function TabWaiting() {
  return <p className={styles.meta}>{t("common.loading")}</p>;
}

/** What a tab with nothing in it says: that it is loading, until everything it asked for is here (S-3710). */
function TabEmpty() {
  const [settled, setSettled] = useState(false);
  const asking = useIsFetching() > 0;
  useEffect(() => {
    if (asking || settled) return undefined;
    // A moment's grace: a panel asks for its own once it is drawn.
    const wait = setTimeout(() => {
      setSettled(true);
    }, 150);
    return () => {
      clearTimeout(wait);
    };
  }, [asking, settled]);
  return (
    <p className={styles.tabEmpty}>{settled ? t("records.tabs.nothing") : t("common.loading")}</p>
  );
}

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
    return <p role="status">{t("admin.records.record_editor.loading_the_record")}</p>;
  }
  if (record.isError) {
    const missing = record.error instanceof ApiError && record.error.status === 404;
    return (
      <>
        <BackLink href={`/sites/${props.siteId}`}>
          {t("admin.records.record_editor.back_to_item_records")}
        </BackLink>
        <h1 className={styles.pageTitle}>
          {missing
            ? t("admin.records.record_editor.record_not_found")
            : t("admin.records.record_editor.record_not_loaded")}
        </h1>
        <Note tone="amber" alert>
          {missing
            ? t("admin.records.record_editor.there_is_no_such_record")
            : t("admin.records.record_editor.the_record_couldn_t_be_loaded", {
                problem: problemText(record.error),
              })}
        </Note>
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
      {t("admin.records.record_editor.this_record_lives_on_what", {
        what: home === undefined ? t("admin.records.record_editor.another_site") : home.siteName,
      })}{" "}
      {home === undefined ? null : (
        <TextLink href={`/sites/${home.siteId}/records/${encodeURIComponent(props.recordId)}`}>
          {t("admin.records.record_editor.open_it_there")}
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

  if (abilities.isPending || templates.isPending)
    return <p role="status">{t("admin.records.record_editor.loading")}</p>;
  if (abilities.isError || templates.isError) {
    return (
      <Note tone="amber" alert>
        {t("admin.records.record_editor.this_screen_couldn_t_be_loaded", {
          problem: problemText(abilities.error ?? templates.error),
        })}
      </Note>
    );
  }
  const kinds = abilities.data.createKinds;
  // Only a kind this person may make, whatever the address asked for.
  const kind = kinds.includes(askedKind) ? askedKind : "";
  if (kinds.length === 0) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.records.record_editor.catalog_an_item")}</h1>
        <Note tone="blue">{t("admin.records.record_editor.your_role_on_this_site")}</Note>
      </>
    );
  }
  /** "Use the wizard" (S-931a): a person's own, else the one that asks what it is. */
  const wizardFor = (k: string) => (
    <UseWizardLazy siteId={props.siteId} job={k === "agent" ? "add-person" : "add-item"} />
  );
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
      <>
        {wizardFor(begun.draft.kind)}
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
      </>
    );
  }
  const kindTypes = (types.data ?? []).filter((t) => t.kind === kind);
  const kindTemplates = templates.data.filter((t) => t.template.appliesTo.includes(kind));
  const chosenTemplate =
    kindTemplates.find((t) => t.key === templateKey) ??
    kindTemplates.find(
      (t) => t.key === kindTypes.find((x) => x.key === typeKey)?.defaultTemplateKey,
    ) ??
    // The plain type of this kind ("Museum object", "Place") before a special one (S-3160).
    kindTemplates.find(
      (t) => t.key === kindTypes.find((x) => x.key === kind)?.defaultTemplateKey,
    ) ??
    kindTemplates[0];

  return (
    <>
      <BackLink href={`/sites/${props.siteId}`}>
        {t("common.back_to", { place: t("admin.records.record_editor.item_records") })}
      </BackLink>
      <div>
        <h1 className={styles.pageTitle}>{t("admin.records.record_editor.catalog_an_item")}</h1>
        <p className={styles.lead}>
          {t("admin.records.record_editor.choose_what_you_are_cataloging")}
        </p>
        {wizardFor(kind)}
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
          label={t("admin.records.record_editor.kind_of_record")}
          value={kind}
          isRequired
          onChange={(k) => {
            setKind(k);
            setTypeKey("");
            setTemplateKey("");
          }}
          options={kinds.map((k) => ({
            id: k,
            label: KIND_LABELS[k] ?? k,
            hint: t(`records.kind_hint.${k}`),
          }))}
        />
        {kindTypes.length === 0 ? null : (
          <Choice
            label={t("admin.records.record_editor.record_type")}
            value={typeKey}
            help={t("admin.records.record_editor.optional_your_organization_s_own")}
            onChange={(t) => {
              setTypeKey(t);
              setTemplateKey("");
            }}
            options={[
              { id: "", label: t("admin.records.record_editor.no_type") },
              ...kindTypes.map((t) => ({ id: t.key, label: t.label })),
            ]}
          />
        )}
        {kind === "" ? null : kindTemplates.length === 0 ? (
          <Note tone="amber">{t("admin.records.record_editor.there_is_no_template_for")}</Note>
        ) : (
          <Choice
            label={t("admin.records.record_editor.template")}
            value={chosenTemplate?.key ?? ""}
            help={t("admin.records.record_editor.the_fields_the_record_has")}
            onChange={setTemplateKey}
            options={kindTemplates.map((t) => ({ id: t.key, label: t.template.label }))}
          />
        )}
        <div>
          <Button variant="primary" type="submit" isDisabled={chosenTemplate === undefined}>
            {t("admin.records.record_editor.start_cataloging")}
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
  const [draft, putDraft] = useState<Draft>(start);
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [showAll, setShowAll] = useState(false);
  // A screen (T-155e) shows some fields first; "Show all fields" shows the rest.
  const screen = reply?.screen ?? props.screen;
  const [allFields, setAllFields] = useState(false);
  // A hidden field shown for a problem stays shown once fixed, so it doesn't vanish mid-edit.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  // Details as lines (T-204c): the fields opened to be changed, the last one
  // opened by hand (it takes the focus), and whether this browser opens them all.
  // A link to one field ("Find a match" on a card, S-2870) opens it.
  const askedField = search.get("field");
  const linkedField =
    askedField !== null && /^[a-z][a-z0-9_]{0,63}$/.test(askedField)
      ? `fields.${askedField}`
      : undefined;
  const [openFields, setOpenFields] = useState<ReadonlySet<string>>(
    () => new Set(linkedField === undefined ? [] : [linkedField]),
  );
  const [focusField, setFocusField] = useState<string | undefined>(linkedField);
  // The field just closed: its line's button has the focus again.
  const [closedField, setClosedField] = useState<string>();
  const [printing, setPrinting] = useState(false);
  const [askMissing, setAskMissing] = useState(false);
  const [everyField, setEveryField] = useState(readEveryFieldOpen);
  const [conflict, setConflict] = useState<{ changed: readonly string[] }>();
  const [moveIssues, setMoveIssues] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  // Nothing is typed into a form that is being saved (S-1696): the saved version
  // starts a fresh one, and what came in between would be gone without a word.
  const setDraft: typeof putDraft = (change) => {
    if (!busy) putDraft(change);
  };
  // Page text typed on the Text tab and not saved.
  const [textUnsaved, setTextUnsaved] = useState(false);
  // Copying the saved record while the form holds changes: asked first (S-1694).
  const [askDuplicate, setAskDuplicate] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  // The record holds ID numbers (S-717): asked again, to delete it with them.
  const [askDeleteNumbers, setAskDeleteNumbers] = useState(false);
  // The record has scans or files (S-929): what they are, asked before it is
  // deleted, and the answer, kept while its numbers are asked about.
  const [askFiles, setAskFiles] = useState<{ question: DeletionQuestion; changed: boolean }>();
  const [filesAnswer, setFilesAnswer] = useState<{ files: FilesAnswer; seen: string }>();
  // Publishing an imported staff-only unit asks first (S-096b, D-188).
  const [askStaffOnly, setAskStaffOnly] = useState(false);
  // Publishing with a recording that has no captions asks first (T-141e2):
  // the server's words for each recording, or nothing while not asking.
  // Pages and exhibits that use it (T-207i), said before it is unpublished or deleted.
  const [askUnpublish, setAskUnpublish] = useState<PageUses>();
  const [deleteUses, setDeleteUses] = useState<PageUses>();
  const [askNoCaptions, setAskNoCaptions] = useState<readonly string[]>([]);
  const [noCaptionsStaffOnly, setNoCaptionsStaffOnly] = useState(false);
  // A save the approval step held (S-098b): the offer to propose it instead,
  // with the reason typed so far and why the last try wasn't taken.
  const [propose, setPropose] = useState<{ reason: string; problem?: string }>();
  // The draft as it was proposed: on screen still, but no longer unsaved work.
  const [proposedAs, setProposedAs] = useState<Draft>();
  const lastChecked = useRef("");
  // Each check's number: an answer to an older one is dropped.
  const checks = useRef(0);
  const [toCheck, setToCheck] = useState(0);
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
  // A new record filled in by a wizard or a message is unsaved work before anything is typed (S-1694).
  const unsaved =
    dirty ||
    (creating &&
      template !== undefined &&
      !sameDraft(draft, newDraft(draft.kind, template, start.recordTypeKey), template));
  const readOnly = !can.edit;
  const fieldKeys = useMemo(() => new Set((template?.fields ?? []).map((f) => f.key)), [template]);
  // Smart forms (T-194b, D-612): the values as they would be saved, for the rules.
  const smartValues = useMemo(
    () =>
      (recordDraft(draft, template, reply?.record).fields ?? {}) as Readonly<
        Record<string, unknown>
      >,
    [draft, template, reply],
  );
  const hiddenNow = useMemo(() => hiddenKeys(template, smartValues), [template, smartValues]);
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

  const asLines = !creating && !everyField;
  // A place's point (T-210i): how sure it is stands beside the map while the
  // coordinates are open. A template may repeat the numbers as fields of its
  // own; a picked point fills those too, so the two never disagree.
  const certainty =
    draft.kind === "place" && !hiddenNow.has(PLACE_CERTAINTY_KEY)
      ? template?.fields.find((f) => f.key === PLACE_CERTAINTY_KEY && f.kind === "list")
      : undefined;
  const pointFields = ["latitude", "longitude"].filter((key) =>
    template?.fields.some((f) => f.key === key && f.kind === "number" && !f.repeatable),
  );
  // A field with a problem opens, and stays open once it is fixed.
  const troubled = !asLines ? [] : [...byTarget.keys()].filter((k) => shownErrors(k) !== undefined);
  if (troubled.some((k) => !openFields.has(k))) {
    setOpenFields(new Set([...openFields, ...troubled]));
  }
  /** Whether this field (or property) differs from what is saved. */
  const differs = (key: string): boolean => {
    if (key === "coordinates") return draft.lat !== start.lat || draft.lng !== start.lng;
    const fieldKey = key.startsWith("fields.") ? key.slice("fields.".length) : undefined;
    if (fieldKey === undefined) {
      return draft[key as keyof Draft] !== start[key as keyof Draft];
    }
    const field = template?.fields.find((f) => f.key === fieldKey);
    return (
      field !== undefined &&
      JSON.stringify(storedValueOf(field, draft.fields[fieldKey])) !==
        JSON.stringify(storedValueOf(field, start.fields[fieldKey]))
    );
  };
  const changes = !dirty
    ? 0
    : [
        ...["title", "recordTypeKey", "level", "parentId", "mediaType", "represents", "agentType"],
        "coordinates",
        ...(template?.fields ?? []).map((f) => `fields.${f.key}`),
      ].filter(differs).length;
  /** Back to a line, with what was typed; a field with a problem stays open. */
  const closeField = (key: string) => {
    setClosedField(key);
    setOpenFields((keys) => new Set([...keys].filter((k) => k !== key)));
  };
  /** Back to a line, with what is saved. */
  const cancelField = (key: string) => {
    setDraft((d) => {
      if (key === "coordinates") {
        // What was picked or chosen beside the point goes back with it (T-210i).
        const fields = { ...d.fields };
        for (const k of [...pointFields, ...(certainty === undefined ? [] : [certainty.key])]) {
          const saved = start.fields[k];
          if (saved === undefined) Reflect.deleteProperty(fields, k);
          else fields[k] = saved;
        }
        return { ...d, lat: start.lat, lng: start.lng, fields };
      }
      if (!key.startsWith("fields.")) return { ...d, [key]: start[key as keyof Draft] };
      const fieldKey = key.slice("fields.".length);
      const saved = start.fields[fieldKey];
      const others = Object.fromEntries(Object.entries(d.fields).filter(([k]) => k !== fieldKey));
      return { ...d, fields: saved === undefined ? others : { ...others, [fieldKey]: saved } };
    });
    // Its problem goes with what was typed, and comes back if the same is typed again.
    lastChecked.current = "";
    checks.current += 1;
    setIssues((all) => all.filter((i) => issueTarget(i, fieldKeys) !== key));
    closeField(key);
  };
  const openField = (key: string) => {
    setFocusField(key);
    setOpenFields((keys) => new Set([...keys, key]));
  };
  /** The empty fields met while the lines are drawn, offered under them. */
  const emptyFields: EmptyField[] = [];
  /**
   * A field as it is now: its input while every field is open, it was opened,
   * or the record is new; else a line, or a place among the empty ones.
   */
  const asLine = (
    key: string,
    label: string,
    value: ReactNode,
    input: ReactNode,
    how: {
      readonly staffOnly?: boolean;
      readonly required?: boolean;
      readonly fixed?: boolean;
    } = {},
  ): ReactNode => {
    if (!asLines) return input;
    if (openFields.has(key)) {
      return (
        <OpenedField
          key={key}
          label={label}
          focus={focusField === key}
          onDone={() => {
            closeField(key);
          }}
          onCancel={() => {
            cancelField(key);
          }}
        >
          {input}
        </OpenedField>
      );
    }
    const closed = readOnly || how.fixed === true;
    if (value === "" && how.required !== true) {
      if (!closed) emptyFields.push({ key, label });
      return null;
    }
    return (
      <FieldLine
        key={key}
        label={label}
        staffOnly={how.staffOnly === true}
        focus={closedField === key}
        onOpen={
          closed
            ? undefined
            : () => {
                openField(key);
              }
        }
      >
        {value === "" ? t("records.lines.needed") : value}
      </FieldLine>
    );
  };

  /** One of the template's fields, open. */
  const fieldInput = (field: FieldDefinition) => (
    <FieldInput
      key={field.key}
      field={translatedField(field, template)}
      siteId={siteId}
      value={draft.fields[field.key] ?? ""}
      isReadOnly={readOnly}
      errors={shownErrors(`fields.${field.key}`)}
      inherited={inheritedFor(field.key)}
      // Not before something is typed: an untouched form is left without asking.
      numbering={creating && dirty ? "fill" : "offer"}
      onChange={(value) => {
        setDraft((d) => ({ ...d, fields: { ...d.fields, [field.key]: value } }));
      }}
      onFill={(filled) => {
        // Only the fields this template has (S-558b's category and class).
        const keys = new Set((template?.fields ?? []).map((f) => f.key));
        const kept = Object.entries(filled).filter(([key]) => keys.has(key));
        if (kept.length === 0) return;
        setDraft((d) => ({
          ...d,
          fields: { ...d.fields, ...Object.fromEntries(kept) },
        }));
        // Shown even where the form's screen leaves them out.
        setRevealed((r) => new Set([...r, ...kept.map(([key]) => key)]));
      }}
      onBlur={() => {
        touch(`fields.${field.key}`);
      }}
    />
  );

  // Leaving with unsaved changes: ask in the app; the browser asks on reload.
  const promptPlace = useContext(KeptPromptPlace);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (leaving.current || isSessionEnding()) return false;
    if (currentLocation.pathname !== nextLocation.pathname) return unsaved || textUnsaved;
    // The open file's text goes when another file, or another tab, is opened (S-1696).
    const file = (search: string) => new URLSearchParams(search).get("file");
    return textUnsaved && file(currentLocation.search) !== file(nextLocation.search);
  });
  // The idle warning says these changes will be lost (T-062, D-098).
  useUnsavedChanges(unsaved || textUnsaved);
  useEffect(() => {
    if (!unsaved && !textUnsaved) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [unsaved, textUnsaved]);

  const base = reply === undefined ? "" : `/api/records/${encodeURIComponent(reply.record.id)}`;

  async function check(force = false): Promise<readonly Issue[] | undefined> {
    if (readOnly) return [];
    const body = {
      record: smartRecord(
        recordDraft(draft, template, reply?.record),
        template,
        reply?.record.fields,
      ),
      ...(reply === undefined ? {} : { recordId: reply.record.id }),
    };
    const text = JSON.stringify(body);
    if (!force && text === lastChecked.current) return issues;
    checks.current += 1;
    const mine = checks.current;
    try {
      const answer = await api<{ issues: Issue[] }>("/api/records/check", {
        method: "POST",
        body,
        site: siteId,
      });
      if (mine === checks.current) {
        lastChecked.current = text;
        setIssues(answer.issues);
      }
      return answer.issues;
    } catch (error) {
      if (mine !== checks.current) return undefined;
      if (error instanceof ApiError && error.status === 422) {
        const found = issuesIn(error.body);
        setIssues(found);
        return found;
      }
      // The check couldn't run: say so, but let the save decide.
      setStatus({
        tone: "amber",
        text: t("admin.records.record_editor.the_fields_couldn_t_be_checked", {
          problem: problemText(error),
        }),
      });
      return undefined;
    }
  }

  function touch(target: string) {
    setTouched((t) => (t.has(target) ? t : new Set([...t, target])));
    // Checked once what was just chosen is in the form (S-1690): here it still holds the old value.
    setToCheck((n) => n + 1);
  }
  const checkNow = useRef(check);
  useEffect(() => {
    checkNow.current = check;
  });
  useEffect(() => {
    if (toCheck > 0) void checkNow.current();
  }, [toCheck]);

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
          text: t("admin.records.record_editor.not_saved_yet_fix_the_problems"),
        });
        return;
      }
      const record = smartRecord(
        recordDraft(draft, template, reply?.record),
        template,
        reply?.record.fields,
      );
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
          await navigate(path, {
            replace: true,
            state: { notice: t("admin.records.record_editor.saved_as_a_draft") },
          });
        }
        return;
      }
      await api(base, { method: "PUT", body: { record }, ifMatch: reply.version, site: siteId });
      // The new version starts a fresh form, so it is there before the page
      // says so: a field opened in between would close and lose what was typed.
      await queries.invalidateQueries({ queryKey: recordKey(reply.record.id) });
      setStatus({
        tone: "green",
        text:
          state === "published"
            ? t("admin.records.record_editor.saved_the_public_site_shows_the")
            : t("admin.records.record_editor.saved"),
      });
      await queries.invalidateQueries({ queryKey: ["items", siteId] });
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
              .map((n) => differenceLabel(n, template))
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
          text: t("admin.records.record_editor.not_saved_changes_to_this_published"),
        });
        void queries.invalidateQueries({ queryKey: approvalStepKey });
        return;
      }
      const found = error instanceof ApiError ? issuesIn(error.body) : [];
      if (found.length > 0) {
        setIssues(found);
        setStatus({
          tone: "amber",
          text: t("admin.records.record_editor.not_saved_fix_the_problems_marked"),
        });
      } else {
        setStatus({
          tone: "amber",
          text: t("admin.records.record_editor.not_saved_problem", { problem: problemText(error) }),
        });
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
        smartRecord(recordDraft(draft, template, reply.record), template, reply.record.fields),
        reply.version,
        propose.reason,
      );
      setProposedAs(draft);
      setPropose(undefined);
      setStatus({
        tone: "green",
        text: t("admin.records.record_editor.proposed_for_review_the_published_record"),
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
          ? t("admin.records.record_editor.a_change_of_this_record_is")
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
      text: t("admin.records.record_editor.showing_the_latest_saved_version_your"),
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
      // As after a save: the new version's fresh form first, then the word that it is done.
      await queries.invalidateQueries({ queryKey: recordKey(reply.record.id) });
      setStatus(
        which === "publish" && unmapped
          ? { tone: "amber", text: PUBLISHED_UNSHOWN() }
          : { tone: "green", text: MOVE_DONE[which] },
      );
      await queries.invalidateQueries({ queryKey: ["items", siteId] });
      await queries.invalidateQueries({ queryKey: ["review-queue"] });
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
        setStatus({ tone: "amber", text: said?.message ?? REVIEW_FIRST() });
        void queries.invalidateQueries({ queryKey: approvalStepKey });
      } else {
        const found = error instanceof ApiError ? issuesIn(error.body) : [];
        if (found.length > 0) {
          setMoveIssues(found.map((i) => i.message));
          setStatus({
            tone: "amber",
            text:
              which === "publish"
                ? t("admin.records.record_editor.can_t_publish_yet")
                : t("admin.records.record_editor.which_didn_t_work", { which: MOVE_LABELS[which] }),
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
  async function duplicate(confirmed = false) {
    if (reply === undefined) return;
    if ((dirty || textUnsaved) && !confirmed) {
      setAskDuplicate(true);
      return;
    }
    setAskDuplicate(false);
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
            notice: t("admin.records.record_editor.this_is_a_new_draft_copied"),
          },
        });
      }
    } catch (error) {
      setStatus({ tone: "amber", text: problemText(error) });
    } finally {
      setBusy(false);
    }
  }

  /** Unpublish pressed: a record on a page or in an exhibit says so first (T-207i). */
  async function askToUnpublish() {
    if (reply === undefined || busy) return;
    setBusy(true);
    const found = await readPageUses(reply.record.id, siteId);
    setBusy(false);
    if (found === undefined) await move("withdraw");
    else setAskUnpublish(found);
  }

  /** Delete pressed: a record with scans or files asks about them first (S-929). */
  async function askToDelete(changed = false) {
    if (reply === undefined) return;
    setBusy(true);
    setFilesAnswer(undefined);
    try {
      const [question, uses] = await Promise.all([
        api<DeletionQuestion>(`${base}/deletion`, { site: siteId }),
        readPageUses(reply.record.id, siteId),
      ]);
      setDeleteUses(uses);
      if (question.scanCount > 0 || question.fileCount > 0) setAskFiles({ question, changed });
      else {
        setAskFiles(undefined);
        setAskDelete(true);
      }
    } catch (error) {
      setAskFiles(undefined);
      setStatus({
        tone: "amber",
        text: t("admin.records.record_editor.not_deleted_problem", {
          problem: problemText(error),
        }),
      });
    } finally {
      setBusy(false);
    }
  }

  async function remove(options: {
    readonly dropNumbers?: true;
    readonly answer?: { readonly files: FilesAnswer; readonly seen: string };
  }) {
    if (reply === undefined) return;
    const { dropNumbers, answer } = options;
    setBusy(true);
    try {
      const done = await api<{
        deletedScans?: readonly unknown[];
        deletedFiles?: number;
        keptScans?: readonly unknown[];
      }>(base, {
        method: "DELETE",
        ifMatch: reply.version,
        site: siteId,
        ...(dropNumbers === undefined && answer === undefined
          ? {}
          : { body: { ...(dropNumbers === undefined ? {} : { dropNumbers }), ...answer } }),
      });
      leaving.current = true;
      setAskDelete(false);
      setAskDeleteNumbers(false);
      setAskFiles(undefined);
      queries.removeQueries({ queryKey: recordKey(reply.record.id) });
      await queries.invalidateQueries({ queryKey: ["items", siteId] });
      if (answer !== undefined) await queries.invalidateQueries({ queryKey: ["record"] });
      await navigate(`/sites/${siteId}`, {
        state: {
          notice:
            done.deletedFiles !== undefined
              ? t("records.delete_files.done_deleted", {
                  scans: done.deletedScans?.length ?? 0,
                  files: done.deletedFiles,
                })
              : done.keptScans !== undefined
                ? t("records.delete_files.done_kept", { scans: done.keptScans.length })
                : t("admin.records.record_editor.the_record_was_deleted"),
        },
      });
    } catch (error) {
      setAskDelete(false);
      setAskDeleteNumbers(false);
      setAskFiles(undefined);
      const found = error instanceof ApiError ? issuesIn(error.body) : [];
      if (error instanceof ApiError && error.status === 412) {
        setConflict({ changed: [] });
      } else if (error instanceof ApiError && error.code === "files_changed") {
        // Someone added, changed or removed a scan or file meanwhile: asked again.
        await askToDelete(true);
      } else if (dropNumbers === undefined && onlyHoldsNumbers(found)) {
        setFilesAnswer(answer);
        setAskDeleteNumbers(true);
      } else {
        setStatus({
          tone: "amber",
          text:
            found.length > 0
              ? t("admin.records.record_editor.not_deleted_found", {
                  found: found.map((i) => i.message).join(" "),
                })
              : t("admin.records.record_editor.not_deleted_problem", {
                  problem: problemText(error),
                }),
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
  const title = reply?.record.title ?? t("admin.records.record_editor.new_record");

  // The tabs (S-620). Donation and Workflow show only when their panel has something,
  // read through the panels' own queries (shared, so asked once).
  const recordId = reply?.record.id ?? "";
  const deed = useQuery({
    queryKey: deedOfGiftKey(recordId),
    queryFn: () => readDeedOfGift(recordId, siteId),
    retry: false,
    refetchOnWindowFocus: false,
    enabled: reply !== undefined,
  });
  const stage = useQuery({
    queryKey: recordStageKey(recordId),
    queryFn: async () =>
      (
        await api<{ stage: RecordStageView }>(
          `/api/records/${encodeURIComponent(recordId)}/stage`,
          { site: siteId },
        )
      ).stage,
    retry: false,
    enabled: reply !== undefined,
  });
  // The Text tab (S-624): a digital asset's files (the Files tab's list, shared),
  // or another record's volunteer transcription (its panel's query, shared).
  const kind = reply?.record.kind;
  const files = useQuery({
    queryKey: filesKey(recordId),
    queryFn: () =>
      api<{ files: readonly StoredFileEntry[] }>(
        `/api/records/${encodeURIComponent(recordId)}/files`,
        { site: siteId },
      ),
    refetchOnWindowFocus: false,
    enabled: kind === "digital_asset",
  });
  const transcription = useQuery({
    queryKey: transcriptionKey(recordId),
    queryFn: () =>
      api<{ readonly open: boolean; readonly canChange: boolean }>(
        `/api/records/${encodeURIComponent(recordId)}/transcription`,
        { site: siteId },
      ),
    retry: false,
    enabled: kind !== undefined && kind !== "digital_asset",
  });
  const named = kind === "agent" || kind === "place" || kind === "event";
  // Who and what uses it, and what a collection holds: their tabs' own first page (T-204i).
  const uses = useAuthorityUses(siteId, recordId, undefined, named);
  const unit = useCollectionUnit(siteId, recordId, kind === "archival_unit");
  const abilities = useSiteAbilities(kind === "agent" ? siteId : undefined);
  const recording = files.data?.files.find((f) => PLAYABLE.has(f.mediaType) && servable(f));
  /** What a field of the template says, as saved; undefined when it has no such field. */
  const savedText = (keys: readonly string[]): string | undefined => {
    const found = (template?.fields ?? []).filter((f) => keys.includes(f.key));
    if (found.length === 0) return undefined;
    return found.map((f) => lineText(f, start.fields[f.key])).find((x) => x !== "") ?? "";
  };
  const tabs = recordTabs(kind, {
    deed: deed.data !== undefined,
    stage: stage.data?.set != null,
    pages: (files.data?.files ?? []).some((f) => hasPages(f.mediaType) && f.nagpraKept !== true),
    transcription:
      transcription.data !== undefined && (transcription.data.canChange || transcription.data.open),
    uses: uses.data !== undefined,
    donors: abilities.data?.donors === true,
  });
  const location = useLocation();
  // A visitor's message opens beside the photo tagger, on the Files tab (T-196c4).
  const asked =
    tabOfName(search.get("tab")) ??
    tabOfHash(location.hash) ??
    (besideMessage === undefined ? "details" : "files");
  const openTab: RecordTab = tabs.find((tab) => tab === asked) ?? "details";
  // A tab's panels mount when it is first opened and stay mounted, so nothing typed is lost.
  const [opened, setOpened] = useState<ReadonlySet<RecordTab>>(() => new Set([openTab]));
  if (!opened.has(openTab)) setOpened(new Set([...opened, openTab]));
  const baseId = useId();
  const tabId = (tab: RecordTab) => `${baseId}-tab-${tab}`;
  const panelId = (tab: RecordTab) => `${baseId}-panel-${tab}`;
  const tabHref = (tab: RecordTab) => {
    const next = new URLSearchParams(search);
    // A message beside the tagger opens Files by itself, so there Details is said (S-1695).
    if (tab === "details" && besideMessage === undefined) next.delete("tab");
    else next.set("tab", tab);
    // The open file belongs to the Text tab (S-624).
    if (tab !== "text") next.delete("file");
    const query = next.toString();
    return `${location.pathname}${query === "" ? "" : `?${query}`}`;
  };
  /** The Text tab with a file's text open, or none (S-624). */
  const textHref = (fileId: string | undefined) => {
    const next = new URLSearchParams(search);
    next.set("tab", "text");
    if (fileId === undefined) next.delete("file");
    else next.set("file", fileId);
    return `${location.pathname}?${next.toString()}`;
  };
  // The rights statement as saved, for the key facts; none when the template has no such field.
  const rightsField = template?.fields.find((f) => f.kind === "rights");
  const rightsInWords =
    rightsField === undefined ? undefined : lineText(rightsField, start.fields[rightsField.key]);
  const tabbed = tabs.length > 1;
  const photos = useItemPhotos(siteId, recordId, recording === undefined ? kind : undefined);
  /** Its photos stand beside its fields (S-2780). */
  const beside = reply !== undefined && recording === undefined && (photos?.length ?? 0) > 0;
  /** One tab's panel: hidden while another tab is open; not there until first opened. */
  const tabPanel = (tab: RecordTab, content: ReactNode) =>
    !tabs.includes(tab) || !opened.has(tab) ? null : (
      <div
        key={tab}
        id={panelId(tab)}
        {...(tabbed ? { role: "tabpanel", "aria-labelledby": tabId(tab) } : {})}
        hidden={openTab !== tab}
        className={styles.tabPanel}
      >
        {tab === "details" ? (
          content
        ) : (
          <>
            {/* Said only when no panel has anything for this person (the style sheet hides it otherwise). */}
            <TabEmpty />
            <PanelLines value={!everyField}>
              <Suspense fallback={<TabWaiting />}>{content}</Suspense>
            </PanelLines>
          </>
        )}
      </div>
    );

  return (
    <>
      <BackLink
        href={
          named
            ? `/sites/${siteId}/authorities`
            : kind === "archival_unit"
              ? `/sites/${siteId}/collections`
              : `/sites/${siteId}`
        }
      >
        {t("common.back_to", {
          place: named
            ? t("records.back.names")
            : kind === "archival_unit"
              ? t("records.back.collections")
              : t("admin.records.record_editor.item_records"),
        })}
      </BackLink>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{title}</h1>
          <p className={styles.meta}>
            {KIND_LABELS[draft.kind] ?? draft.kind}
            {template === undefined ? "" : ` · ${template.label}`}
            {reply === undefined ? null : (
              <>
                {" · "}
                {t("admin.records.record_editor.version_version", { version: reply.version })}{" "}
              </>
            )}{" "}
            {reply === undefined ? null : <StatePill state={state} />}
          </p>
        </div>
        {reply === undefined ? null : (
          <div className={styles.recordTools}>
            <ViewOnPublicSite
              siteId={siteId}
              recordId={reply.record.id}
              homeSiteId={reply.record.siteId}
              version={reply.version}
              state={state}
              unsaved={dirty}
            />
            {moves.length === 0 ? null : (
              <div
                className={styles.actions}
                role="group"
                aria-label={t("admin.records.record_editor.status")}
              >
                {moves.map((m) => (
                  <Button
                    key={m}
                    variant={m === "publish" ? "primary" : "secondary"}
                    isDisabled={busy || dirty || textUnsaved}
                    onPress={() => void (m === "withdraw" ? askToUnpublish() : move(m))}
                  >
                    {MOVE_LABELS[m]}
                  </Button>
                ))}
              </div>
            )}
            {/* Printing (S-557), the wizards about it (S-931c), a copy, deleting (T-204e). */}
            <Suspense fallback={null}>
              <RecordMenu
                siteId={siteId}
                recordId={reply.record.id}
                wizards={can.edit && draft.kind === "object"}
                published={state === "published"}
                isDisabled={busy}
                onPrint={() => {
                  setPrinting(true);
                }}
                onMissing={() => {
                  setAskMissing(true);
                }}
                onDuplicate={
                  can.edit && reply.record.kind !== "digital_asset"
                    ? () => void duplicate()
                    : undefined
                }
                onDelete={can.delete ? () => void askToDelete() : undefined}
              />
            </Suspense>
          </div>
        )}
      </div>
      {reply !== undefined && printing ? (
        <PrintRecordsLazy
          key={`print-${reply.record.id}`}
          target={{ recordId: reply.record.id }}
          name={reply.record.title}
          siteId={siteId}
          onClose={() => {
            setPrinting(false);
          }}
        />
      ) : null}
      <ConfirmPanel
        isOpen={askDelete}
        title={t("admin.records.record_editor.delete_this_record_2")}
        confirmLabel={t("admin.records.record_editor.delete_the_record")}
        danger
        busy={busy}
        onCancel={() => {
          setAskDelete(false);
        }}
        onConfirm={() => void remove({})}
      >
        <p>{t("admin.records.record_editor.it_disappears_from_the_catalog")}</p>
        {deleteUses === undefined ? null : <PageUseList found={deleteUses} siteId={siteId} />}
      </ConfirmPanel>
      <ConfirmPanel
        isOpen={askDuplicate}
        title={t("admin.records.record_editor.leave_without_saving")}
        confirmLabel={t("admin.records.record_editor.leave_and_discard_my_changes")}
        cancelLabel={t("admin.records.record_editor.stay_on_this_record")}
        danger
        busy={busy}
        onCancel={() => {
          setAskDuplicate(false);
        }}
        onConfirm={() => void duplicate(true)}
      >
        <p>{t("admin.records.record_editor.you_have_changes_to_this")}</p>
      </ConfirmPanel>
      <ConfirmPanel
        isOpen={askUnpublish !== undefined}
        title={t("records.page_uses.title")}
        confirmLabel={t("records.page_uses.confirm")}
        busy={busy}
        onCancel={() => {
          setAskUnpublish(undefined);
        }}
        onConfirm={() => {
          setAskUnpublish(undefined);
          void move("withdraw");
        }}
      >
        {askUnpublish === undefined ? null : <PageUseList found={askUnpublish} siteId={siteId} />}
      </ConfirmPanel>
      {askFiles === undefined ? null : (
        <Suspense fallback={null}>
          <DeleteWithFiles
            recordId={recordId}
            question={askFiles.question}
            changed={askFiles.changed}
            uses={
              deleteUses === undefined ? null : <PageUseList found={deleteUses} siteId={siteId} />
            }
            busy={busy}
            onAnswer={(files) => void remove({ answer: { files, seen: askFiles.question.seen } })}
            onCancel={() => {
              setAskFiles(undefined);
            }}
          />
        </Suspense>
      )}
      <ConfirmPanel
        isOpen={askDeleteNumbers}
        title={t("admin.records.record_editor.delete_with_numbers_title")}
        confirmLabel={t("admin.records.record_editor.delete_with_numbers_confirm")}
        danger
        busy={busy}
        onCancel={() => {
          setAskDeleteNumbers(false);
        }}
        onConfirm={() =>
          void remove({
            dropNumbers: true,
            ...(filesAnswer === undefined ? {} : { answer: filesAnswer }),
          })
        }
      >
        <p>{t("admin.records.record_editor.delete_with_numbers_lead")}</p>
      </ConfirmPanel>
      {/* The person's unfinished wizards about it (S-931c). */}
      {reply?.can.edit === true && draft.kind === "object" ? (
        <ItemWizardsLazy siteId={siteId} recordId={reply.record.id} />
      ) : null}
      {moves.length > 0 && (dirty || textUnsaved) ? (
        <p className={styles.meta}>
          {t("admin.records.record_editor.save_or_discard_your_changes")}
        </p>
      ) : null}
      {reply === undefined ? null : (
        <ElsewhereNote
          siteId={props.siteId}
          recordId={reply.record.id}
          recordSiteId={reply.record.siteId}
        />
      )}
      {reply === undefined ? null : (
        <MissingNote
          key={`${reply.record.id}-missing`}
          siteId={siteId}
          recordId={reply.record.id}
          asking={askMissing}
          onAsked={() => {
            setAskMissing(false);
          }}
        />
      )}
      {reply?.staffOnlyImport !== undefined && state !== "published" ? (
        <Note tone="amber">
          {reply.staffOnlyImport.above
            ? STAFF_ONLY_ABOVE()
            : can.publish
              ? t("admin.records.record_editor.staff_only_unit_you_will_be", {
                  STAFF_ONLY_UNIT: STAFF_ONLY_UNIT(),
                })
              : t("admin.records.record_editor.staff_only_unit_someone_who_may", {
                  STAFF_ONLY_UNIT: STAFF_ONLY_UNIT(),
                })}
        </Note>
      ) : null}
      <ConfirmPanel
        isOpen={askStaffOnly}
        title={t("admin.records.record_editor.publish_a_unit_that_was")}
        confirmLabel={t("admin.records.record_editor.i_have_read_it_publish")}
        cancelLabel={t("admin.records.record_editor.don_t_publish")}
        busy={busy}
        onCancel={() => {
          setAskStaffOnly(false);
        }}
        onConfirm={() => {
          setAskStaffOnly(false);
          void move("publish", true);
        }}
      >
        <p>{t("admin.records.record_editor.the_finding_aid_this_unit")}</p>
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
      {reviewFirst ? <p className={styles.meta}>{REVIEW_FIRST()}</p> : null}
      {unmapped && (state === "published" || can.publish) ? (
        <Note tone="amber">
          {t("admin.records.record_editor.what_someone_who_may_change_templates", {
            what:
              state === "published"
                ? t("admin.records.record_editor.this_record_is_published_but")
                : t("admin.records.record_editor.if_you_publish_this_record"),
          })}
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
            title={t("admin.records.record_editor.leave_without_saving")}
            confirmLabel={t("admin.records.record_editor.leave_and_discard_my_changes")}
            cancelLabel={t("admin.records.record_editor.stay_on_this_record")}
            danger
            onCancel={() => {
              blocker.reset?.();
            }}
            onConfirm={() => {
              blocker.proceed?.();
            }}
          >
            <p>{t("admin.records.record_editor.you_have_changes_to_this")}</p>
          </ConfirmPanel>
        );
        return promptPlace === null ? leave : createPortal(leave, promptPlace);
      })()}
      <ConfirmPanel
        isOpen={propose !== undefined}
        title={t("admin.records.record_editor.propose_this_change_for_review")}
        confirmLabel={t("admin.records.record_editor.propose_this_change")}
        cancelLabel={t("admin.records.record_editor.not_now")}
        busy={busy}
        onCancel={() => {
          setPropose(undefined);
        }}
        onConfirm={() => {
          void proposeNow();
        }}
      >
        <p>{t("admin.records.record_editor.this_record_is_published_and")}</p>
        <TextInput
          label={t("admin.records.record_editor.why_this_change_is_needed")}
          value={propose?.reason ?? ""}
          onChange={(reason) => {
            setPropose({ reason });
          }}
          multiline
          maxLength={2000}
          help={t("admin.records.record_editor.the_reviewer_sees_this_with")}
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
            {t("admin.records.record_editor.someone_else_changed_this_record_since", {
              what: conflict.changed.length === 0 ? "" : ` (${conflict.changed.join(", ")})`,
            })}
          </Note>
          <div className={styles.actions}>
            <Button variant="secondary" onPress={() => void reload()}>
              {t("admin.records.record_editor.reload_the_latest_version")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setConflict(undefined);
              }}
            >
              {t("admin.records.record_editor.keep_my_changes_on_screen")}
            </Button>
          </div>
          <p className={styles.meta}>
            {t("admin.records.record_editor.reloading_discards_your_changes_to")}
          </p>
        </div>
      )}

      {props.templateMissing ? (
        <Note tone="amber">{t("admin.records.record_editor.this_record_s_template_can")}</Note>
      ) : null}

      {/* Its photos and what is asked of it first, beside its fields (S-2780). The
          same elements with and without photos, so nothing typed is lost as they come. */}
      <div className={photoStyles.page} data-photos={beside}>
        {reply === undefined ? null : (
          <div className={beside ? photoStyles.side : styles.recordTop}>
            {named ? null : recording !== undefined ? (
              <RecordingTop
                recordId={reply.record.id}
                file={recording}
                captionsHref={`${tabHref("files")}#play=${recording.id}`}
              />
            ) : photos === undefined || photos.length === 0 ? null : (
              <ItemPhotos
                key={`photos-${reply.record.id}`}
                siteId={siteId}
                recordId={reply.record.id}
                photos={photos}
                linked={reply.record.kind !== "digital_asset"}
              />
            )}
            <KeyFacts
              siteId={siteId}
              recordId={reply.record.id}
              kind={reply.record.kind}
              version={reply.version}
              state={state}
              parentId={reply.record.parentId ?? reply.record.represents}
              fieldText={savedText}
              rights={rightsInWords}
              deed={deed.data}
              files={files.data?.files}
              recording={recording}
              uses={uses.data}
              unit={unit.data?.unit}
              position={[start.lat, start.lng].filter((x) => x.trim() !== "").join(", ")}
              tabHref={tabHref}
            />
          </div>
        )}

        <div className={photoStyles.body}>
          {tabbed ? (
            <div
              role="tablist"
              aria-label={t("records.tabs.label")}
              className={styles.recordTabs}
              onKeyDown={tabRowKeys}
            >
              {tabs.map((tab) => {
                const unsaved = tab === "details" && dirty;
                return (
                  <Link
                    key={tab}
                    id={tabId(tab)}
                    role="tab"
                    aria-selected={openTab === tab}
                    aria-controls={panelId(tab)}
                    tabIndex={openTab === tab ? 0 : -1}
                    className={styles.recordTab}
                    to={tabHref(tab)}
                    replace
                    preventScrollReset
                    {...(unsaved
                      ? { "aria-label": t("records.tabs.unsaved", { tab: tabLabel(tab, kind) }) }
                      : {})}
                  >
                    {tabLabel(tab, kind)}
                    {unsaved ? <span className={styles.unsavedDot} aria-hidden="true" /> : null}
                  </Link>
                );
              })}
            </div>
          ) : null}
          {tabPanel(
            "details",
            <>
              <form
                className={styles.panel}
                onSubmit={(e) => void save(e)}
                aria-label={t("admin.records.record_editor.record")}
              >
                {readOnly ? (
                  <Note tone="blue">
                    {t("admin.records.record_editor.you_can_read_this_record")}
                  </Note>
                ) : null}
                {formProblems.length === 0 ? null : (
                  <ul className={styles.issues} role="alert">
                    {formProblems.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                )}
                <div className={styles.grid}>
                  {asLine(
                    "title",
                    t("records.lines.title"),
                    draft.title,
                    <TextInput
                      className={styles.wide}
                      label={t("admin.records.record_editor.title_required")}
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
                    />,
                    { required: true },
                  )}
                  {typeOptions.length === 0 && draft.recordTypeKey === ""
                    ? null
                    : asLine(
                        "recordTypeKey",
                        t("admin.records.record_editor.record_type"),
                        typeOptions.find((o) => o.key === draft.recordTypeKey)?.label ??
                          draft.recordTypeKey,
                        <Choice
                          label={t("admin.records.record_editor.record_type")}
                          value={draft.recordTypeKey}
                          isDisabled={readOnly}
                          errors={shownErrors("recordTypeKey")}
                          onChange={(v) => {
                            update({ recordTypeKey: v });
                            touch("recordTypeKey");
                          }}
                          options={[
                            { id: "", label: t("admin.records.record_editor.no_type") },
                            ...typeOptions.map((t) => ({ id: t.key, label: t.label })),
                            ...(draft.recordTypeKey !== "" &&
                            !typeOptions.some((t) => t.key === draft.recordTypeKey)
                              ? [{ id: draft.recordTypeKey, label: draft.recordTypeKey }]
                              : []),
                          ]}
                        />,
                      )}
                  {draft.kind === "archival_unit" ? (
                    <>
                      {asLine(
                        "level",
                        t("records.lines.level"),
                        (LEVEL_NAMES as Readonly<Record<string, string>>)[draft.level] ??
                          draft.level,
                        <Choice
                          label={t("admin.records.record_editor.level_required")}
                          value={draft.level}
                          isDisabled={readOnly}
                          help={t("admin.records.record_editor.fonds_holds_everything_from_one")}
                          errors={shownErrors("level")}
                          onChange={(v) => {
                            update({ level: v });
                            touch("level");
                          }}
                          options={LEVELS.map((l) => ({
                            id: l,
                            label: LEVEL_NAMES[l],
                          }))}
                        />,
                        { required: true },
                      )}
                      {asLine(
                        "parentId",
                        t("records.lines.filed_under"),
                        draft.parentId.trim() === "" ? (
                          ""
                        ) : (
                          <NamedRecord siteId={siteId} recordId={draft.parentId} />
                        ),
                        <TextInput
                          label={t("admin.records.record_editor.filed_under_record_id")}
                          help={t("admin.records.record_editor.the_id_of_the_unit")}
                          value={draft.parentId}
                          isReadOnly={readOnly}
                          onChange={(v) => {
                            update({ parentId: v });
                          }}
                          onBlur={() => {
                            touch("parentId");
                          }}
                          errors={shownErrors("parentId")}
                        />,
                      )}
                    </>
                  ) : null}
                  {draft.kind === "object"
                    ? asLine(
                        "parentId",
                        t("records.lines.filed_in"),
                        draft.parentId.trim() === "" ? (
                          ""
                        ) : (
                          <NamedRecord siteId={siteId} recordId={draft.parentId} />
                        ),
                        <TextInput
                          label={t("admin.records.record_editor.filed_in_collection_record_id")}
                          help={t("admin.records.record_editor.the_id_of_the_one")}
                          value={draft.parentId}
                          isReadOnly={readOnly}
                          onChange={(v) => {
                            update({ parentId: v });
                          }}
                          onBlur={() => {
                            touch("parentId");
                          }}
                          errors={shownErrors("parentId")}
                        />,
                      )
                    : null}
                  {draft.kind === "digital_asset" ? (
                    <>
                      {asLine(
                        "mediaType",
                        t("records.lines.file_type"),
                        draft.mediaType,
                        <TextInput
                          label={t("admin.records.record_editor.file_type_required")}
                          help={t("admin.records.record_editor.the_media_type_such_as")}
                          value={draft.mediaType}
                          isReadOnly={readOnly}
                          onChange={(v) => {
                            update({ mediaType: v });
                          }}
                          onBlur={() => {
                            touch("mediaType");
                          }}
                          errors={shownErrors("mediaType")}
                        />,
                        { required: true },
                      )}
                      {asLine(
                        "represents",
                        t("records.lines.scan_of"),
                        draft.represents.trim() === "" ? (
                          ""
                        ) : (
                          <NamedRecord siteId={siteId} recordId={draft.represents} />
                        ),
                        <TextInput
                          label={t("admin.records.record_editor.scan_of_record_id")}
                          help={t("admin.records.record_editor.the_id_of_the_record")}
                          value={draft.represents}
                          isReadOnly={readOnly}
                          onChange={(v) => {
                            update({ represents: v });
                          }}
                          onBlur={() => {
                            touch("represents");
                          }}
                          errors={shownErrors("represents")}
                        />,
                      )}
                      {(!asLines || openFields.has("represents")) &&
                      /^[0-9a-f-]{36}$/.test(draft.represents.trim()) ? (
                        <TextLink
                          href={`/sites/${props.siteId}/records/${draft.represents.trim()}`}
                        >
                          {t("admin.records.record_editor.open_the_item_this_is")}
                        </TextLink>
                      ) : null}
                    </>
                  ) : null}
                  {draft.kind === "agent"
                    ? asLine(
                        "agentType",
                        t("admin.records.record_editor.person_family_or_organization"),
                        agentTypeName(draft.agentType),
                        <Choice
                          label={t("admin.records.record_editor.person_family_or_organization")}
                          value={draft.agentType}
                          isDisabled={readOnly}
                          errors={shownErrors("agentType")}
                          onChange={(v) => {
                            update({ agentType: v });
                            touch("agentType");
                          }}
                          options={AGENT_TYPES.map((a) => ({
                            id: a,
                            label: agentTypeName(a),
                          }))}
                        />,
                      )
                    : null}
                  {draft.kind === "agent" && !readOnly && (!asLines || openFields.has("title")) ? (
                    <NameComposer
                      agentType={draft.agentType}
                      onUse={(name) => {
                        update({ title: name });
                        touch("title");
                      }}
                    />
                  ) : null}
                  {draft.kind === "place"
                    ? asLine(
                        "coordinates",
                        t("records.lines.coordinates"),
                        [draft.lat, draft.lng].filter((x) => x.trim() !== "").join(", "),
                        <>
                          <TextInput
                            label={t("admin.records.record_editor.latitude")}
                            help={t("admin.records.record_editor.decimal_degrees_such_as_29")}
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
                            label={t("admin.records.record_editor.longitude")}
                            help={t("admin.records.record_editor.decimal_degrees_such_as_95")}
                            value={draft.lng}
                            isReadOnly={readOnly}
                            onChange={(v) => {
                              update({ lng: v });
                            }}
                            onBlur={() => {
                              touch("coordinates");
                            }}
                          />
                          {readOnly ? null : (
                            <Suspense fallback={null}>
                              <PlacePoint
                                siteId={siteId}
                                recordId={reply?.record.id}
                                latitude={draft.lat}
                                longitude={draft.lng}
                                onPick={(point) => {
                                  const picked: Record<string, string> = {
                                    latitude: String(point.lat),
                                    longitude: String(point.lng),
                                  };
                                  setDraft((d) => ({
                                    ...d,
                                    lat: String(point.lat),
                                    lng: String(point.lng),
                                    fields: {
                                      ...d.fields,
                                      ...Object.fromEntries(
                                        pointFields.map((key) => [key, picked[key] ?? ""]),
                                      ),
                                    },
                                  }));
                                  // A picked point is whole: what was wrong with the typed one goes.
                                  setIssues((all) =>
                                    all.filter((i) => issueTarget(i, fieldKeys) !== "coordinates"),
                                  );
                                  touch("coordinates");
                                }}
                                certainty={
                                  certainty === undefined ? undefined : fieldInput(certainty)
                                }
                              />
                            </Suspense>
                          )}
                        </>,
                      )
                    : null}
                  {screen !== undefined ? (
                    <div className={styles.screenNote}>
                      <span>
                        {allFields
                          ? t("admin.records.record_editor.showing_every_field_the_screen_form", {
                              screen: screen.label,
                              fields: screen.fields.length,
                            })
                          : t("admin.records.record_editor.showing_the_screen_form_other_fields", {
                              screen: screen.label,
                            })}
                      </span>
                      <Button
                        variant="link"
                        onPress={() => {
                          setAllFields((all) => !all);
                        }}
                      >
                        {allFields
                          ? t("admin.records.record_editor.show_the_screen_form", {
                              screen: screen.label,
                            })
                          : t("admin.records.record_editor.show_all_fields")}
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
                  {withTranslations(
                    fieldsShown(
                      template?.fields ?? [],
                      screen,
                      allFields,
                      new Set([...revealed, ...withProblems]),
                    ),
                  ).map((field) => {
                    // Hidden by its rule (T-194b): not asked; a value it had is kept, staff only.
                    const rule = ruleOf(field, template);
                    if (template !== undefined && rule !== undefined && hiddenNow.has(field.key)) {
                      if (reply?.record.fields[field.key] === undefined) return null;
                      const why = ruleText(rule, template);
                      return (
                        <Note key={field.key} tone="blue">
                          {t("smart.hidden_kept", { field: field.label })} {t(why.key, why.params)}
                        </Note>
                      );
                    }
                    // Fills itself (T-194b): shown as worked out, never typed; the server fills it again.
                    if (template !== undefined && field.calculate !== undefined) {
                      const worked = calculated(field, template, smartValues, hiddenNow);
                      return asLine(
                        `fields.${field.key}`,
                        field.label,
                        worked === undefined
                          ? t("smart.fills_itself")
                          : lineText(field, formValueOf(field, worked)),
                        <FieldInput
                          key={field.key}
                          field={{ ...field, help: t("smart.fills_itself") }}
                          siteId={siteId}
                          value={worked === undefined ? "" : formValueOf(field, worked)}
                          isReadOnly
                          errors={shownErrors(`fields.${field.key}`)}
                          inherited={inheritedFor(field.key)}
                          onChange={() => undefined}
                          onBlur={() => undefined}
                        />,
                        { fixed: true, staffOnly: field.visibility === "staff" },
                      );
                    }
                    // Asked beside the map while the place's coordinates are open (T-210i).
                    if (
                      field.key === certainty?.key &&
                      !readOnly &&
                      (!asLines || openFields.has("coordinates"))
                    ) {
                      return null;
                    }
                    const above = inheritedFor(field.key);
                    const text = lineText(field, draft.fields[field.key]);
                    return asLine(
                      `fields.${field.key}`,
                      field.label,
                      text === "" && above !== undefined ? (
                        t("records.lines.inherited", { value: valueText(above.value) })
                      ) : field.repeatable && text !== "" ? (
                        <FieldTags
                          field={field}
                          value={draft.fields[field.key]}
                          siteId={siteId}
                          onChange={
                            readOnly
                              ? undefined
                              : (value) => {
                                  setDraft((d) => ({
                                    ...d,
                                    fields: { ...d.fields, [field.key]: value },
                                  }));
                                }
                          }
                        />
                      ) : (
                        text
                      ),
                      fieldInput(field),
                      { required: field.required, staffOnly: field.visibility === "staff" },
                    );
                  })}
                </div>
                <EmptyFields fields={emptyFields} onOpen={openField} />
                {creating ? null : (
                  <div className={styles.actions}>
                    <Button
                      variant="link"
                      onPress={() => {
                        keepEveryFieldOpen(!everyField);
                        setEveryField(!everyField);
                      }}
                    >
                      {everyField ? t("records.lines.as_lines") : t("records.lines.open_all")}
                    </Button>
                  </div>
                )}

                {readOnly ||
                props.templateMissing ||
                (asLines && !dirty && openFields.size === 0) ? null : (
                  <div className={dirty ? styles.saveBar : styles.saveArea}>
                    {changes === 0 ? null : (
                      <strong className={styles.saveCount} role="status">
                        {t("records.lines.unsaved", { count: changes })}
                      </strong>
                    )}
                    {state === "published" ? (
                      <p className={styles.saveNote}>
                        {t("admin.records.record_editor.this_record_is_published_when")}
                      </p>
                    ) : null}
                    <div className={styles.actions}>
                      <Button
                        variant="primary"
                        type="submit"
                        isDisabled={busy || (!dirty && !creating)}
                      >
                        {creating
                          ? t("admin.records.record_editor.save_as_a_draft")
                          : state === "published"
                            ? t("admin.records.record_editor.save_and_update_the_public")
                            : t("admin.records.record_editor.save_changes")}
                      </Button>
                      {dirty ? (
                        <Button
                          variant="secondary"
                          isDisabled={busy}
                          onPress={() => {
                            setDraft(start);
                            setOpenFields(new Set());
                            setIssues([]);
                            lastChecked.current = "";
                            checks.current += 1;
                            setTouched(new Set());
                            setShowAll(false);
                          }}
                        >
                          {t("admin.records.record_editor.discard_changes")}
                        </Button>
                      ) : null}
                      {busy ? (
                        <span role="status">{t("admin.records.record_editor.working")}</span>
                      ) : null}
                    </div>
                  </div>
                )}
              </form>

              {reply?.record.kind === "agent" ? <EacCpfPanel recordId={reply.record.id} /> : null}
              {/* What visitors sent about it (T-196b): only when there is something to read. */}
              {reply !== undefined ? (
                <ItemMessageCount
                  key={`messages-${reply.record.id}`}
                  siteId={siteId}
                  recordId={reply.record.id}
                />
              ) : null}

              {/* Its own position on a map (S-493, D-484): any record but a place. */}
              {reply !== undefined && reply.record.kind !== "place" ? (
                <Suspense fallback={null}>
                  <PositionPanel
                    key={`${reply.record.id}-position`}
                    siteId={siteId}
                    recordId={reply.record.id}
                  />
                </Suspense>
              ) : null}
            </>,
          )}
          {tabPanel(
            "parts",
            reply === undefined ? null : (
              <>
                <CollectionScreen
                  key={`parts-${reply.record.id}`}
                  siteId={siteId}
                  recordId={reply.record.id}
                  onRecord={{
                    unsaved: dirty,
                    onMoved: (text) => {
                      setStatus({ tone: "green", text });
                    },
                  }}
                />
                {can.edit ? (
                  <p>
                    <TextLink href={`/sites/${siteId}/records/${reply.record.id}/rapid-entry`}>
                      {t("admin.records.record_editor.add_many_records_below_this")}
                    </TextLink>
                  </p>
                ) : null}
              </>
            ),
          )}
          {tabPanel("aid", reply === undefined ? null : <EadPanel recordId={reply.record.id} />)}
          {tabPanel(
            "related",
            reply === undefined ? null : (
              <AuthorityScreen siteId={siteId} recordId={reply.record.id} part="related" />
            ),
          )}
          {tabPanel(
            "used",
            reply === undefined ? null : (
              <AuthorityScreen siteId={siteId} recordId={reply.record.id} part="used" />
            ),
          )}
          {tabPanel(
            "files",
            <>
              {reply?.record.kind === "digital_asset" ? (
                <FilesPanel
                  siteId={siteId}
                  recordId={reply.record.id}
                  version={reply.version}
                  canUpload={can.edit}
                  moment={location.hash}
                  canPublish={can.publish}
                  published={state === "published"}
                  {...(tabs.includes("text")
                    ? {
                        onOpenText: (fileId: string) => {
                          void navigate(textHref(fileId), { preventScrollReset: true });
                        },
                      }
                    : {})}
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

              {/* An old map laid over today's (T-215, D-1465): only where there are pictures (the server says). */}
              {reply !== undefined &&
              (reply.record.kind === "digital_asset" ||
                reply.record.kind === "object" ||
                reply.record.kind === "archival_unit") ? (
                <Suspense fallback={null}>
                  <OldMapPanel
                    key={`${reply.record.id}-old-map`}
                    siteId={siteId}
                    recordId={reply.record.id}
                  />
                </Suspense>
              ) : null}

              {/* The sign-in screens' pictures (T-124k2, D-409): system managers only (the server says). */}
              {reply?.record.kind === "digital_asset" ? (
                <SignInPicturePanel
                  key={`${reply.record.id}-sign-in`}
                  siteId={siteId}
                  recordId={reply.record.id}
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
            </>,
          )}
          {tabPanel(
            "text",
            <>
              {/* Page text (T-117d) and volunteer transcription (T-140d2, D-504): S-624. */}
              {reply !== undefined ? (
                <TextTab
                  key={`${reply.record.id}-text`}
                  siteId={siteId}
                  recordId={reply.record.id}
                  kind={reply.record.kind}
                  canEdit={can.edit}
                  canPublish={can.publish}
                  fileId={search.get("file") ?? undefined}
                  fileHref={textHref}
                  onUnsaved={setTextUnsaved}
                  onCloseFile={() => {
                    void navigate(textHref(undefined), { replace: true, preventScrollReset: true });
                  }}
                />
              ) : null}
            </>,
          )}
          {tabPanel(
            "care",
            <>
              {/* Where it is kept, and the care it is given (T-204b). */}
              {reply === undefined ? null : <StoragePanel recordId={reply.record.id} />}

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

              {/* The care it is given again and again (S-555): only when the server answers. */}
              {reply !== undefined &&
              (reply.record.kind === "object" || reply.record.kind === "archival_unit") ? (
                <>
                  {/* Damage and loss it was part of (S-628). */}
                  <RecordIncidentsLazy
                    key={`incidents-${reply.record.id}`}
                    recordId={reply.record.id}
                  />
                  {/* Its condition, what it needs and its checks (S-632, T-076b4). */}
                  <ConditionPanelLazy
                    key={`condition-${reply.record.id}`}
                    recordId={reply.record.id}
                  />
                  <CarePanelLazy
                    key={`care-${reply.record.id}`}
                    recordId={reply.record.id}
                    siteId={props.siteId}
                  />
                  {/* How soon it is saved in an emergency (S-627). */}
                  <SalvagePanelLazy key={`salvage-${reply.record.id}`} recordId={reply.record.id} />
                </>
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
            </>,
          )}
          {tabPanel(
            "access",
            <>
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

              {/* Who holds rights in it, permissions and licenses (S-629): only when the server answers. */}
              {reply !== undefined &&
              (reply.record.kind === "object" ||
                reply.record.kind === "archival_unit" ||
                reply.record.kind === "digital_asset") ? (
                <>
                  <RecordRightsLazy
                    key={`rights-${reply.record.id}`}
                    recordId={reply.record.id}
                    title={reply.record.title}
                    siteId={siteId}
                    canEdit={can.edit}
                  />
                  {/* A file as a copy, and requests for copies (S-630), by the same rule. */}
                  <RecordCopiesLazy
                    key={`copies-${reply.record.id}`}
                    recordId={reply.record.id}
                    siteId={siteId}
                    kind={reply.record.kind}
                  />
                </>
              ) : null}

              {/* Its cultural protocol (T-172d, D-507): the server says who may set or change it. */}
              {reply !== undefined && (can.edit || can.publish) ? (
                <Suspense fallback={null}>
                  <CulturalProtocolPanel
                    key={`${reply.record.id}-protocol`}
                    siteId={siteId}
                    recordId={reply.record.id}
                  />
                </Suspense>
              ) : null}

              {/* Other people's descriptions of it (T-174, D-661): the server says who may change them. */}
              {reply !== undefined ? (
                <Suspense fallback={null}>
                  <CommunityRecordsPanel
                    key={`${reply.record.id}-voices`}
                    siteId={siteId}
                    recordId={reply.record.id}
                  />
                </Suspense>
              ) : null}

              {/* Its TK and BC Labels (T-173d): the server says who may change them. */}
              {reply !== undefined ? (
                <Suspense fallback={null}>
                  <CulturalLabelsPanel
                    key={`${reply.record.id}-labels`}
                    siteId={siteId}
                    recordId={reply.record.id}
                  />
                </Suspense>
              ) : null}

              {/* NAGPRA (T-171b3): handling instructions for anyone who sees the record; the mark and consents for nagpra.view holders (the server says). */}
              {reply !== undefined ? (
                <Suspense fallback={null}>
                  <NagpraPanel
                    key={`${reply.record.id}-nagpra`}
                    siteId={siteId}
                    recordId={reply.record.id}
                  />
                </Suspense>
              ) : null}
            </>,
          )}
          {tabPanel(
            "donation",
            <>
              {/* The deed of gift of the accession that produced it (T-066b): only for people who work with donors. */}
              {reply?.record.kind === "agent" ? (
                <DonorDetails key={`donor-${reply.record.id}`} agentId={reply.record.id} onRecord />
              ) : reply !== undefined ? (
                <DeedOfGiftPanel
                  key={`deed-${reply.record.id}`}
                  recordId={reply.record.id}
                  siteId={siteId}
                />
              ) : null}
            </>,
          )}
          {tabPanel(
            "workflow",
            <>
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

              {/* Its exhibition history (T-154b): only exhibitions the person sees whole. */}
              {reply !== undefined ? <RecordExhibitions recordId={reply.record.id} /> : null}

              {/* Its reports shared with people without an account (T-176b2, D-681): only when the server answers. */}
              {reply !== undefined &&
              (reply.record.kind === "object" || reply.record.kind === "archival_unit") ? (
                <ReportSharesLazy
                  key={`report-shares-${reply.record.id}`}
                  target={{ recordId: reply.record.id }}
                  siteId={siteId}
                  templateKey={reply.record.templateKey}
                />
              ) : null}

              {/* A BagIt bag of it (S-539): system managers. */}
              {reply === undefined ? null : (
                <RecordBagLazy
                  key={`bag-${reply.record.id}`}
                  recordId={reply.record.id}
                  siteId={siteId}
                  isUnit={reply.record.kind === "archival_unit"}
                />
              )}
            </>,
          )}
          {tabPanel(
            "history",
            <>
              {/* What was done to it and when (T-159b1, D-331): staff who may view it read, editors add. */}
              {reply !== undefined ? (
                <RecordEvents
                  key={`events-${reply.record.id}`}
                  recordId={reply.record.id}
                  canAdd={can.edit}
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
                      text: t("admin.records.record_editor.restored_the_record_is_now_at", {
                        version,
                      }),
                    });
                  }}
                />
              ) : null}
            </>,
          )}
        </div>
      </div>
    </>
  );
}
