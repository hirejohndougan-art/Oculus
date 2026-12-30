// Routes whose module loads on first use (one-request mode's start-up
// budget): the lists in staff-api.ts match their modules' routes exactly,
// none needing body handling decided before the handler, and a listed route
// answers with its module's handler.
import { describe, expect, it } from "vitest";
import { apiKeyApiRoutes } from "./api-keys-api.js";
import { authorityMergeApiRoutes } from "./authority-merge-api.js";
import { exitApiRoutes } from "./exits-api.js";
import { intakeApiRoutes } from "./intakes-api.js";
import { eacCpfImportApiRoutes } from "./eac-cpf-import-api.js";
import { modsApiRoutes } from "./mods-api.js";
import { givingApiRoutes } from "./memberships-api.js";
import { recordSetApiRoutes } from "./record-sets-api.js";
import { inventoryApiRoutes } from "./inventories-api.js";
import { savedReportApiRoutes } from "./saved-reports-api.js";
import { syncApiRoutes } from "./sync-api.js";
import { syncLinkApiRoutes } from "./sync-links-api.js";
import { portalApiRoutes } from "./portal-api.js";
import { wizardDraftApiRoutes } from "./wizard-drafts-api.js";
import { notificationApiRoutes } from "./notifications-api.js";
import { workStageApiRoutes } from "./work-stages-api.js";
import { mainPictureApiRoutes } from "./main-pictures-api.js";
import { oldMapApiRoutes } from "./old-maps-api.js";
import { photoTagApiRoutes } from "./photo-tags-api.js";
import { itemMessageApiRoutes } from "./item-messages-api.js";
import { managedSiteApiRoutes } from "./sites-managed-api.js";
import { assessmentApiRoutes } from "./assessments-api.js";
import { careApiRoutes } from "./care-api.js";
import { emergencyApiRoutes } from "./emergency-api.js";
import { personnelApiRoutes } from "./personnel-api.js";
import { staffTicketsApiRoutes } from "./staff-tickets-api.js";
import { staffMessagesApiRoutes } from "./staff-messages-api.js";
import { staffDirectoryApiRoutes } from "./staff-directory-api.js";
import { sitePictureApiRoutes } from "./site-pictures-api.js";
import { incidentApiRoutes } from "./incidents-api.js";
import { rightsApiRoutes } from "./rights-records-api.js";
import { reproductionApiRoutes } from "./reproductions-api.js";
import { movementSignatureApiRoutes } from "./movement-signatures-api.js";
import { collectionUseApiRoutes } from "./collection-uses-api.js";
import { documentationApiRoutes } from "./documentation-api.js";
import { recordSheetApiRoutes } from "./record-sheets-api.js";
import { reportShareApiRoutes } from "./report-shares-api.js";
import { bookImportApiRoutes } from "./book-import-api.js";
import { protocolApiRoutes } from "./protocols-api.js";
import { communityRecordApiRoutes } from "./community-records-api.js";
import { loanPaperApiRoutes } from "./loan-papers-api.js";
import { spectrumCheckApiRoutes } from "./spectrum-checks-api.js";
import { treatmentApiRoutes } from "./treatments-api.js";
import { setupApiRoutes } from "./setup-api.js";
import { printedFontsApiRoutes } from "./printed-fonts-api.js";
import {
  ASSESSMENT_ROUTES,
  CARE_ROUTES,
  EMERGENCY_ROUTES,
  PERSONNEL_ROUTES,
  STAFF_DIRECTORY_ROUTES,
  STAFF_MESSAGE_ROUTES,
  STAFF_TICKET_ROUTES,
  SITE_PICTURE_ROUTES,
  INCIDENT_ROUTES,
  RIGHTS_ROUTES,
  REPRODUCTION_ROUTES,
  MOVEMENT_SIGNATURE_ROUTES,
  COLLECTION_USE_ROUTES,
  COMMUNITY_RECORD_ROUTES,
  DOCUMENTATION_ROUTES,
  RECORD_SHEET_ROUTES,
  REPORT_SHARE_ROUTES,
  PROTOCOL_ROUTES,
  SETUP_ROUTES,
  PRINTED_FONTS_ROUTES,
  API_KEY_ROUTES,
  BOOK_IMPORT_ROUTES,
  AUTHORITY_MERGE_ROUTES,
  EAC_CPF_IMPORT_ROUTES,
  MODS_ROUTES,
  EXIT_ROUTES,
  INTAKE_ROUTES,
  GIVING_ROUTES,
  RECORD_SET_ROUTES,
  INVENTORY_ROUTES,
  SAVED_REPORT_ROUTES,
  PORTAL_ROUTES,
  SYNC_LINK_ROUTES,
  SYNC_ROUTES,
  LOAN_PAPER_ROUTES,
  SPECTRUM_CHECK_ROUTES,
  TREATMENT_ROUTES,
  WIZARD_DRAFT_ROUTES,
  NOTIFICATION_ROUTES,
  WORK_STAGE_ROUTES,
  MAIN_PICTURE_ROUTES,
  OLD_MAP_ROUTES,
  PHOTO_TAG_ROUTES,
  ITEM_MESSAGE_ROUTES,
  MANAGED_SITE_ROUTES,
  lazyRoutes,
} from "./staff-api.js";
import type { OculusRoute } from "./routes.js";

const shared = {
  service: {} as never,
  log: () => undefined,
  signedIn: () => () => Promise.resolve("handled"),
};

const shape = (routes: readonly OculusRoute[]) =>
  routes
    .map((r) => ({ method: r.method, path: r.path, machine: r.machine === true }))
    .sort((a, b) => `${a.method} ${a.path}`.localeCompare(`${b.method} ${b.path}`));

describe("lazy routes", () => {
  it("list exactly their modules' routes and upload limits, none a form or credentials route", () => {
    for (const [listed, routes] of [
      [SAVED_REPORT_ROUTES, savedReportApiRoutes(shared)],
      [INTAKE_ROUTES, intakeApiRoutes(shared)],
      [EXIT_ROUTES, exitApiRoutes(shared)],
      [API_KEY_ROUTES, apiKeyApiRoutes(shared)],
      [AUTHORITY_MERGE_ROUTES, authorityMergeApiRoutes(shared)],
      [EAC_CPF_IMPORT_ROUTES, eacCpfImportApiRoutes(shared)],
      [MODS_ROUTES, modsApiRoutes(shared)],
      [GIVING_ROUTES, givingApiRoutes(shared)],
      [RECORD_SET_ROUTES, recordSetApiRoutes(shared)],
      [INVENTORY_ROUTES, inventoryApiRoutes(shared)],
      [WIZARD_DRAFT_ROUTES, wizardDraftApiRoutes(shared)],
      [NOTIFICATION_ROUTES, notificationApiRoutes(shared)],
      [WORK_STAGE_ROUTES, workStageApiRoutes(shared)],
      [MAIN_PICTURE_ROUTES, mainPictureApiRoutes(shared)],
      [OLD_MAP_ROUTES, oldMapApiRoutes(shared)],
      [PHOTO_TAG_ROUTES, photoTagApiRoutes(shared)],
      [ITEM_MESSAGE_ROUTES, itemMessageApiRoutes(shared)],
      [MANAGED_SITE_ROUTES, managedSiteApiRoutes({ ...shared, paths: undefined })],
      [ASSESSMENT_ROUTES, assessmentApiRoutes(shared)],
      [CARE_ROUTES, careApiRoutes(shared)],
      [EMERGENCY_ROUTES, emergencyApiRoutes(shared)],
      [PERSONNEL_ROUTES, personnelApiRoutes(shared)],
      [STAFF_TICKET_ROUTES, staffTicketsApiRoutes(shared)],
      [STAFF_MESSAGE_ROUTES, staffMessagesApiRoutes(shared)],
      [STAFF_DIRECTORY_ROUTES, staffDirectoryApiRoutes(shared)],
      [SITE_PICTURE_ROUTES, sitePictureApiRoutes(shared)],
      [INCIDENT_ROUTES, incidentApiRoutes(shared)],
      [RIGHTS_ROUTES, rightsApiRoutes(shared)],
      [REPRODUCTION_ROUTES, reproductionApiRoutes(shared)],
      [MOVEMENT_SIGNATURE_ROUTES, movementSignatureApiRoutes(shared)],
      [COLLECTION_USE_ROUTES, collectionUseApiRoutes(shared)],
      [DOCUMENTATION_ROUTES, documentationApiRoutes(shared)],
      [RECORD_SHEET_ROUTES, recordSheetApiRoutes(shared)],
      [REPORT_SHARE_ROUTES, reportShareApiRoutes({ ...shared, db: {} as never })],
      [BOOK_IMPORT_ROUTES, bookImportApiRoutes(shared)],
      [PROTOCOL_ROUTES, protocolApiRoutes(shared)],
      [COMMUNITY_RECORD_ROUTES, communityRecordApiRoutes(shared)],
      [LOAN_PAPER_ROUTES, loanPaperApiRoutes(shared)],
      [SPECTRUM_CHECK_ROUTES, spectrumCheckApiRoutes(shared)],
      [TREATMENT_ROUTES, treatmentApiRoutes(shared)],
      [SETUP_ROUTES, setupApiRoutes({}, { ...shared, db: {} as never })],
      [SYNC_ROUTES, syncApiRoutes({ ...shared, db: {} as never, limiter: {} as never })],
      [SYNC_LINK_ROUTES, syncLinkApiRoutes(shared)],
      [PORTAL_ROUTES, portalApiRoutes(shared)],
      [PRINTED_FONTS_ROUTES, printedFontsApiRoutes(shared)],
    ] as const) {
      expect(shape(lazyRoutes(listed, () => Promise.resolve(routes)))).toEqual(shape(routes));
      for (const r of routes) {
        expect(r.form ?? false).toBe(false);
        expect(r.credentials ?? false).toBe(false);
      }
    }
  });

  it("answers with the module's handler, loading it once", async () => {
    let loads = 0;
    const routes = lazyRoutes(SAVED_REPORT_ROUTES, () => {
      loads += 1;
      return Promise.resolve(savedReportApiRoutes(shared));
    });
    for (const r of routes) {
      expect(await r.handler({} as never, {} as never)).toBe("handled");
    }
    expect(loads).toBe(1);
  });

  it("loads it again after a load that failed (S-1682)", async () => {
    let loads = 0;
    const [route] = lazyRoutes(SAVED_REPORT_ROUTES, () => {
      loads += 1;
      return loads === 1
        ? Promise.reject(new Error("too many open files"))
        : Promise.resolve(savedReportApiRoutes(shared));
    });
    await expect(route?.handler({} as never, {} as never)).rejects.toThrow("too many open files");
    expect(await route?.handler({} as never, {} as never)).toBe("handled");
    expect(loads).toBe(2);
  });
});
