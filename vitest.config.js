import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The copied Blueprint files are .jsx, outside any tsconfig (T-199b): the same JSX as the rest.
  esbuild: { jsx: "automatic" },
  resolve: {
    // Tests run before the build, so packages import each other's sources.
    alias: {
      // Before "@oculus/core": MARC is its own entry point (T-135b, S-188b).
      "@oculus/core/marc": fileURLToPath(new URL("./packages/core/src/marc.ts", import.meta.url)),
      "@oculus/core/packs": fileURLToPath(new URL("./packages/core/src/packs.ts", import.meta.url)),
      // Read by the admin, which can't load the whole of core (S-1110).
      "@oculus/core/public-address": fileURLToPath(
        new URL("./packages/core/src/public-address.ts", import.meta.url),
      ),
      // The researcher register is its own entry point too (T-198a, D-273).
      "@oculus/core/researchers": fileURLToPath(
        new URL("./packages/core/src/researchers.ts", import.meta.url),
      ),
      // Deaccessions too (T-146a, D-339): loaded only with their screens.
      // Builder pages' revisions (T-131t): loaded only with publishing and their screen.
      "@oculus/core/builder-revisions": fileURLToPath(
        new URL("./packages/core/src/builder-revisions.ts", import.meta.url),
      ),
      "@oculus/core/intakes": fileURLToPath(
        new URL("./packages/core/src/intakes.ts", import.meta.url),
      ),
      "@oculus/core/exits": fileURLToPath(new URL("./packages/core/src/exits.ts", import.meta.url)),
      // The page builder's layout document (T-131g): loaded only with the builder.
      "@oculus/core/site-accessibility": fileURLToPath(
        new URL("./packages/core/src/site-accessibility.ts", import.meta.url),
      ),
      "@oculus/core/legal-starter-words": fileURLToPath(
        new URL("./packages/core/src/legal-starter-words.ts", import.meta.url),
      ),
      "@oculus/core/page-part-list": fileURLToPath(
        new URL("./packages/core/src/page-part-list.ts", import.meta.url),
      ),
      "@oculus/core/theme-color-roles": fileURLToPath(
        new URL("./packages/core/src/theme-color-roles.ts", import.meta.url),
      ),
      "@oculus/core/contrast": fileURLToPath(
        new URL("./packages/core/src/contrast.ts", import.meta.url),
      ),
      "@oculus/core/standard-page-list": fileURLToPath(
        new URL("./packages/core/src/standard-page-list.ts", import.meta.url),
      ),
      "@oculus/core/starter-site": fileURLToPath(
        new URL("./packages/core/src/starter-site.ts", import.meta.url),
      ),
      "@oculus/core/site-checks": fileURLToPath(
        new URL("./packages/core/src/site-checks.ts", import.meta.url),
      ),
      "@oculus/core/builder-styles": fileURLToPath(
        new URL("./packages/core/src/builder-styles.ts", import.meta.url),
      ),
      "@oculus/core/blueprint-move": fileURLToPath(
        new URL("./packages/core/src/blueprint/move.ts", import.meta.url),
      ),
      "@oculus/core/blueprint": fileURLToPath(
        new URL("./packages/core/src/blueprint/index.ts", import.meta.url),
      ),
      "@oculus/core/standard-pages": fileURLToPath(
        new URL("./packages/core/src/standard-pages.ts", import.meta.url),
      ),
      "@oculus/core/reading-page": fileURLToPath(
        new URL("./packages/core/src/reading-page.ts", import.meta.url),
      ),
      "@oculus/core/reading-words": fileURLToPath(
        new URL("./packages/core/src/catalogs/en-reading.ts", import.meta.url),
      ),
      "@oculus/core/builder-words": fileURLToPath(
        new URL("./packages/core/src/catalogs/en-builder.ts", import.meta.url),
      ),
      "@oculus/core/builder-accessibility": fileURLToPath(
        new URL("./packages/core/src/builder-accessibility.ts", import.meta.url),
      ),
      "@oculus/core/builder": fileURLToPath(
        new URL("./packages/core/src/builder-layout.ts", import.meta.url),
      ),
      // Image adjustments (S-437): loaded only with their panel, or where a file has a recipe.
      "@oculus/core/image-adjustments": fileURLToPath(
        new URL("./packages/core/src/image-adjustments.ts", import.meta.url),
      ),
      // Image rights (T-158b): loaded only where a file or record has some.
      // A site picture's citation (S-2760): loaded only with pictures.
      "@oculus/core/picture-citation": fileURLToPath(
        new URL("./packages/core/src/picture-citation.ts", import.meta.url),
      ),
      "@oculus/core/image-rights": fileURLToPath(
        new URL("./packages/core/src/image-rights.ts", import.meta.url),
      ),
      // The name watermark (T-158d): loaded only where a picture has one.
      "@oculus/core/watermark": fileURLToPath(
        new URL("./packages/core/src/watermark.ts", import.meta.url),
      ),
      "@oculus/core/webvtt": fileURLToPath(
        new URL("./packages/core/src/webvtt.ts", import.meta.url),
      ),
      "@oculus/core/sync-plan": fileURLToPath(
        new URL("./packages/core/src/sync-plan.ts", import.meta.url),
      ),
      // Format identification (T-144b1, D-543): loaded only by the background job.
      "@oculus/core/file-formats": fileURLToPath(
        new URL("./packages/core/src/file-formats.ts", import.meta.url),
      ),
      // The format-risk registry's list (S-590, D-770): loaded only by its screen's routes.
      "@oculus/core/format-registry": fileURLToPath(
        new URL("./packages/core/src/format-registry.ts", import.meta.url),
      ),
      // Technical metadata (S-591, D-771): loaded only by the background job.
      "@oculus/core/date-text": fileURLToPath(
        new URL("./packages/core/src/date-text.ts", import.meta.url),
      ),
      "@oculus/core/media-details": fileURLToPath(
        new URL("./packages/core/src/media-details.ts", import.meta.url),
      ),
      "@oculus/core/technical-metadata": fileURLToPath(
        new URL("./packages/core/src/technical-metadata.ts", import.meta.url),
      ),
      // Normalization rules (S-592, D-772): loaded by their screen's routes and the copies' pass.
      "@oculus/core/normalization": fileURLToPath(
        new URL("./packages/core/src/normalization.ts", import.meta.url),
      ),
      // A bag's METS and staff Dublin Core (S-593, D-773): loaded only by the bag builder and check.
      "@oculus/core/mets": fileURLToPath(new URL("./packages/core/src/mets.ts", import.meta.url)),
      "@oculus/core/staff-dublin-core": fileURLToPath(
        new URL("./packages/core/src/staff-dublin-core.ts", import.meta.url),
      ),
      // BagIt bags (T-144b5, D-547): loaded only by the bag builder.
      "@oculus/core/bagit": fileURLToPath(new URL("./packages/core/src/bagit.ts", import.meta.url)),
      // Two-way Archivematica (T-144b6, D-548): loaded only by its pass and routes.
      "@oculus/core/archivematica": fileURLToPath(
        new URL("./packages/core/src/archivematica.ts", import.meta.url),
      ),
      // The preservation history as PREMIS (T-144b3, D-545): loaded only with its route.
      "@oculus/core/premis": fileURLToPath(
        new URL("./packages/core/src/premis.ts", import.meta.url),
      ),
      "@oculus/core/all-words": fileURLToPath(
        new URL("./packages/core/src/all-words.ts", import.meta.url),
      ),
      "@oculus/core/late-words-es": fileURLToPath(
        new URL("./packages/core/src/catalogs/es-late.ts", import.meta.url),
      ),
      "@oculus/core/i18n": fileURLToPath(new URL("./packages/core/src/i18n.ts", import.meta.url)),
      // Collection assessments (T-134, D-405): loaded only with their routes.
      "@oculus/core/assessments": fileURLToPath(
        new URL("./packages/core/src/assessments.ts", import.meta.url),
      ),
      "@oculus/core/loan-agreements": fileURLToPath(
        new URL("./packages/core/src/loan-agreements.ts", import.meta.url),
      ),
      "@oculus/core/deaccessions": fileURLToPath(
        new URL("./packages/core/src/deaccessions.ts", import.meta.url),
      ),
      // Books, photo tags and working stages (T-149, T-195, T-193): loaded
      // only with their routes and screens, never at start-up.
      "@oculus/core/library-books": fileURLToPath(
        new URL("./packages/core/src/library-books.ts", import.meta.url),
      ),
      // Newspaper batches (T-118b1): loaded only by the batch import.
      "@oculus/core/newspaper-batch": fileURLToPath(
        new URL("./packages/core/src/newspaper-batch.ts", import.meta.url),
      ),
      "@oculus/core/profiles": fileURLToPath(
        new URL("./packages/core/src/profiles.ts", import.meta.url),
      ),
      "@oculus/core/mods": fileURLToPath(new URL("./packages/core/src/mods.ts", import.meta.url)),
      "@oculus/core/care-tasks": fileURLToPath(
        new URL("./packages/core/src/care-tasks.ts", import.meta.url),
      ),
      "@oculus/core/personnel": fileURLToPath(
        new URL("./packages/core/src/personnel.ts", import.meta.url),
      ),
      "@oculus/core/staff-tickets": fileURLToPath(
        new URL("./packages/core/src/staff-tickets.ts", import.meta.url),
      ),
      "@oculus/core/staff-messages": fileURLToPath(
        new URL("./packages/core/src/staff-messages.ts", import.meta.url),
      ),
      "@oculus/core/staff-profile-parts": fileURLToPath(
        new URL("./packages/core/src/staff-profile-parts.ts", import.meta.url),
      ),
      "@oculus/core/staff-profile": fileURLToPath(
        new URL("./packages/core/src/staff-profile.ts", import.meta.url),
      ),
      "@oculus/core/emergency": fileURLToPath(
        new URL("./packages/core/src/emergency.ts", import.meta.url),
      ),
      "@oculus/core/reproductions": fileURLToPath(
        new URL("./packages/core/src/reproductions.ts", import.meta.url),
      ),
      "@oculus/core/movement-signatures": fileURLToPath(
        new URL("./packages/core/src/movement-signatures.ts", import.meta.url),
      ),
      "@oculus/core/rights-records": fileURLToPath(
        new URL("./packages/core/src/rights-records.ts", import.meta.url),
      ),
      "@oculus/core/incidents": fileURLToPath(
        new URL("./packages/core/src/incidents.ts", import.meta.url),
      ),
      "@oculus/core/partner-collections": fileURLToPath(
        new URL("./packages/core/src/partner-collections.ts", import.meta.url),
      ),
      "@oculus/core/handwriting": fileURLToPath(
        new URL("./packages/core/src/handwriting.ts", import.meta.url),
      ),
      "@oculus/core/documentation": fileURLToPath(
        new URL("./packages/core/src/documentation.ts", import.meta.url),
      ),
      "@oculus/core/collection-use": fileURLToPath(
        new URL("./packages/core/src/collection-use.ts", import.meta.url),
      ),
      // The position picker's map (S-493b, D-640): loaded only with the picker.
      "@oculus/core/map-picker": fileURLToPath(
        new URL("./packages/core/src/map-picker.ts", import.meta.url),
      ),
      "@oculus/core/map-points": fileURLToPath(
        new URL("./packages/core/src/map-points.ts", import.meta.url),
      ),
      "@oculus/core/main-picture-parts": fileURLToPath(
        new URL("./packages/core/src/main-picture-parts.ts", import.meta.url),
      ),
      "@oculus/core/main-pictures": fileURLToPath(
        new URL("./packages/core/src/main-pictures.ts", import.meta.url),
      ),
      "@oculus/core/name-display": fileURLToPath(
        new URL("./packages/core/src/name-display.ts", import.meta.url),
      ),
      "@oculus/core/old-maps": fileURLToPath(
        new URL("./packages/core/src/old-maps.ts", import.meta.url),
      ),
      "@oculus/core/photo-tags": fileURLToPath(
        new URL("./packages/core/src/photo-tags.ts", import.meta.url),
      ),
      "@oculus/core/work-stages": fileURLToPath(
        new URL("./packages/core/src/work-stages.ts", import.meta.url),
      ),
      // Conservation treatments (T-170a, D-466): loaded only with their routes.
      "@oculus/core/treatments": fileURLToPath(
        new URL("./packages/core/src/treatments.ts", import.meta.url),
      ),
      // Reports shared outside Oculus (T-176a): loaded only by what shares them.
      "@oculus/core/report-shares": fileURLToPath(
        new URL("./packages/core/src/report-shares.ts", import.meta.url),
      ),
      // Batch editing too (T-147b, D-353): loaded only with the set routes.
      // Unfinished wizards (T-179): loaded only with the wizard routes.
      "@oculus/core/notifications": fileURLToPath(
        new URL("./packages/core/src/notifications.ts", import.meta.url),
      ),
      "@oculus/core/wizard-drafts": fileURLToPath(
        new URL("./packages/core/src/wizard-drafts.ts", import.meta.url),
      ),
      "@oculus/core/edtf-text": fileURLToPath(
        new URL("./packages/core/src/edtf-text.ts", import.meta.url),
      ),
      // Visitor groups and cultural protocols (T-172, D-502): loaded only with their operations.
      // Messages from the public about an item (T-196): loaded only with their operations.
      "@oculus/core/item-messages": fileURLToPath(
        new URL("./packages/core/src/item-messages.ts", import.meta.url),
      ),
      "@oculus/core/transcriptions": fileURLToPath(
        new URL("./packages/core/src/transcriptions.ts", import.meta.url),
      ),
      // TK and BC Labels (T-173a): loaded only with their operations.
      "@oculus/core/cultural-labels": fileURLToPath(
        new URL("./packages/core/src/cultural-labels.ts", import.meta.url),
      ),
      // Community records (T-174): loaded only with their operations.
      "@oculus/core/community-records": fileURLToPath(
        new URL("./packages/core/src/community-records.ts", import.meta.url),
      ),
      // The NAGPRA mark (T-171b1): loaded only with its operations.
      "@oculus/core/nagpra-requests": fileURLToPath(
        new URL("./packages/core/src/nagpra-requests.ts", import.meta.url),
      ),
      "@oculus/core/nagpra": fileURLToPath(
        new URL("./packages/core/src/nagpra.ts", import.meta.url),
      ),
      // A Local Contexts Hub project's Labels (T-173c): loaded only by its route.
      "@oculus/core/local-contexts-hub": fileURLToPath(
        new URL("./packages/core/src/local-contexts-hub.ts", import.meta.url),
      ),
      "@oculus/core/cultural-protocols": fileURLToPath(
        new URL("./packages/core/src/cultural-protocols.ts", import.meta.url),
      ),
      "@oculus/core/batch-edit": fileURLToPath(
        new URL("./packages/core/src/batch-edit.ts", import.meta.url),
      ),
      // Nomenclature 4.0's file reader (S-558a): loaded only by its loader.
      "@oculus/core/nomenclature": fileURLToPath(
        new URL("./packages/core/src/nomenclature.ts", import.meta.url),
      ),
      // The Omeka S import (Phase 6, D-526): loaded only with its routes.
      "@oculus/core/omeka": fileURLToPath(new URL("./packages/core/src/omeka.ts", import.meta.url)),
      "@oculus/core/pastperfect": fileURLToPath(
        new URL("./packages/core/src/pastperfect.ts", import.meta.url),
      ),
      "@oculus/core/spreadsheet-import": fileURLToPath(
        new URL("./packages/core/src/spreadsheet-import.ts", import.meta.url),
      ),
      "@oculus/db/browse-filters": fileURLToPath(
        new URL("packages/db/src/browse-filters.ts", import.meta.url),
      ),
      "@oculus/db/partner-collections": fileURLToPath(
        new URL("packages/db/src/partner-collections.ts", import.meta.url),
      ),
      "@oculus/db/public-lists": fileURLToPath(
        new URL("packages/db/src/public-lists.ts", import.meta.url),
      ),
      "@oculus/db/handwriting": fileURLToPath(
        new URL("packages/db/src/handwriting.ts", import.meta.url),
      ),
      "@oculus/db/lessons": fileURLToPath(new URL("packages/db/src/lessons.ts", import.meta.url)),
      "@oculus/db/link-checks": fileURLToPath(
        new URL("packages/db/src/link-checks.ts", import.meta.url),
      ),
      "@oculus/db/insights": fileURLToPath(new URL("packages/db/src/insights.ts", import.meta.url)),
      "@oculus/db/researchers": fileURLToPath(
        new URL("./packages/db/src/researchers.ts", import.meta.url),
      ),
      "@oculus/core": fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url)),
      "@oculus/db/on-demand": fileURLToPath(
        new URL("./packages/db/src/on-demand.ts", import.meta.url),
      ),
      "@oculus/db/authority-merges": fileURLToPath(
        new URL("./packages/db/src/authority-merges.ts", import.meta.url),
      ),
      "@oculus/db/saved-reports": fileURLToPath(
        new URL("./packages/db/src/saved-reports.ts", import.meta.url),
      ),
      // Newspapers' issue lists (T-118): loaded only by a title's public pages.
      "@oculus/db/newspapers": fileURLToPath(
        new URL("./packages/db/src/newspapers.ts", import.meta.url),
      ),
      "@oculus/db/owner-check": fileURLToPath(
        new URL("./packages/db/src/owner-check.ts", import.meta.url),
      ),
      "@oculus/db": fileURLToPath(new URL("./packages/db/src/index.ts", import.meta.url)),
      // Before "@oculus/service": the Omeka S import is its own entry point (T-093, D-528).
      "@oculus/service/omeka-import": fileURLToPath(
        new URL("./packages/service/src/omeka-import-entry.ts", import.meta.url),
      ),
      // The optional CJK fonts for the printed forms (S-127d, D-840), loaded only when used.
      "@oculus/service/bag-check": fileURLToPath(
        new URL("./packages/service/src/bag-check.ts", import.meta.url),
      ),
      // Moving every site to the page builder, in the background job (S-999).
      "@oculus/service/blueprint-move": fileURLToPath(
        new URL("./packages/service/src/site-blueprint-move.ts", import.meta.url),
      ),
      // Closing and erasing exhibits on their days, in the background job (S-2940).
      "@oculus/service/exhibit-dates": fileURLToPath(
        new URL("./packages/service/src/exhibits-away.ts", import.meta.url),
      ),
      "@oculus/service/operator-tool": fileURLToPath(
        new URL("./packages/service/src/operator-tool.ts", import.meta.url),
      ),
      "@oculus/service/cjk-fonts": fileURLToPath(
        new URL("./packages/service/src/cjk-fonts.ts", import.meta.url),
      ),
      "@oculus/service": fileURLToPath(new URL("./packages/service/src/index.ts", import.meta.url)),
    },
  },
  test: {
    // Generous limits for a busy machine (U-008): scrypt sign-ins, several
    // connections and a fresh database's migrations can pass vitest's 5 s
    // default when other work shares the CPUs. A test that hangs still fails.
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // `*.test.tsx` are the admin's screen tests (D-073); each says
    // `// @vitest-environment jsdom` at the top.
    // The public pages' words (T-139a3), loaded as the server loads them.
    setupFiles: [
      "./packages/api/src/vitest-public-words.fixtures.ts",
      "./packages/admin/src/vitest-admin-words.fixtures.ts",
    ],
    include: [
      "packages/*/src/**/*.test.ts",
      "packages/*/src/**/*.test.tsx",
      "scripts/**/*.test.mjs",
    ],
  },
});
