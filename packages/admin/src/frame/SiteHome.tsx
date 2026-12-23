/**
 * The screens of one site (T-046): its item records (the site's home page),
 * the approval queue, a record and a new record. A site the person can't
 * open, or one of another organization opened by its address, says so
 * instead; a record address that isn't a record ID is answered as a record
 * that doesn't exist, without asking the server. Items shared with the
 * site (T-041e) have a list and a read-only view of their own.
 */
import { RapidEntry } from "../records/RapidEntry";
import { lazy, Suspense, type ReactNode } from "react";
import { useOutletContext, useParams, useSearchParams } from "react-router";
import { Button, Note, TextLink } from "../components/ui";
import { EadImport } from "../records/EadImport";
import { BatchUpload } from "../records/BatchUpload";
import { Authorities } from "../authorities/Authorities";
import { CollectionScreen, Collections } from "../collections/Collections";
import { AuthorityScreen } from "../authorities/AuthorityScreen";
import { DataCleaning } from "../authorities/DataCleaning";
import { LinkNames } from "../authorities/LinkNames";
import { UnfinishedWizards } from "../wizard/UnfinishedWizards";
import { AddPerson } from "../wizard/AddPerson";

// The wizards added in round 3 load when opened, so the admin's first download stays small.
const AddItem = lazy(() => import("../wizard/AddItem").then((m) => ({ default: m.AddItem })));
const AddLoan = lazy(() => import("../wizard/AddLoan").then((m) => ({ default: m.AddLoan })));
const ObjectMovementEntry = lazy(() =>
  import("../wizard/ObjectMovement").then((m) => ({ default: m.AddObjectEntry })),
);
const ObjectMovementExit = lazy(() =>
  import("../wizard/ObjectMovement").then((m) => ({ default: m.AddObjectExit })),
);
const ImportSheet = lazy(() =>
  import("../wizard/ImportSheet").then((m) => ({ default: m.ImportSheet })),
);
const GuidedMove = lazy(() =>
  import("../wizard/GuidedMove").then((m) => ({ default: m.GuidedMove })),
);
const GuidedDeaccession = lazy(() =>
  import("../wizard/GuidedDeaccession").then((m) => ({ default: m.GuidedDeaccession })),
);
const Reconcile = lazy(() => import("../wizard/Reconcile").then((m) => ({ default: m.Reconcile })));
const AddDonation = lazy(() =>
  import("../wizard/AddDonation").then((m) => ({ default: m.AddDonation })),
);
const DeedOfGift = lazy(() =>
  import("../wizard/DeedOfGift").then((m) => ({ default: m.DeedOfGift })),
);
const AddDeedForm = lazy(() =>
  import("../wizard/AddDeedForm").then((m) => ({ default: m.AddDeedForm })),
);
const AddBorrow = lazy(() => import("../wizard/AddBorrow").then((m) => ({ default: m.AddBorrow })));
const LoanMoveWizard = lazy(() =>
  import("../wizard/LoanMoves").then((m) => ({ default: m.LoanMoveWizard })),
);
const AddTeamMember = lazy(() =>
  import("../wizard/AddTeamMember").then((m) => ({ default: m.AddTeamMember })),
);
function WizardLoading(props: { readonly children: ReactNode }) {
  return (
    <Suspense fallback={<p role="status">{t("common.loading")}</p>}>{props.children}</Suspense>
  );
}
import { Reports } from "../reports/Reports";
import { SetList, SetScreen } from "../sets/Sets";
import { QuickCapture } from "../records/QuickCapture";
import { ItemList } from "../records/ItemList";
import { isRecordId } from "../records/model";
import { NewRecordScreen, RecordScreen } from "../records/RecordEditor";
import { ReviewQueue } from "../records/ReviewQueue";
import { isId } from "../shares/model";
import { SharedItemScreen, SharedWithSite } from "../shares/SharedWithSite";
import { SiteShowingsScreen } from "../shares/SiteShowingsScreen";
import type { SiteChoice } from "../types";
import type { FrameContext } from "./Frame";
import { t } from "../i18n";
import { StageQueue } from "../stages/StageQueue";
import { TaggingLists } from "../phototags/TaggingLists";
import { BookImport } from "../records/BookImport";
import styles from "./Frame.module.css";

function SiteGuard(props: {
  readonly render: (site: SiteChoice, context: FrameContext) => ReactNode;
}) {
  const context = useOutletContext<FrameContext>();
  const { me, chooseSite, switching } = context;
  const { siteId } = useParams();
  const site = me.sites.find((s) => s.siteId === siteId);
  if (site === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.frame.site_home.site_not_available")}</h1>
        <Note tone="amber">{t("admin.frame.site_home.that_site_isn_t_one")}</Note>
      </>
    );
  }
  if (site.organizationId !== me.organizationId) {
    return (
      <>
        <h1 className={styles.pageTitle}>{site.siteName}</h1>
        <Note tone="blue">
          This site belongs to {site.organizationName}. Oculus keeps each organization's records
          apart, so you work in one at a time.
        </Note>
        <div>
          <Button
            variant="primary"
            isDisabled={switching}
            onPress={() => {
              chooseSite(site);
            }}
          >
            Work in {site.organizationName}
          </Button>
        </div>
      </>
    );
  }
  return <>{props.render(site, context)}</>;
}

/** `/sites/:siteId`: the site's item records. */
export function SiteHome() {
  return (
    <SiteGuard
      render={(site) => (
        <ItemList key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
      )}
    />
  );
}

/** `/sites/:siteId/review`: records waiting for review. */
export function SiteReview() {
  return (
    <SiteGuard
      render={(site, { me }) => (
        <ReviewQueue key={site.siteId} siteId={site.siteId} sites={me.sites} />
      )}
    />
  );
}

/** `/sites/:siteId/records/new`. */
export function SiteNewRecord() {
  return (
    <SiteGuard
      render={(site, { me }) => (
        <NewRecordScreen key={site.siteId} siteId={site.siteId} userId={me.userId} />
      )}
    />
  );
}

/** `/sites/:siteId/import-ead`: import a finding aid (T-059c4). */
export function SiteEadImport() {
  return <SiteGuard render={(site) => <EadImport key={site.siteId} siteId={site.siteId} />} />;
}

const SpreadsheetImport = lazy(() => import("../sheets/SpreadsheetImport"));

/** `/sites/:siteId/import-spreadsheet`: make drafts from a CSV file (T-116), its own chunk. */
export function SiteSpreadsheetImport() {
  return (
    <SiteGuard
      render={(site) => (
        <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
          <SpreadsheetImport key={site.siteId} siteId={site.siteId} />
        </Suspense>
      )}
    />
  );
}

const PastPerfectImport = lazy(() => import("../sheets/PastPerfectImport"));

/** `/sites/:siteId/import-pastperfect`: moving from PastPerfect (S-554), its own chunk. */
export function SitePastPerfectImport() {
  return (
    <SiteGuard
      render={(site) => (
        <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
          <PastPerfectImport key={site.siteId} siteId={site.siteId} />
        </Suspense>
      )}
    />
  );
}

/** `/sites/:siteId/batch-upload`: add many files at once (T-114). */
export function SiteBatchUpload() {
  return <SiteGuard render={(site) => <BatchUpload key={site.siteId} siteId={site.siteId} />} />;
}

/** `/sites/:siteId/authorities`: people, places and events records link to (T-138a). */
export function SiteAuthorities() {
  return (
    <SiteGuard
      render={(site) => (
        <Authorities key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
      )}
    />
  );
}

/** `/sites/:siteId/collections`: the site's fonds and collections (S-310). */
export function SiteCollections() {
  return (
    <SiteGuard
      render={(site) => (
        <Collections key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
      )}
    />
  );
}

/** `/sites/:siteId/collections/:recordId`: one unit and the tree of its parts (S-310). */
export function SiteCollection() {
  const { recordId } = useParams();
  return (
    <SiteGuard
      render={(site) =>
        isRecordId(recordId) ? (
          <CollectionScreen
            key={`${site.siteId}/${recordId}`}
            siteId={site.siteId}
            recordId={recordId}
          />
        ) : (
          <>
            <h1 className={styles.pageTitle}>{t("admin.frame.site_home.unit_not_found")}</h1>
            <Note tone="amber">{t("admin.frame.site_home.there_is_no_such_archival")}</Note>
            <TextLink href={`/sites/${site.siteId}/collections`}>
              {t("admin.frame.site_home.back_to_collections")}
            </TextLink>
          </>
        )
      }
    />
  );
}

/** `/sites/:siteId/reports`: build, run, download and keep reports (T-143c). */
export function SiteReports() {
  return (
    <SiteGuard
      render={(site) => <Reports key={site.siteId} siteId={site.siteId} siteName={site.siteName} />}
    />
  );
}

/** `/sites/:siteId/sets`: the saved sets of records (T-147d). */
export function SiteSets() {
  return (
    <SiteGuard
      render={(site) => <SetList key={site.siteId} siteId={site.siteId} siteName={site.siteName} />}
    />
  );
}

/** `/sites/:siteId/work-stages`: stage counts and "Waiting for me" (T-193b). */
export function SiteWorkStages() {
  return <SiteGuard render={(site) => <StageQueue key={site.siteId} siteId={site.siteId} />} />;
}

/** `/sites/:siteId/photo-tagging`: photos with unidentified people, people with no photo (T-195c2). */
export function SitePhotoTagging() {
  return <SiteGuard render={(site) => <TaggingLists key={site.siteId} siteId={site.siteId} />} />;
}

/** `/sites/:siteId/import-books`: draft books from a MARC file (T-149c). */
export function SiteBookImport() {
  return <SiteGuard render={(site) => <BookImport key={site.siteId} siteId={site.siteId} />} />;
}

/** `/sites/:siteId/sets/:setId`: one set, and working on its records together (T-147d). */
export function SiteSet() {
  const { setId } = useParams();
  return (
    <SiteGuard
      render={(site) =>
        isRecordId(setId) ? (
          <SetScreen
            key={`${site.siteId}:${setId}`}
            siteId={site.siteId}
            siteName={site.siteName}
            setId={setId}
          />
        ) : (
          <>
            <h1 className={styles.pageTitle}>{t("admin.frame.site_home.set_not_found")}</h1>
            <Note tone="amber">{t("admin.frame.site_home.there_is_no_such_set")}</Note>
            <TextLink href={`/sites/${site.siteId}/sets`}>
              {t("admin.frame.site_home.back_to_sets")}
            </TextLink>
          </>
        )
      }
    />
  );
}

/** `/sites/:siteId/capture`: photos and quick fields from a phone (T-145b). */
export function SiteQuickCapture() {
  return (
    <SiteGuard
      render={(site) => (
        <QuickCapture key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
      )}
    />
  );
}

const MoveByScanning = lazy(() => import("../storage/MoveByScanning"));
const InventoryList = lazy(() => import("../inventories/InventoryList"));
const InventoryScreen = lazy(() => import("../inventories/InventoryScreen"));

/** `/sites/:siteId/inventories`: check what is really on the shelves (T-148a). */
export function SiteInventories() {
  return (
    <SiteGuard
      render={(site) => (
        <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
          <InventoryList key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
        </Suspense>
      )}
    />
  );
}

/** `/sites/:siteId/inventories/:inventoryId`: one inventory check (T-148a). */
export function SiteInventory() {
  const { inventoryId } = useParams();
  return (
    <SiteGuard
      render={(site) => (
        <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
          <InventoryScreen
            key={`${site.siteId}-${inventoryId ?? ""}`}
            siteId={site.siteId}
            inventoryId={inventoryId ?? ""}
          />
        </Suspense>
      )}
    />
  );
}

/** `/sites/:siteId/move-by-scanning`: move an item or box by scanning (T-145d). */
export function SiteMoveByScanning() {
  return (
    <SiteGuard
      render={(site) => (
        <>
          <h1 className={styles.pageTitle}>{t("scan_move.title")}</h1>
          <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
            <MoveByScanning key={site.siteId} siteId={site.siteId} />
          </Suspense>
        </>
      )}
    />
  );
}

/** `/sites/:siteId/data-cleaning`: LC terms with no URI and link labels that differ (T-138e1). */
export function SiteDataCleaning() {
  return (
    <SiteGuard
      render={(site) => (
        <DataCleaning key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
      )}
    />
  );
}

/** `/sites/:siteId/link-names`: link names typed as text to authorities (T-138e2). */
export function SiteLinkNames() {
  return (
    <SiteGuard
      render={(site) => (
        <LinkNames key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
      )}
    />
  );
}

/** `/sites/:siteId/wizards`: the wizards, and the person's unfinished ones (T-179). */
export function SiteWizards() {
  return (
    <SiteGuard
      render={(site) => (
        <UnfinishedWizards key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
      )}
    />
  );
}

/** `/sites/:siteId/wizards/add-person`: the "Add a person" wizard (T-138g). */
export function SiteAddPerson() {
  return <SiteGuard render={(site) => <AddPerson key={site.siteId} siteId={site.siteId} />} />;
}

/** `/sites/:siteId/wizards/add-item`: the "Catalog an item" wizard (T-180). */
export function SiteAddItem() {
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <AddItem key={site.siteId} siteId={site.siteId} />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/add-borrow`: the "Borrow an item" wizard (T-185). */
export function SiteAddBorrow() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <AddBorrow
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/loan-send`, `loan-receive` and `loan-return`: a loan's items on the move (S-472). */
export function SiteLoanMove(props: { readonly stage: "send" | "receive" | "return" }) {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  const loan = search.get("loan");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <LoanMoveWizard
            key={`${props.stage}/${site.siteId}/${draft ?? loan ?? "new"}`}
            siteId={site.siteId}
            stage={props.stage}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/add-loan`: the "Lend an item" wizard (T-184). */
export function SiteAddLoan() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <AddLoan key={`${site.siteId}/${draft ?? "new"}`} siteId={site.siteId} draftId={draft} />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/add-team-member`: the "Add a team member" wizard (T-187). */
export function SiteAddTeamMember() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <AddTeamMember
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/authorities/:recordId`: one authority and the records that use it. */
export function SiteAuthority() {
  const { recordId } = useParams();
  return (
    <SiteGuard
      render={(site) =>
        isRecordId(recordId) ? (
          <AuthorityScreen key={recordId} siteId={site.siteId} recordId={recordId} />
        ) : (
          <>
            <h1 className={styles.pageTitle}>{t("admin.frame.site_home.authority_not_found")}</h1>
            <Note tone="amber">{t("admin.frame.site_home.there_is_no_such_authority")}</Note>
            <TextLink href={`/sites/${site.siteId}/authorities`}>
              {t("admin.frame.site_home.back_to_authorities")}
            </TextLink>
          </>
        )
      }
    />
  );
}

/** `/sites/:siteId/records/:recordId/rapid-entry` (T-153b). */
export function SiteRapidEntry() {
  const { recordId } = useParams();
  return (
    <SiteGuard
      render={(site) =>
        isRecordId(recordId) ? (
          <RapidEntry key={recordId} siteId={site.siteId} recordId={recordId} />
        ) : (
          <>
            <h1 className={styles.pageTitle}>{t("admin.frame.site_home.record_not_found")}</h1>
            <Note tone="amber">{t("admin.frame.site_home.there_is_no_such_record")}</Note>
            <TextLink href={`/sites/${site.siteId}`}>
              {t("admin.frame.site_home.back_to_item_records")}
            </TextLink>
          </>
        )
      }
    />
  );
}

/** `/sites/:siteId/records/:recordId`. */
export function SiteRecord() {
  const { recordId } = useParams();
  return (
    <SiteGuard
      render={(site, { me }) =>
        isRecordId(recordId) ? (
          <RecordScreen
            key={recordId}
            siteId={site.siteId}
            recordId={recordId}
            userId={me.userId}
          />
        ) : (
          <>
            <h1 className={styles.pageTitle}>{t("admin.frame.site_home.record_not_found")}</h1>
            <Note tone="amber">{t("admin.frame.site_home.there_is_no_such_record")}</Note>
            <TextLink href={`/sites/${site.siteId}`}>
              {t("admin.frame.site_home.back_to_item_records")}
            </TextLink>
          </>
        )
      }
    />
  );
}

/** `/sites/:siteId/shared`: items other sites share with this one (T-041e). */
export function SiteShared() {
  return (
    <SiteGuard
      render={(site) => (
        <SharedWithSite
          key={site.siteId}
          siteId={site.siteId}
          siteName={site.siteName}
          organizationId={site.organizationId}
        />
      )}
    />
  );
}

/** `/sites/:siteId/showings`: records shown across the organization's sites (S-231). */
export function SiteShowings() {
  return (
    <SiteGuard
      render={(site) => (
        <SiteShowingsScreen key={site.siteId} siteId={site.siteId} siteName={site.siteName} />
      )}
    />
  );
}

/** `/sites/:siteId/shared/:shareId`: one shared item, read-only. */
export function SiteSharedItem() {
  const { shareId } = useParams();
  return (
    <SiteGuard
      render={(site) =>
        isId(shareId) ? (
          <SharedItemScreen key={shareId} siteId={site.siteId} shareId={shareId} />
        ) : (
          <>
            <h1 className={styles.pageTitle}>{t("admin.frame.site_home.shared_item_not_found")}</h1>
            <Note tone="amber">{t("admin.frame.site_home.there_is_no_such_shared")}</Note>
            <TextLink href={`/sites/${site.siteId}/shared`}>
              {t("admin.frame.site_home.back_to_shared_items")}
            </TextLink>
          </>
        )
      }
    />
  );
}

/** `/sites/:siteId/wizards/add-deed-form`: the "Make a deed of gift form" wizard (T-188). */
export function SiteAddDeedForm() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <AddDeedForm
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/add-donation`: the "Log a donation" wizard (T-182). */
export function SiteAddDonation() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <AddDonation
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/deed-of-gift`: "Get a deed of gift signed" (T-183). */
export function SiteDeedOfGift() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <DeedOfGift
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
            accessionId={search.get("accession")}
            accessionNumber={search.get("number")}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/reconcile`: "File records that need sorting" (T-181). */
export function SiteReconcile() {
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <Reconcile key={site.siteId} siteId={site.siteId} />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/add-object-entry`: "Object entry" (T-191). */
export function SiteAddObjectEntry() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <ObjectMovementEntry
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/import-spreadsheet`: "Import a spreadsheet", step by step (T-186). */
export function SiteImportSheet() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <ImportSheet
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/move-objects`: "Move objects" (S-475). */
export function SiteGuidedMove() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <GuidedMove
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/deaccession`: "Deaccession an item" (S-475). */
export function SiteGuidedDeaccession() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <GuidedDeaccession
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}

/** `/sites/:siteId/wizards/add-object-exit`: "Object exit" (T-191). */
export function SiteAddObjectExit() {
  const [search] = useSearchParams();
  const draft = search.get("draft");
  return (
    <SiteGuard
      render={(site) => (
        <WizardLoading>
          <ObjectMovementExit
            key={`${site.siteId}/${draft ?? "new"}`}
            siteId={site.siteId}
            draftId={draft}
          />
        </WizardLoading>
      )}
    />
  );
}
