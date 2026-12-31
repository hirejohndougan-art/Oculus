/**
 * The admin's actions Claude is offered through the connector (S-3410,
 * D-1507), with what each does and takes. Made from the code by
 * staff-action-list.test.ts, which says how to write it again.
 */
import type { StaffAction } from "./staff-actions.js";

export const STAFF_ACTIONS: Readonly<Record<string, StaffAction>> = Object.freeze({
  "DELETE /api/accessions/:id/files/:fileId": {},
  "DELETE /api/donors/:agentId/contact": {},
  "DELETE /api/ead-imports/:id/original": {
    body: ["reason"],
  },
  "DELETE /api/managed-sites/:id/deletion": {},
  "DELETE /api/nagpra/documents/:id/consultations/:consultationId/files/:fileId": {},
  "DELETE /api/nagpra/documents/:id/items/:recordId": {},
  "DELETE /api/nagpra/documents/:id/parties/:recordId": {},
  "DELETE /api/old-maps/:fileId": {},
  "DELETE /api/packs/:key": {
    about:
      'DELETE /api/packs/:key with If-Match: "v<revision>": removes an installed pack. System managers with a recent sign-in. No page changes: presets are copied into pages.',
  },
  "DELETE /api/photo-tags/:id": {},
  "DELETE /api/records/:id": {
    body: ["reason", "dropNumbers", "files", "seen"],
  },
  "DELETE /api/records/:id/community-invitations/:invitationId": {
    about: "DELETE /api/records/:id/community-invitations/:invitationId: withdraws an open one.",
  },
  "DELETE /api/records/:id/community-records/:communityId": {},
  "DELETE /api/records/:id/files/:fileId": {},
  "DELETE /api/records/:id/files/:fileId/tracks/:trackId": {
    about: "DELETE /api/records/:id/files/:fileId/tracks/:trackId: removed (204).",
  },
  "DELETE /api/records/:id/sign-in-picture": {},
  "DELETE /api/records/:id/sites/:siteId": {},
  "DELETE /api/reports/saved/:id": {
    about: "DELETE /api/reports/saved/:id?version=<n>: the owner's own, or the organization's.",
  },
  "DELETE /api/researchers/:id": {
    about: "DELETE /api/researchers/:id: delete one and their visits, on request.",
  },
  "DELETE /api/researchers/:id/visits/:visitId": {
    about: "DELETE /api/researchers/:id/visits/:visitId: remove a visit.",
  },
  "DELETE /api/sets/:id": {},
  "DELETE /api/sites/:id/builder-templates/:templateId": {},
  "DELETE /api/sites/:id/cultural-protocols/:protocolId": {},
  "DELETE /api/sites/:id/design/draft": {
    about:
      "DELETE /api/sites/:id/design/draft: throws the drafts away; with ?undo= a part's name, page_list (which built-in pages show, and the order) or a page's or global block's ID, only that change.",
  },
  "DELETE /api/sites/:id/events/:eventId": {},
  "DELETE /api/sites/:id/exhibits/:exhibitId": {
    about:
      "POST /api/sites/:id/exhibits/:exhibitId/past, …/trash and …/put-back { confirm? }, and DELETE /api/sites/:id/exhibits/:exhibitId: moved off the site to Past exhibits or the Trash, put back (a past one is published), or erased from the Trash for good; each with If-Match, the exhibit's tag.",
  },
  "DELETE /api/sites/:id/exhibits/:exhibitId/draft": {},
  "DELETE /api/sites/:id/exhibits/:exhibitId/editors/:userId": {},
  "DELETE /api/sites/:id/exhibits/:exhibitId/preview": {},
  "DELETE /api/sites/:id/exhibits/:exhibitId/publish-date": {},
  "DELETE /api/sites/:id/news/:postId": {
    about: "DELETE /api/sites/:id/news/:postId (If-Match): deletes it.",
  },
  "DELETE /api/sites/:id/personnel/:profileId": {},
  "DELETE /api/sites/:id/publish-date": {},
  "DELETE /api/sites/:id/redirects": {
    about:
      "DELETE /api/sites/:id/redirects?from=<old path>: removes it (404 when there is none). Redirects are live at once, not drafted.",
  },
  "DELETE /api/sites/:id/visitor-groups/:groupId": {},
  "DELETE /api/sites/:id/visitor-groups/:groupId/members/:visitorId": {},
  "DELETE /api/sites/:siteId/handwriting/:pageId": {},
  "DELETE /api/sites/:siteId/insights": {},
  "DELETE /api/sites/:siteId/item-message-readers/:userId": {},
  "DELETE /api/sites/:siteId/item-messages/:id": {},
  "DELETE /api/sites/:siteId/logo": {},
  "DELETE /api/sites/:siteId/media/:mediaId": {},
  "DELETE /api/sites/:siteId/partners/:partnerId": {},
  "DELETE /api/sites/:siteId/picture-folders/:folderId": {},
  "DELETE /api/sites/:siteId/pictures/archive/:recordId": {},
  "DELETE /api/spreadsheet-imports/mappings/:id": {},
  "DELETE /api/stage-sets/:id": {},
  "DELETE /api/wizard-drafts/:id": {},
  "GET /api/accessions": {},
  "GET /api/accessions/:id": {},
  "GET /api/accessions/:id/deed-history": {},
  "GET /api/accessions/:id/files": {},
  "GET /api/accessions/:id/files/:fileId/content": {},
  "GET /api/accessions/:id/files/:fileId/view": {},
  "GET /api/assessments/report": {
    about:
      "GET /api/assessments/report?condition=&priority=&processing=&format=: the working site's current assessments with counts and totals, as JSON or (format=csv) a CSV download, valuations only for people who may edit the site's whole catalog.",
  },
  "GET /api/audit": {
    about: "GET /api/audit?person=&record=&from=&to=&after=&limit=: the change log, newest first.",
  },
  "GET /api/authorities": {
    about:
      "GET /api/authorities?kind=&attention=&q=&after=&limit=: { kind, counts, attentionCounts, authorities, next, truncated }.",
  },
  "GET /api/authorities/:id/photos": {
    about:
      "The pictures on an authority's card over HTTP, for staff: GET /api/authorities/:id/photos ({ photos, more, main?, canChange }) and PUT /api/authorities/:id/main-picture { fileId, part } (part a box in fractions of the picture as shown, or null for its middle), which answers the same list. A record the person may not see, or that isn't a person, family, organization, place or event, answers 404. Loaded on first use (s",
  },
  "GET /api/authorities/:id/uses": {
    about:
      "GET /api/authorities/:id/uses?after=&limit=: { authority, records, next }, the records linking to one. Another site's or organization's record, an item record and a missing one all answer 404.",
  },
  "GET /api/authority-lookup": {
    about:
      "GET /api/authority-lookup?source=lcnaf&q=<words>: up to 20 results, each { label, uri, description? }.",
  },
  "GET /api/authority-lookup/sources": {
    about:
      'GET /api/authority-lookup/sources: the sources and whether look-ups are on, so the editor shows a "Look up" button or the "paste the URI" note.',
  },
  "GET /api/book-lookup": {
    about:
      "**Books:** GET /api/book-lookup?isbn=<isbn> ({ book }: the library-book form's title and fields, or 404 not_found) and GET /api/book-lookup?title=<words> ({ results }, up to 10, each with an ISBN to look up whole when it lists one), asking Open Library (openlibrary.org), or with source=loc the Library of Congress's catalog, under the same switch, limits and log as the authority look-ups. The ISBN is checked before an",
  },
  "GET /api/bookings": {
    about:
      "GET /api/bookings?recordIds=a,b&from=&to=&except=loan:<id>: { bookings }, up to 100 records; except leaves out the booking being changed (use, exhibition, loan or reading_room).",
  },
  "GET /api/care-due": {
    about:
      "GET /api/care-due?withinDays=N (default 90): { today, treatments, valuations, more }, treatments to look at again and objects to value again; valuations is null without Finances.",
  },
  "GET /api/care-staff": {
    about: "GET /api/care-staff?siteId=: { people }, who a task can name.",
  },
  "GET /api/care-tasks": {
    about:
      "GET /api/care-tasks, optionally ?siteId=, ?recordId=, ?locationId= and ?due=true (overdue or due within two weeks): { tasks, more, today, mayAdd }, the soonest due first.",
  },
  "GET /api/care-tasks/:id": {
    about: "GET /api/care-tasks/:id: { task, done }, every time it was done.",
  },
  "GET /api/checkouts": {},
  "GET /api/collection-audits": {
    about:
      "Audits: GET /api/collection-audits?siteId=; POST { siteId, audit }; GET .../:id; POST .../:id/records/:recordId/check { outcome, finding? }; POST .../:id/records/:recordId/fix { fixedOn, fix? }; POST .../:id/finish { findings?, expectedVersion }.",
  },
  "GET /api/collection-audits/:id": {},
  "GET /api/collection-reviews": {
    about:
      "Reviews: GET /api/collection-reviews?siteId=; POST { siteId, review }; GET .../:id; PUT .../:id { review, expectedVersion, finish? }; POST .../:id/results { result }.",
  },
  "GET /api/collection-reviews/:id": {},
  "GET /api/collection-uses": {
    about:
      "GET /api/collection-uses?month=YYYY-MM (or ?from=&to=): { uses, calendar?, more, mayEdit }, each use { use, siteId, version, titles, recordedBy, recordedAt, changedBy, changedAt }.",
  },
  "GET /api/collection-uses/:id": {
    about: "GET /api/collection-uses/:id: one use.",
  },
  "GET /api/collection-uses/counts": {
    about:
      "GET /api/collection-uses/counts?format=csv: finished uses per year and kind (uses, people, different objects) for grant reports, as JSON { counts } or a CSV download.",
  },
  "GET /api/collection-uses/from-request/:submissionId": {
    about:
      "GET /api/collection-uses/from-request/:submissionId: { useId }, the visit a request became, or null.",
  },
  "GET /api/collections": {
    about:
      "GET /api/collections?q=&after=&limit=&targets=1: { collections, next }, the working site's units filed in nothing with what is below each; with targets=1, every unit but items (the move picker), without counts.",
  },
  "GET /api/collections/:id/parts": {
    about:
      "GET /api/collections/:id/parts?after=&limit=: { unit, path, parts, next } (unit and path on the first page only). Another site's or organization's record, a non-unit and a missing one all answer 404. Making a collection or a part and moving a unit go through the ordinary record routes, with every check they make.",
  },
  "GET /api/copies": {},
  "GET /api/custom-roles": {},
  "GET /api/custom-roles/:key/holders": {},
  "GET /api/custom-roles/history": {},
  "GET /api/data-cleaning": {
    about:
      "GET /api/data-cleaning?report=terms|labels&after=&limit=: { report, entries, total, next }, LC terms with no URI or link labels that differ, on the working site.",
  },
  "GET /api/deaccessions": {
    about: "GET /api/deaccessions: { deaccessions }, newest first.",
  },
  "GET /api/deaccessions/:id": {
    about:
      'GET /api/deaccessions/:id: one, with its checks and titles when the person may edit its records; ETag: "v<version>".',
  },
  "GET /api/deaccessions/:id/history": {
    about: "GET /api/deaccessions/:id/history: { versions }, oldest first.",
  },
  "GET /api/deaccessions/report": {},
  "GET /api/deed-form-links": {
    about:
      "GET /api/deed-form-links: the organization's links, newest first, never their secrets (donors.view); ?accessionId= only those made for one accession. Each says when it was first opened.",
  },
  "GET /api/deed-submissions": {
    about: "GET /api/deed-submissions: the organization's signed forms, newest first.",
  },
  "GET /api/deed-submissions/:id": {
    about:
      "GET /api/deed-submissions/:id: one form, its answers, its proof and digestMatches (false: the stored record no longer matches what was signed).",
  },
  "GET /api/deed-submissions/:id/pdf": {
    about:
      "GET /api/deed-submissions/:id/pdf: the fixed PDF of what was signed, always downloaded (file-replies.ts); 409 digest_mismatch for a record that no longer matches.",
  },
  "GET /api/deed-templates": {
    about: "GET /api/deed-templates: the organization's templates.",
  },
  "GET /api/deed-templates/:id": {
    about:
      'GET /api/deed-templates/:id (?version=N for an older one): the template, its approval problems, and ETag: "v<current version>".',
  },
  "GET /api/deed-templates/:id/pdf": {
    about:
      "GET /api/deed-templates/:id/pdf (?accessionId= to fill it from an accession the person may see): the approved version as a printable paper form, always downloaded (file-replies.ts). 409 not_approved for a template not approved; an accession out of sight is 404 like a missing template.",
  },
  "GET /api/deed-templates/:id/pdf/check": {
    about:
      'GET /api/deed-templates/:id/pdf/check (the same ?accessionId=): whether that file is faithful: { pages, replaced, unprintable, font }, the characters the font can\'t print and so printed as "?" (each once, at most 20). Only counts and characters of what the paper form shows the donor; never the file or staff-only content. The screen warns from it before the download.',
  },
  "GET /api/deed-templates/starters": {
    about: "GET /api/deed-templates/starters: the starters that ship with Oculus.",
  },
  "GET /api/deed-templates/starters/:key": {
    about: "GET /api/deed-templates/starters/:key: one, with its wording.",
  },
  "GET /api/deleted-records": {},
  "GET /api/directory": {
    about:
      "GET /api/directory: the signed index's entries, each with what is installed of it (installed: the installed version, or null), and where it was read from. 503 directory_unavailable when this server has no directory (no update keys, or OCULUS_UPDATE_SOURCE=off); 502 with the refusal's code when the index can't be fetched or trusted (bad_signature, unknown_key, timed_out, too_large, …).",
  },
  "GET /api/documentation-plans": {
    about:
      "Plans: GET /api/documentation-plans?siteId= gives { plans, backlog, today, mayEdit }; POST there { siteId, plan }; PUT .../:id { plan, expectedVersion }; POST .../:id/projects { project } and PUT /api/documentation-projects/:id { project, expectedVersion }, each answering the plan; GET /api/documentation-staff?siteId= the people a project can name.",
  },
  "GET /api/documentation-staff": {},
  "GET /api/donors": {},
  "GET /api/donors/:agentId/contact": {},
  "GET /api/ead-imports": {},
  "GET /api/ead-imports/:id/original": {},
  "GET /api/ead-imports/jobs": {},
  "GET /api/ead-imports/jobs/:jobId": {},
  "GET /api/entry-terms": {
    about:
      "GET /api/entry-terms?siteId=: { text, version, starter?, mayEdit }; PUT with { siteId, text, expectedVersion } saves the next version.",
  },
  "GET /api/exhibitions": {
    about:
      "GET /api/exhibitions: { exhibitions }, each { exhibition, version, updatedAt, overlaps }, newest first.",
  },
  "GET /api/exhibitions/:id": {
    about: 'GET /api/exhibitions/:id: one, ETag: "v<version>".',
  },
  "GET /api/exhibitions/:id/history": {
    about: "GET /api/exhibitions/:id/history: { versions }, oldest first.",
  },
  "GET /api/exits": {
    about: "GET /api/exits: { exits }, newest first, each with overdue.",
  },
  "GET /api/exits/:id": {
    about: 'GET /api/exits/:id: one, ETag: "v<version>".',
  },
  "GET /api/exits/:id/history": {
    about: "GET /api/exits/:id/history: { versions }, oldest first.",
  },
  "GET /api/exits/:id/signatures": {
    about:
      "GET /api/intakes/:id/signatures and GET /api/exits/:id/signatures: { signatures, version, terms, maySign }, the newest first; POST with { signerName, signature, termsVersion } and If-Match keeps one. 201, the intake's or exit's version in ETag.",
  },
  "GET /api/file-holds": {},
  "GET /api/gift-campaigns": {
    about: "GET /api/gift-funds, GET /api/gift-campaigns: { funds } / { campaigns }.",
  },
  "GET /api/gift-funds": {
    about: "GET /api/gift-funds, GET /api/gift-campaigns: { funds } / { campaigns }.",
  },
  "GET /api/gifts/:id/history": {
    about: "GET /api/gifts/:id/history: { versions }.",
  },
  "GET /api/gifts/by-year": {},
  "GET /api/identifier-types": {},
  "GET /api/incidents": {
    about:
      "GET /api/incidents, optionally ?siteId= or ?recordId=: { incidents, mayAdd }, the latest first.",
  },
  "GET /api/incidents/:id": {
    about: "GET /api/incidents/:id; PUT with { incident, expectedVersion }.",
  },
  "GET /api/incidents/:id/objects/:recordId/description": {
    about:
      "GET /api/incidents/:id/objects/:recordId/description: what a description for the police starts from; POST .../description.pdf { fields, photos? } prints it, with up to 10 of the object's pictures.",
  },
  "GET /api/incidents/:id/report.pdf": {
    about:
      "GET /api/incidents/:id/report.pdf: the whole incident, its condition reports' pictures drawn from their thumbnails.",
  },
  "GET /api/insurance-policies": {
    about:
      "GET /api/insurance-policies, optionally ?recordId= (those naming it) or ?dueWithin= (days, ending soon): { policies }, each one the person holds Finances for.",
  },
  "GET /api/insurance-policies/:id/history": {
    about:
      "GET /api/insurance-policies/:id/history: { versions, hidden }, oldest first, each version the person holds Finances for.",
  },
  "GET /api/intakes": {
    about: "GET /api/intakes: { intakes }, newest first, each with overdue.",
  },
  "GET /api/intakes/:id": {
    about: 'GET /api/intakes/:id: one, ETag: "v<version>".',
  },
  "GET /api/intakes/:id/history": {
    about: "GET /api/intakes/:id/history: { versions }, oldest first.",
  },
  "GET /api/intakes/:id/signatures": {
    about:
      "GET /api/intakes/:id/signatures and GET /api/exits/:id/signatures: { signatures, version, terms, maySign }, the newest first; POST with { signerName, signature, termsVersion } and If-Match keeps one. 201, the intake's or exit's version in ETag.",
  },
  "GET /api/inventories": {
    about:
      'Inventory checks over HTTP: GET /api/inventories ({ inventories }: those of the sites the person sees whole), POST /api/inventories { siteId, name, scope } (201, { inventory } with its entries), GET /api/inventories/:id, POST /api/inventories/:id/marks { recordId, action: "found" | "missing" | "undo", locationId?, note? }, POST /api/inventories/:id/finish { expectedVersion, confirm: true, applyMoves? }, and GET /api/',
  },
  "GET /api/inventories/:id": {
    about:
      'Inventory checks over HTTP: GET /api/inventories ({ inventories }: those of the sites the person sees whole), POST /api/inventories { siteId, name, scope } (201, { inventory } with its entries), GET /api/inventories/:id, POST /api/inventories/:id/marks { recordId, action: "found" | "missing" | "undo", locationId?, note? }, POST /api/inventories/:id/finish { expectedVersion, confirm: true, applyMoves? }, and GET /api/',
  },
  "GET /api/invitations": {
    about:
      "GET /api/invitations: { invitations }, not answered yet, those the viewer could have sent; DELETE /api/invitations/:id withdraws one.",
  },
  "GET /api/item-messages": {},
  "GET /api/loan-agreement-wordings": {
    about:
      "GET /api/loan-agreement-wordings: { wordings, blanks, mayChange }, one wording for loans out and one for loans in; version 0 is the starter.",
  },
  "GET /api/loans": {
    about:
      "GET /api/loans: the loan book the person may see, { loans }, each { loan, version, state }.",
  },
  "GET /api/loans/:id": {
    about: 'GET /api/loans/:id: one loan with its fit-to-move warnings, ETag: "v<version>".',
  },
  "GET /api/loans/:id/agreement": {
    about: "GET /api/loans/:id/agreement: that loan's agreement, filled in.",
  },
  "GET /api/loans/:id/history": {
    about: "GET /api/loans/:id/history: { versions }, oldest first.",
  },
  "GET /api/loans/:id/items/:recordId/accessions": {
    about:
      "GET /api/loans/:id/items/:recordId/accessions: { accessions }, the accessions naming that borrowed item, to mark it kept by one: for people with Donor relations who may change the loan.",
  },
  "GET /api/loans/due": {
    about:
      "GET /api/loans/due?withinDays=N (default 30): { loans, canRemind }, agreed loans with something owed that end by then or have ended; canRemind is whether Oculus has mail set up.",
  },
  "GET /api/loans/overdue": {
    about:
      "GET /api/loans/overdue: { loans }, the state of each loan past its end with items not settled.",
  },
  "GET /api/loans/unexplained-moves": {
    about:
      "GET /api/loans/unexplained-moves: { departures, loanOutMoves, arrivals }, the moves no loan explains.",
  },
  "GET /api/local-contexts/projects/:projectId": {
    about:
      "GET /api/local-contexts/projects/:projectId: { projectId, title, labels, unmatched } (core's labelsFromHubProject). Nothing is stored: staff save the list through PUT /api/records/:id/cultural-labels, as any list, so who may change a record's Labels is decided there. Asking again refreshes them.",
  },
  "GET /api/local-contexts/status": {
    about:
      'GET /api/local-contexts/status: { enabled }, so a record\'s Labels panel shows "Fetch from the Hub" or the "enter them by hand" note.',
  },
  "GET /api/mailing-list": {},
  "GET /api/managed-sites": {
    about: "GET /api/managed-sites.",
  },
  "GET /api/me/profiles": {
    about:
      "GET /api/me/profiles: the signed-in person's own; PUT /api/me/profiles/:siteId { listed, profile } (If-Match).",
  },
  "GET /api/membership-levels": {
    about: "GET /api/membership-levels: { levels }, each { level, version, updatedAt }.",
  },
  "GET /api/membership-reminders": {},
  "GET /api/memberships/:id/history": {
    about: "GET /api/memberships/:id/history: { versions }, oldest first.",
    body: ["key"],
  },
  "GET /api/memberships/due": {},
  "GET /api/missing-records": {},
  "GET /api/nagpra/documents": {
    about:
      "Summaries and inventories: GET /api/nagpra/documents ({ today, documents, canCreateOn }); POST there { siteId, kind, document, dueOn? } (201); GET/PUT /api/nagpra/documents/:id (PUT: { expectedVersion, document, dueOn?, completedOn? }); …/history ({ changes }); PUT/DELETE …/items/:recordId (PUT: { item, expectedVersion? }); POST …/extensions { extension } (201); POST …/extensions/:extensionId/decide { outcome, decide",
  },
  "GET /api/nagpra/documents/:id": {},
  "GET /api/nagpra/documents/:id/consultations/:consultationId/files/:fileId/content": {},
  "GET /api/nagpra/documents/:id/consultations/:consultationId/files/:fileId/view": {},
  "GET /api/nagpra/documents/:id/history": {},
  "GET /api/nagpra/settings": {
    about: "GET /api/nagpra/settings: { enabled, canChange }.",
  },
  "GET /api/name-groups": {
    about:
      "GET /api/name-groups?template=&text=&link=&all=1&after=&limit=: { groups, next, truncated, linkKinds }, names typed in a text field grouped by likely match. Reads only: the admin links a group through the ordinary record routes.",
  },
  "GET /api/new-place-map": {},
  "GET /api/newspaper-import": {
    about:
      "GET /api/newspaper-import: whether the folder is set up, the batches in the organization's folder, which have a report, and the job running or last run;",
  },
  "GET /api/newspaper-import/report": {
    about: "GET /api/newspaper-import/report?batch=: that batch's last report.",
  },
  "GET /api/next-number": {
    about:
      "GET /api/next-number?field=&start=: { value }, the number to fill in, { example } when its start must be typed first, or {}.",
  },
  "GET /api/nomenclature": {},
  "GET /api/notifications": {
    about:
      "GET /api/notifications: { notifications, unread, urgent, muted, missing }: every one, snoozed and cleared included with their marks, urgent first, then newest first.",
  },
  "GET /api/notifications/count": {
    about:
      "GET /api/notifications/count: { unread, urgent }, asked once for a page load; kept a few minutes.",
  },
  "GET /api/omeka-import": {
    about:
      "GET /api/omeka-import: the status (folder set up, snapshot, mapping saved, report kept, the job running or last run);",
  },
  "GET /api/omeka-import/mapping": {},
  "GET /api/omeka-import/report": {
    about: "GET /api/omeka-import/report: the last import's report (JSON), for download.",
  },
  "GET /api/organization/approval-step": {},
  "GET /api/organization/ead-settings": {},
  "GET /api/organization/sign-in-pictures": {},
  "GET /api/organization/time-zone": {},
  "GET /api/packs": {
    about:
      "GET /api/packs: the installed widget and section packs, each { pack, sha256, revision, installedAt } (or { key, unreadable } for one core no longer accepts). System managers.",
  },
  "GET /api/pastperfect-imports": {
    about:
      "GET /api/pastperfect-imports: the working site's imports, with how much each made and how much an undo took back.",
  },
  "GET /api/people": {
    about:
      "GET /api/people: the members the person may see, with the roles they may see, and what they may do (rights).",
  },
  "GET /api/people/:id": {
    about:
      "GET /api/people/:id: one member; for system managers also their live sessions (never a token or an address) and two-step status.",
  },
  "GET /api/people/:id/sign-in-accounts": {
    about:
      "GET /api/people/:id/sign-in-accounts: { accounts }, the sign-in providers' accounts tied to the person (provider, when), for system managers; POST …/:providerId/untie unties one with a recent sign-in and ends the sessions begun with it ({ ended }).",
  },
  "GET /api/photo-tags/people-without-photos": {},
  "GET /api/photo-tags/unidentified": {},
  "GET /api/planned-checks": {
    about:
      "GET /api/planned-checks, optionally ?siteId= and ?due=true: { checks }, planned condition checks not made yet.",
  },
  "GET /api/pledges/:id/history": {
    about:
      "Pledges: GET /api/records/:id/pledges ({ pledges }, each with its standing where amounts may be seen), POST /api/pledges { pledge }, PUT /api/pledges/:id with If-Match, GET /api/pledges/:id/history.",
  },
  "GET /api/policy-reminders": {},
  "GET /api/profiles": {
    about:
      'GET /api/profiles: every profile with its templates and record types, and how far this organization has it ("applied", "partly" or "not_applied"), for anyone who may read templates.',
  },
  "GET /api/proposals": {},
  "GET /api/proposals/:changeId": {},
  "GET /api/reading-room/retention": {
    about: "GET /api/reading-room/retention: { years }.",
  },
  "GET /api/reading-room/statistics": {
    about:
      "GET /api/reading-room/statistics?siteId=…&from=YYYY-MM&to=YYYY-MM: visits and items out by month, the records used most, the topics.",
  },
  "GET /api/record-titles": {
    about:
      "GET /api/record-titles?ids=<ID>,<ID>: { titles }, what 1 to 50 records are called, by ID; one the person may not view is left out.",
  },
  "GET /api/record-types": {
    about:
      "The admin's lists: GET /api/records (the working site's items, filtered by state and record type, sorted, or searched), GET /api/record-types, GET /api/working-site (what the person may do there), and GET /api/records/:id says what the person may do with the record (can) and what it inherits (inherited).",
  },
  "GET /api/records": {
    about:
      "The admin's lists: GET /api/records (the working site's items, filtered by state and record type, sorted, or searched), GET /api/record-types, GET /api/working-site (what the person may do there), and GET /api/records/:id says what the person may do with the record (can) and what it inherits (inherited).",
  },
  "GET /api/records/:id": {
    about:
      "The admin's lists: GET /api/records (the working site's items, filtered by state and record type, sorted, or searched), GET /api/record-types, GET /api/working-site (what the person may do there), and GET /api/records/:id says what the person may do with the record (can) and what it inherits (inherited).",
  },
  "GET /api/records/:id/assessments": {
    about:
      "GET /api/records/:id/assessments and GET /api/storage/locations/:id/assessments: { assessments }, each { assessment, valuationHidden, recordedBy, recordedAt }, the current one first.",
  },
  "GET /api/records/:id/care-needs": {
    about:
      "GET /api/records/:id/care-needs: { needs, version, checkState, mayEdit, history }; PUT with { needs, expectedVersion } saves the next version (0 for the first).",
  },
  "GET /api/records/:id/community-records": {
    about:
      "GET /api/records/:id/community-records: { recordId, communityRecords, invitations, canEdit, canPublish }. Someone who may not change them gets only those the public may read.",
  },
  "GET /api/records/:id/community-records/history": {
    about: "GET /api/records/:id/community-records/history: { changes }.",
  },
  "GET /api/records/:id/compare": {},
  "GET /api/records/:id/condition-checks": {
    about: "GET /api/records/:id/condition-checks: { checks, fitToday }.",
  },
  "GET /api/records/:id/cultural-labels": {
    about:
      "GET /api/records/:id/cultural-labels: the record's Labels and Notices in order, with their names, when they were last set, and canChange.",
  },
  "GET /api/records/:id/cultural-labels/history": {
    about:
      "GET /api/records/:id/cultural-labels/history: { changes }, newest first, each with the list it made (those who may change them).",
  },
  "GET /api/records/:id/cultural-protocol": {
    about:
      "GET /api/records/:id/cultural-protocol: the record's protocol, when it was put under it, and canSet and canChange.",
  },
  "GET /api/records/:id/deaccessions": {
    about: "GET /api/records/:id/deaccessions: { deaccessions } naming it.",
  },
  "GET /api/records/:id/deed-of-gift": {},
  "GET /api/records/:id/deletion": {},
  "GET /api/records/:id/eac-cpf": {},
  "GET /api/records/:id/ead": {},
  "GET /api/records/:id/events": {
    about:
      "GET /api/records/:id/events: { events }, each { event, recordedBy, recordedAt }, the most recent first.",
  },
  "GET /api/records/:id/exhibitions": {
    about: "GET /api/records/:id/exhibitions: { exhibitions }, a record's exhibition history.",
  },
  "GET /api/records/:id/exits": {
    about: "GET /api/records/:id/exits: { exits } naming the record.",
  },
  "GET /api/records/:id/extent": {
    about:
      "GET /api/records/:id/extent: calculate extent: { containers, withoutProfile, cubicFeet, notInContainers, draft } for the record and everything filed under it.",
  },
  "GET /api/records/:id/files": {},
  "GET /api/records/:id/files/:fileId/access-copy": {},
  "GET /api/records/:id/files/:fileId/content": {},
  "GET /api/records/:id/files/:fileId/history": {},
  "GET /api/records/:id/files/:fileId/play": {},
  "GET /api/records/:id/files/:fileId/premis.xml": {},
  "GET /api/records/:id/files/:fileId/preservation-copy": {},
  "GET /api/records/:id/files/:fileId/technical": {},
  "GET /api/records/:id/files/:fileId/text": {
    about:
      "GET /api/records/:id/files/:fileId/text: { pages, reading }, each page that has text, without it; and whether the file waits to be read by machine.",
  },
  "GET /api/records/:id/files/:fileId/text/:page": {},
  "GET /api/records/:id/files/:fileId/thumbnail": {},
  "GET /api/records/:id/files/:fileId/tracks": {
    about: "GET /api/records/:id/files/:fileId/tracks: { tracks }, without text.",
  },
  "GET /api/records/:id/files/:fileId/tracks/:trackId/vtt": {
    about:
      "GET /api/records/:id/files/:fileId/tracks/:trackId/vtt: the track as text/vtt, for a <track> (vttReply).",
  },
  "GET /api/records/:id/files/:fileId/view": {},
  "GET /api/records/:id/finding-aid.pdf": {},
  "GET /api/records/:id/gifts": {
    about: "GET /api/records/:id/gifts: { gifts }, an agent's, newest first.",
  },
  "GET /api/records/:id/hidden": {},
  "GET /api/records/:id/image-adjustments": {},
  "GET /api/records/:id/image-adjustments/:fileId/preview": {},
  "GET /api/records/:id/image-rights": {},
  "GET /api/records/:id/intakes": {
    about: "GET /api/records/:id/intakes: { intakes } naming the record.",
  },
  "GET /api/records/:id/item-messages/count": {},
  "GET /api/records/:id/marc": {},
  "GET /api/records/:id/memberships": {
    about: "GET /api/records/:id/memberships: { memberships }, an agent's, newest joined first.",
  },
  "GET /api/records/:id/mods": {
    about:
      "GET /api/records/:id/mods: a record the person may view as MODS 3.8, a download, staff fields included where the template maps or cites a Dublin Core term for them (the public /records/:id/mods holds only what the public sees). Shares the EAD export's rate bucket.",
  },
  "GET /api/records/:id/nagpra": {
    about: "GET /api/records/:id/nagpra: { recordId, mark, canChange } (nagpra.view).",
  },
  "GET /api/records/:id/nagpra/consents": {
    about:
      "GET /api/records/:id/nagpra/consents: { recordId, marked, today, consents, canChange } (nagpra.view).",
  },
  "GET /api/records/:id/nagpra/handling": {
    about:
      "GET /api/records/:id/nagpra/handling: { recordId, handling } for anyone who may see the record.",
  },
  "GET /api/records/:id/nagpra/history": {
    about: "GET /api/records/:id/nagpra/history: { changes }, newest first.",
  },
  "GET /api/records/:id/old-maps": {
    about:
      "Old maps laid over today's, over HTTP, for staff: GET /api/records/:id/old-maps ({ pictures }: the pictures of an item or a scan, and what each lined up one covers), PUT /api/old-maps/:fileId { annotation?, shown?, expectedVersion } (the Georeference Annotation as pasted or read from an uploaded file) and DELETE /api/old-maps/:fileId?version=N. A record or picture the person may not see answers 404. Loaded on first u",
  },
  "GET /api/records/:id/page-uses": {},
  "GET /api/records/:id/photo-tags": {
    about:
      "People tagged in a photo over HTTP, for staff: GET /api/records/:id/photo-tags ({ tags, history }: the tags on the files of a record and of its digital assets, and their last changes), PUT /api/photo-tags/:id { tag, expectedVersion } (201 when new), and DELETE /api/photo-tags/:id?version=N; and the work lists GET /api/photo-tags/unidentified and GET /api/photo-tags/people-without-photos (?after=&limit=: { records, ne",
  },
  "GET /api/records/:id/pledges": {
    about:
      "Pledges: GET /api/records/:id/pledges ({ pledges }, each with its standing where amounts may be seen), POST /api/pledges { pledge }, PUT /api/pledges/:id with If-Match, GET /api/pledges/:id/history.",
  },
  "GET /api/records/:id/position": {},
  "GET /api/records/:id/position/map": {},
  "GET /api/records/:id/public-page": {
    about:
      "GET /api/records/:id/public-page: whether the record can be seen on its site's public pages now, asked through the public reader as any visitor would be: { url } (with pendingChange: true for its editors while a change of it waits for approval), or { reason }: draft, ready_for_review, withdrawn, no_site, no_public_address, no_mapping (its template has no Dublin Core mapping) or not_shown (published, but its access se",
  },
  "GET /api/records/:id/reading-room": {
    about:
      "GET /api/records/:id/reading-room: whether a record is out in a reading room now (the researcher's name only for those who may see that reading room's researchers).",
  },
  "GET /api/records/:id/reproduction": {
    about:
      "GET /api/records/:id/reproduction: a digital asset's own maker, day, method, reference and rights as a copy; PUT with { reproduction, expectedVersion } saves the next version (0 for the first).",
  },
  "GET /api/records/:id/returnable-files": {},
  "GET /api/records/:id/scans": {},
  "GET /api/records/:id/shares": {},
  "GET /api/records/:id/sites": {},
  "GET /api/records/:id/stage": {},
  "GET /api/records/:id/storage": {
    about: "GET /api/records/:id/storage: { whereabouts, history }.",
  },
  "GET /api/records/:id/text": {
    about:
      "GET /api/records/:id/text: the Text tab's list, { files }: each file that takes text, { fileId, pages, checked, reading }.",
  },
  "GET /api/records/:id/transcription": {
    about:
      "GET /api/records/:id/transcription: whether the record is open for transcription, its columns, its pages done and waiting, and canChange.",
  },
  "GET /api/records/:id/transcription-tables": {
    about: "GET /api/records/:id/transcription-tables: { tables }.",
  },
  "GET /api/records/:id/treatments": {
    about:
      "GET /api/records/:id/treatments: { treatments }, each { treatment, version, costHidden, savedBy, savedAt }, the latest proposed first.",
  },
  "GET /api/records/:id/valuations": {
    about:
      "GET /api/records/:id/valuations: { valuations }, the current first, for people with Finances there (else 403).",
  },
  "GET /api/records/:id/versions": {},
  "GET /api/records/:id/versions/:version": {},
  "GET /api/records/:id/volunteer": {
    about: "GET /api/records/:id/volunteer: { profile?, hours, totalHours }.",
  },
  "GET /api/relationship-types": {
    about: "GET /api/relationship-types: { types }, each { type, version }.",
  },
  "GET /api/report-replies": {
    about:
      "GET /api/report-replies?recordId= or ?locationId=: { replies }; GET .../:id/photos/:n one's photograph, once scanned; POST .../:id/accept { condition?, photoTemplateKey? }; POST .../:id/dismiss.",
  },
  "GET /api/report-replies/:id/photos/:n": {},
  "GET /api/report-shares": {
    about:
      "GET /api/report-shares?recordId= or ?locationId=: { reports, shares, mayShare }, never a link's secret.",
  },
  "GET /api/reports/saved": {
    about:
      "GET /api/reports/saved: the organization's reports, the person's own and those shared with sites they see whole here, and whether they may keep one for the whole organization.",
  },
  "GET /api/reports/saved/:id": {
    about:
      "GET /api/reports/saved/:id: one, with its definition, to run with POST /api/reports/run.",
  },
  "GET /api/reproduction-requests": {
    about:
      "GET /api/reproduction-requests, optionally ?siteId= or ?recordId=: { requests, mayAdd, mayDecide }, the latest asked first.",
  },
  "GET /api/reproduction-requests/:id": {
    about:
      "GET /api/reproduction-requests/:id; PUT with { request, expectedVersion }: approving and refusing are changes of its status.",
  },
  "GET /api/researchers": {},
  "GET /api/researchers/:id": {
    about: "GET /api/researchers/:id: one, with their visits (ETag).",
  },
  "GET /api/researchers/:id/history": {
    about: "GET /api/researchers/:id/history: the change log (no names).",
  },
  "GET /api/returns-due": {
    about:
      "GET /api/returns-due: { due }, intakes and exits due back within two weeks or late, the soonest first.",
  },
  "GET /api/review-queue": {},
  "GET /api/rights-records": {
    about:
      "GET /api/rights-records, optionally ?siteId=, ?recordId= and ?due=true (about to end, or past their last day): { rights, mayAdd }, the soonest to end first.",
  },
  "GET /api/rights-records/:id": {
    about: "GET /api/rights-records/:id; PUT with { rights, expectedVersion }.",
  },
  "GET /api/roles": {
    about:
      "GET /api/roles: the built-in roles and the organization's custom roles, with their permissions.",
  },
  "GET /api/salvage-priority": {
    about:
      "GET /api/salvage-priority?recordId= or ?locationId=: { priority, note, mayEdit }; PUT with { recordId | locationId, priority, note? } sets it, or takes it away with priority: null.",
  },
  "GET /api/search": {},
  "GET /api/sets": {
    about:
      "Saved sets of records over HTTP, as saved reports are (saved-reports-api.ts): GET /api/sets ({ sets }: the person's own and those shared with sites they see whole), GET /api/sets/:id ({ set }, with the records the reader may see and how many are hidden), PUT /api/sets/:id { name, shared, contents, expectedVersion } (201 when new), DELETE /api/sets/:id?version=N (the owner's own). A set the person may not see answers ",
  },
  "GET /api/sets/:id": {
    about:
      "Saved sets of records over HTTP, as saved reports are (saved-reports-api.ts): GET /api/sets ({ sets }: the person's own and those shared with sites they see whole), GET /api/sets/:id ({ set }, with the records the reader may see and how many are hidden), PUT /api/sets/:id { name, shared, contents, expectedVersion } (201 when new), DELETE /api/sets/:id?version=N (the owner's own). A set the person may not see answers ",
  },
  "GET /api/shares/:id": {},
  "GET /api/similar-tickets": {
    about: "GET /api/similar-tickets?words=: { tickets }.",
  },
  "GET /api/sites/:id/advanced-design": {},
  "GET /api/sites/:id/builder-templates": {},
  "GET /api/sites/:id/cultural-protocols": {
    about:
      "GET /api/sites/:id/cultural-protocols: { protocols } (also for the site's records' editors and publishers, to choose from).",
  },
  "GET /api/sites/:id/deed-templates": {},
  "GET /api/sites/:id/design": {
    about:
      "GET /api/sites/:id/design: the site's design drafts: { draft: { theme, …, tag } }, theme null without a draft; the ETag is \"<tag>\", the drafts' version, which publish and discard take as If-Match (428 without; 412 version_conflict when a draft changed since).",
  },
  "GET /api/sites/:id/emergency-plan": {
    about:
      "GET /api/sites/:id/emergency-plan: { plan, version, mayEdit, history, salvage, more }; PUT with { plan, expectedVersion } saves the next version (0 for the first).",
  },
  "GET /api/sites/:id/emergency-plan.pdf": {
    about:
      "GET /api/sites/:id/emergency-plan.pdf: the plan and the salvage list by place, to print and keep for when there is no network.",
  },
  "GET /api/sites/:id/events": {},
  "GET /api/sites/:id/events/importable": {
    about:
      "GET /api/sites/:id/events/importable: the published, not yet ended events of every other site on the install, { events: [{ sourceSiteId, eventId, site, organization, event }] }, soonest first. The one read across organizations.",
  },
  "GET /api/sites/:id/exhibits/:exhibitId": {
    about:
      "GET /api/sites/:id/exhibits/:exhibitId: one exhibit with how its own draft stands and its tag; POST …/publish { confirm? } and POST …/unpublish {} make it live or take it down, and DELETE …/draft throws its draft away, each with If-Match its tag; none touches the site's own draft or another exhibit's.",
  },
  "GET /api/sites/:id/exhibits/:exhibitId/editors": {},
  "GET /api/sites/:id/exhibits/:exhibitId/gone-items": {},
  "GET /api/sites/:id/exhibits/:exhibitId/preview": {},
  "GET /api/sites/:id/exhibits/:exhibitId/publish-date": {},
  "GET /api/sites/:id/field-display": {
    about:
      "GET /api/sites/:id/field-display: the fields the site's public pages leave out, live: { display: { hidden }, version, templates }, templates being the organization's templates with their public fields only (hideable false for rights).",
  },
  "GET /api/sites/:id/footer-credit": {},
  "GET /api/sites/:id/header-footer": {
    about:
      "GET /api/sites/:id/header-footer: the site's live header and footer, { headerFooter: { header, footer }, version }.",
  },
  "GET /api/sites/:id/header-versions": {},
  "GET /api/sites/:id/image-rights": {},
  "GET /api/sites/:id/languages": {},
  "GET /api/sites/:id/menus": {
    about:
      "GET /api/sites/:id/menus: the site's live menus, { menus: { main, footer }, version } (version 0 before any).",
  },
  "GET /api/sites/:id/news": {
    about:
      "GET /api/sites/:id/news: { posts }, newest date first, each { id, post: { title, slug, date, paragraphs, mediaId? }, state, version, … }.",
  },
  "GET /api/sites/:id/other-sites": {},
  "GET /api/sites/:id/other-sites/:recordId": {},
  "GET /api/sites/:id/other-sites/:recordId/picture": {},
  "GET /api/sites/:id/packs": {
    about:
      "GET /api/sites/:id/packs: { packs }, the installed packs as the site's managers see them, each with offered and, when it is, its presets; PUT with { offered: [keys] } chooses which the site's page builder offers.",
  },
  "GET /api/sites/:id/page-summary": {
    about:
      "GET /api/sites/:id/page-summary: how many there are, the standard pages the site has and hides, and with features=1 what its pages use.",
  },
  "GET /api/sites/:id/pages": {
    about:
      "GET /api/sites/:id/pages?kind=&find=&words=&state=&exhibit=&sort=&offset=&limit=: some of the site's pages, global blocks and exhibits, as they would be with everything published, by name and address, never what they hold: { parts, total, offset }, 50 at a time, at most 100. ids and addresses (separated by commas) ask for those by name; words finds every word typed, in any order, ignoring accents; exhibit=none for pa",
  },
  "GET /api/sites/:id/pages/:pageId": {
    about:
      "GET /api/sites/:id/pages/:pageId: one of them whole, { page }, with its version (404 unknown_page).",
  },
  "GET /api/sites/:id/pages/:pageId/revisions": {},
  "GET /api/sites/:id/pages/:pageId/revisions/:revision": {},
  "GET /api/sites/:id/personnel": {
    about:
      "GET /api/sites/:id/personnel: { types, typesVersion, people }, for the site's managers, each profile whole, shown or not.",
  },
  "GET /api/sites/:id/public-access": {},
  "GET /api/sites/:id/public-subjects": {},
  "GET /api/sites/:id/publish-date": {},
  "GET /api/sites/:id/redirects": {
    about:
      "GET /api/sites/:id/redirects (?after=<old path>): the site's redirects from old links, 200 a page by old path, { redirects: [{ from, to, changedBy, changedAt }], total, next }.",
  },
  "GET /api/sites/:id/rights-choices": {},
  "GET /api/sites/:id/search": {
    about:
      'GET /api/sites/:id/search: the site\'s search and sharing settings, { settings: { indexing, description }, version } (the defaults and version 0 before any), with ETag: "v<version>".',
  },
  "GET /api/sites/:id/share-offers": {},
  "GET /api/sites/:id/shared-items": {},
  "GET /api/sites/:id/showings": {},
  "GET /api/sites/:id/shown-images/:image": {
    body: ["note"],
  },
  "GET /api/sites/:id/shown-records": {},
  "GET /api/sites/:id/shown-records/:recordId/picture": {},
  "GET /api/sites/:id/shown-records/:recordId/source": {},
  "GET /api/sites/:id/submissions": {},
  "GET /api/sites/:id/submissions/:submissionId": {
    about: "GET /api/sites/:id/submissions/:submissionId: { submission }.",
  },
  "GET /api/sites/:id/submissions/:submissionId/records": {
    about:
      "GET /api/sites/:id/submissions/:submissionId/records: { records }, the records made from it ({ recordId, madeAt }).",
  },
  "GET /api/sites/:id/theme": {
    about:
      'GET /api/sites/:id/theme: the site\'s settings ({ settings: null } before it has chosen a theme), with ETag: "v<version>".',
  },
  "GET /api/sites/:id/transcription-credits": {
    about:
      "GET /api/sites/:id/transcription-credits: { credits } (names and approved pages, no email addresses).",
  },
  "GET /api/sites/:id/transcriptions": {
    about:
      "GET /api/sites/:id/transcriptions?state=pending|approved|rejected&after=: { transcriptions, next }, newest first, 25 at a time.",
  },
  "GET /api/sites/:id/visitor-groups": {
    about: "GET /api/sites/:id/visitor-groups: { groups }.",
  },
  "GET /api/sites/:id/visitor-groups/:groupId/members": {
    about:
      "GET /api/sites/:id/visitor-groups/:groupId/members: { members }. POST there { email } adds one; PUT …/members/:visitorId { steward } makes them a steward of the group or ends it; DELETE that address takes them out. Each answers { members }.",
  },
  "GET /api/sites/:id/visitor-providers": {
    about:
      "GET /api/sites/:id/visitor-providers: { providers, canEdit }: Google and Microsoft, whether the organization's details for each are entered (ready), whether the site offers it (on), and the callback address to register with it. PUT …/:provider { on }: the same reply.",
  },
  "GET /api/sites/:id/visitor-sign-in": {
    about:
      "GET /api/sites/:id/visitor-sign-in: { on, email }: whether the public may sign in on the site, and whether this server can email the codes it takes. PUT there { on }: the same reply.",
  },
  "GET /api/sites/:siteId/broken-links": {},
  "GET /api/sites/:siteId/community-records/waiting": {
    about:
      "GET /api/sites/:siteId/community-records/waiting: { waiting }, those waiting for review on the site.",
  },
  "GET /api/sites/:siteId/handwriting": {
    about: "GET /api/sites/:siteId/handwriting?state=: the pages in one state.",
  },
  "GET /api/sites/:siteId/handwriting/:pageId": {},
  "GET /api/sites/:siteId/handwriting/:pageId/picture": {},
  "GET /api/sites/:siteId/handwriting/sets/:set": {},
  "GET /api/sites/:siteId/heatmaps": {},
  "GET /api/sites/:siteId/insight-settings": {},
  "GET /api/sites/:siteId/insights": {},
  "GET /api/sites/:siteId/item-message-access": {},
  "GET /api/sites/:siteId/item-message-alerts": {},
  "GET /api/sites/:siteId/item-message-readers": {},
  "GET /api/sites/:siteId/item-messages": {
    about:
      "Messages from the public about an item over HTTP, for a site's managers: GET /api/sites/:siteId/item-messages (?state=&kind=&record=&before=&limit=: { messages, next }, urgent first, then newest; before is the next given, as JSON), GET, PUT ({ state?, note?, junk? }) and DELETE /api/sites/:siteId/item-messages/:id, and GET /api/records/:id/item-messages/count ({ all, unread } over the sites the person manages or read",
  },
  "GET /api/sites/:siteId/item-messages/:id": {},
  "GET /api/sites/:siteId/item-messages/:id/file": {},
  "GET /api/sites/:siteId/logo": {},
  "GET /api/sites/:siteId/logo/content": {},
  "GET /api/sites/:siteId/logo/history": {},
  "GET /api/sites/:siteId/media": {},
  "GET /api/sites/:siteId/media/:mediaId/content": {},
  "GET /api/sites/:siteId/missed-addresses": {},
  "GET /api/sites/:siteId/ocr-languages": {},
  "GET /api/sites/:siteId/partners": {
    about: "GET /api/sites/:siteId/partners",
  },
  "GET /api/sites/:siteId/pictures": {},
  "GET /api/sites/:siteId/statistics": {},
  "GET /api/sites/public-paths": {},
  "GET /api/spreadsheet-imports/mappings": {
    about:
      "**Saved columns**: GET /api/spreadsheet-imports/mappings, PUT and DELETE …/mappings/:id ({ name, templateKey, mapping, expectedVersion }; ?version=N), the working site's.",
  },
  "GET /api/spreadsheet-imports/template": {
    about:
      "GET /api/spreadsheet-imports/template?template=<key>: the heading row of a template spreadsheet ({ heading }, CSV text), for staff to download and fill in.",
  },
  "GET /api/spreadsheet-imports/updates": {},
  "GET /api/staff-directory": {
    about:
      "GET /api/staff-directory: { people, sites, truncated }; GET /api/staff-directory/:userId: { person, sites }; GET /api/staff-directory/:userId/photo: the JPEG.",
  },
  "GET /api/staff-directory/:userId": {
    about:
      "GET /api/staff-directory: { people, sites, truncated }; GET /api/staff-directory/:userId: { person, sites }; GET /api/staff-directory/:userId/photo: the JPEG.",
  },
  "GET /api/staff-directory/:userId/photo": {
    about:
      "GET /api/staff-directory: { people, sites, truncated }; GET /api/staff-directory/:userId: { person, sites }; GET /api/staff-directory/:userId/photo: the JPEG.",
  },
  "GET /api/staff-directory/:userId/profile": {
    about:
      "GET /api/staff-directory/:userId/profile: to change it, whole; PUT …/profile (If-Match, or If-None-Match: * for a first one) { displayName, profile } or { later: true }; PUT …/photo { photo }: a JPEG as base64, or null to take it off.",
  },
  "GET /api/staff-files/:fileId": {
    about:
      "POST /api/staff-files (its name in X-Oculus-File-Name): a file's bytes, at most 5 MB: { id }; GET /api/staff-files/:fileId: always a download, never shown.",
  },
  "GET /api/staff-messages": {
    about:
      "GET /api/staff-messages?find=: { conversations, mail }; POST /api/staff-messages { to, name?, body, records?, files? }: { id }.",
  },
  "GET /api/staff-messages/:id": {
    about:
      "GET /api/staff-messages/:id?before=: { conversation, messages, more }; POST /api/staff-messages/:id { body, records?, files? }: { seq }; PUT /api/staff-messages/:id/read { through }.",
  },
  "GET /api/staff-tickets": {
    about:
      "GET /api/staff-tickets?view=everyone|mine|ideas: { tickets, manager }; POST /api/staff-tickets { kind, title, body, weight?, place?, technical?, records?, files? }: { number }.",
  },
  "GET /api/staff-tickets/:number": {
    about:
      "GET /api/staff-tickets/:number; PUT { state?, handler?, passed? }; POST /api/staff-tickets/:number/posts { body, records?, files?, note? }; PUT /api/staff-tickets/:number/joined { joined }: each the ticket, whole.",
  },
  "GET /api/stage-sets": {
    about:
      "Custom working stages over HTTP: GET /api/stage-sets ({ sets }, each with how many records of the reader's sites wait in each stage), PUT /api/stage-sets/:id { definition, expectedVersion } (201 when new; system managers only), DELETE /api/stage-sets/:id?version=N, GET /api/stage-sets/:id/queue?stages=a,b&mine=true&after=&limit= ({ records, next? }), GET /api/records/:id/stage ({ stage }: the record's stage, the set ",
  },
  "GET /api/stage-sets/:id/queue": {},
  "GET /api/storage": {
    about:
      "GET /api/storage: { levels, levelsVersion, locations, profiles }, each location and profile with its version.",
  },
  "GET /api/storage/barcodes/:barcode": {
    about:
      "GET /api/storage/barcodes/:barcode: the container with that barcode, { location, version, label }, compared ignoring case.",
  },
  "GET /api/storage/locations/:id/assessments": {
    about:
      "GET /api/records/:id/assessments and GET /api/storage/locations/:id/assessments: { assessments }, each { assessment, valuationHidden, recordedBy, recordedAt }, the current one first.",
  },
  "GET /api/storage/locations/:id/contents": {},
  "GET /api/storage/overdue": {
    about:
      "GET /api/storage/overdue: { records }, the whereabouts of what is past its expected return.",
  },
  "GET /api/system-settings": {},
  "GET /api/system/file-scans": {},
  "GET /api/system/file-scans/quarantined": {},
  "GET /api/system/health": {
    about:
      "GET /api/system/health — the host check's saved results: each feature's result (ok, fallback, warning, stop), the way in use, what was found and the fix, checkedAt, version, and previous (what it was and when it changed) for one that changed.",
  },
  "GET /api/system/page-text": {
    about:
      'GET /api/system/page-text?site= and POST /api/system/page-text/read { siteId?, stopped? }: how the text of every file stands (read, waiting, unread, stopped, notClean, stoppedFiles), with pace, how many files the background job reads and how often in minutes, and serverOff: true when OCULUS_OCR=off turned reading off on the server; and "Read the text of every file not read yet" (202, the same and queued).',
  },
  "GET /api/system/portal": {
    about: "GET /api/system/portal: { sites }, each { siteId, name, inPortal, joinedAt }.",
  },
  "GET /api/system/preservation/archivematica": {},
  "GET /api/system/preservation/bags": {},
  "GET /api/system/preservation/bags/:id/parts/:part": {},
  "GET /api/system/preservation/fixity": {},
  "GET /api/system/preservation/formats": {},
  "GET /api/system/preservation/formats/files": {},
  "GET /api/system/preservation/formats/registry": {},
  "GET /api/system/preservation/health": {},
  "GET /api/system/preservation/health/files": {},
  "GET /api/system/preservation/offsite": {},
  "GET /api/system/preservation/settings": {},
  "GET /api/system/printed-fonts": {},
  "GET /api/system/problems": {
    about:
      "GET /api/system/problems?state= — the list, most recently seen first (state: one of open, diagnosed, fixed, ignored, or all; default every state but ignored).",
  },
  "GET /api/system/problems/:id": {
    about:
      "GET /api/system/problems/:id — one, with report: the GitHub issue's title, text and prefilled link (bugReportLink) for the system manager to open, read and send themselves.",
  },
  "GET /api/system/saved-pages": {
    about:
      "GET /api/system/saved-pages — the public pages the front keeps for the next visitors: savedPages { on, serverOff, pages }, or null where no front keeps any; PUT { on } turns them on or off, and POST /api/system/saved-pages/clear takes every one away. Each answers as GET. System managers only.",
  },
  "GET /api/system/setup": {
    about:
      "GET /api/system/setup: what only the server knows, as yes or no: whether the secret key and an old one are set, whether the public reader and mail are set up; and the number of active system managers. Never a value of a setting: server settings stay in the server's environment, and the browser is never asked to type one.",
  },
  "GET /api/template-presets": {},
  "GET /api/templates": {},
  "GET /api/templates/:key": {},
  "GET /api/templates/:key/dublin-core": {},
  "GET /api/templates/:key/omeka-details": {},
  "GET /api/templates/:key/starter-links": {},
  "GET /api/term-suggestions": {},
  "GET /api/themes": {
    about: "GET /api/themes: the installed themes, each { theme, revision, installedAt }.",
  },
  "GET /api/themes/:key/preview.svg": {
    about:
      "An SVG, served as an image (GET /api/themes/:key/preview.svg): fonts named in it fall back to the reader's serif, sans or monospace when the picture can't load the theme's own (an image never loads other files), so the shapes and colours are exact and the type is close. Every value drawn comes from a checked theme (colours are #rrggbb, fonts from a fixed list); the theme's name is not drawn, and the page's words are ",
  },
  "GET /api/themes/starters": {
    about:
      "GET /api/themes/starters: the designed themes that come with Oculus not installed yet, for those who may list themes, each with its notes for the Themes tab. POST /api/themes/starters/:key {}: installs one, as POST /api/themes installs a file (system managers with a recent sign-in; the same checks).",
  },
  "GET /api/track-holds": {
    about:
      "On a public recording while the approval step is on, a change is held instead: 202 and { held }. GET /api/track-holds (?after=, ?file=) lists the waiting ones the person may see, GET /api/track-holds/:holdId/vtt gives one's proposed text, and POST /api/track-holds/:holdId/approve, /reject (the publish permission) and /withdraw (whoever asked) decide it.",
  },
  "GET /api/track-holds/:holdId/vtt": {
    about:
      "On a public recording while the approval step is on, a change is held instead: 202 and { held }. GET /api/track-holds (?after=, ?file=) lists the waiting ones the person may see, GET /api/track-holds/:holdId/vtt gives one's proposed text, and POST /api/track-holds/:holdId/approve, /reject (the publish permission) and /withdraw (whoever asked) decide it.",
  },
  "GET /api/treatments/:id": {
    about: "GET /api/treatments/:id: one, as it now stands.",
  },
  "GET /api/treatments/:id/history": {
    about: "GET /api/treatments/:id/history: { versions }, oldest first.",
  },
  "GET /api/value-at-risk": {
    about:
      "GET /api/value-at-risk?by=location|exhibition: the current valuations summed by storage place or by open exhibition, for the sites the person holds Finances for.",
  },
  "GET /api/volunteer-hours/by-year": {
    about: "GET /api/volunteer-hours/by-year: { years }.",
  },
  "GET /api/wizard-drafts": {
    about:
      "Unfinished wizards over HTTP: GET /api/wizard-drafts ({ drafts }: the person's own on the working site, without answers), GET /api/wizard-drafts/:id ({ draft }, with its answers), PUT /api/wizard-drafts/:id { wizard, label, contents, expectedVersion } (201 when new), DELETE /api/wizard-drafts/:id?version=N. A draft that isn't the person's own on the working site answers 404. Loaded on first use (staff-api.ts WIZARD_D",
  },
  "GET /api/wizard-drafts/:id": {
    about:
      "Unfinished wizards over HTTP: GET /api/wizard-drafts ({ drafts }: the person's own on the working site, without answers), GET /api/wizard-drafts/:id ({ draft }, with its answers), PUT /api/wizard-drafts/:id { wizard, label, contents, expectedVersion } (201 when new), DELETE /api/wizard-drafts/:id?version=N. A draft that isn't the person's own on the working site answers 404. Loaded on first use (staff-api.ts WIZARD_D",
  },
  "POST /api/accessions": {
    body: ["accession"],
  },
  "POST /api/accessions/:id/files": {},
  "POST /api/authorities/:id/merge": {
    about:
      "POST /api/authorities/:id/merge { mergedId, keptVersion, mergedVersion }: merges mergedId into the authority :id (the kept one).",
    body: ["mergedId", "keptVersion", "mergedVersion"],
  },
  "POST /api/authority-merges/:id/undo": {
    about:
      "POST /api/authority-merges/:id/undo: undoes a merge while nothing it changed has changed since.",
  },
  "POST /api/batch-upload/matches": {
    body: ["fileNames"],
  },
  "POST /api/book-imports": {
    about:
      "POST /api/book-imports?...[&skipRefused=1]: the same file checked again, then each record made as a draft through the service's createRecord: every check, and the permission to make records there, of a hand-made record. Never published, never over an existing record. A recent sign-in; a file with refused records answers 409 has_refused_records unless &skipRefused=1; at most MAX_BOOKS_SAVED at once (413 too_many_recor",
  },
  "POST /api/book-imports/plan": {
    about:
      "POST /api/book-imports/plan?template=<key>[&type=<record type>]: the file (an upload, at most MAX_MARC_FILE_BYTES) read and checked, nothing saved. The answer: how many would be made and refused, and for each record (at most MAX_BOOKS_LISTED) its title, whether it would be made, and why not or what was left out.",
  },
  "POST /api/care-reminders": {
    about:
      "POST /api/care-reminders { itemIds, note? }: emails who the due tasks (or records whose planned check is due) name, or everyone who may do them, one email a person, through the outbox's bulk lane: { sent, reminded, skipped }. Without mail set up, 409 mail_not_set_up.",
  },
  "POST /api/care-tasks": {
    about:
      "POST /api/care-tasks { task }: for a record (recordId), or for a storage place (locationId) looked after by a site (siteId). 201.",
    body: ["task"],
  },
  "POST /api/care-tasks/:id/done": {
    about:
      "POST /api/care-tasks/:id/done { done, expectedVersion }: done is { doneOn, note?, condition? | treatment? }; the next date is set.",
    body: ["done", "expectedVersion"],
  },
  "POST /api/checkouts/:id/cancel": {},
  "POST /api/checkouts/:id/in": {},
  "POST /api/checkouts/:id/out": {
    about:
      "POST /api/checkouts/:id/out, /in, /cancel: check it out, back in, or cancel a request that hasn't gone out.",
  },
  "POST /api/collection-audits": {},
  "POST /api/collection-audits/:id/finish": {},
  "POST /api/collection-audits/:id/records/:recordId/check": {},
  "POST /api/collection-audits/:id/records/:recordId/fix": {},
  "POST /api/collection-reviews": {},
  "POST /api/collection-reviews/:id/results": {},
  "POST /api/collection-uses": {
    about: "POST /api/collection-uses { use }: records one. 201.",
    body: ["use"],
  },
  "POST /api/collection-uses/from-request": {
    about:
      "POST /api/collection-uses/from-request { submissionId, date, personId, objectIds? }: a research request becomes a booked visit. 201; 409 already_booked for a request that already is one.",
    body: ["submissionId", "date", "personId", "objectIds"],
  },
  "POST /api/deaccessions": {
    about: 'POST /api/deaccessions { deaccession }: a new proposal. 201, ETag: "v1", Location.',
    body: ["deaccession"],
  },
  "POST /api/deed-form-links": {
    about:
      "POST /api/deed-form-links { siteId, templateId, note?, days?, accessionId? }: a new link (donors.edit); 201 with the link and, this once, its address on the site's host (path, /deed-of-gift/link?t=<secret>: in the query string, which the server never logs), which only the person who made it sees. With emailTo the link is also emailed to the donor, from the site's own address (409 mail_not_set_up without a mail sender",
  },
  "POST /api/deed-form-links/:id/revoke": {
    about:
      "POST /api/deed-form-links/:id/revoke: withdraws an open link (donors.edit); a used or withdrawn one is 409 link_closed.",
  },
  "POST /api/deed-submissions/:id/file": {
    about:
      "POST /api/deed-submissions/:id/file: files the PDF again after a failed filing (201 filed, 200 it was there already).",
  },
  "POST /api/deed-submissions/:id/review": {
    about:
      'POST /api/deed-submissions/:id/review { state: "reviewed", accessionId } or { state: "rejected" }: once (409 already_reviewed after). A reviewed form\'s PDF is filed on the accession, and the reply\'s filing says how that went (the review stands either way).',
    body: ["state", "accessionId"],
  },
  "POST /api/deed-templates": {
    about:
      "POST /api/deed-templates { template } or { copyOf: { starter } | { templateId } }: a new draft (201).",
  },
  "POST /api/deed-templates/:id/approve": {
    about:
      "POST /api/deed-templates/:id/approve and /retire with If-Match: system managers and Donor relations, signed in within the last 10 minutes (403 reauthentication_required otherwise; DEED_TEMPLATES.md §1). A template with problems answers 422 with them.",
  },
  "POST /api/deed-templates/:id/retire": {},
  "POST /api/deed-templates/:id/translations": {
    about:
      "POST /api/deed-templates/:id/translations { language }: a new draft in the template's family, in that language.",
    body: ["language"],
  },
  "POST /api/deleted-records/:id/restore": {
    body: ["reason", "check"],
  },
  "POST /api/directory/install": {
    about:
      "POST /api/directory/install { kind, key }: fetches the index again, then the entry's file, checks its size and SHA-256 against the signed index, and installs it through the service exactly as an uploaded file (core's full check again: parsePack, validateTheme), as a new one or as the next revision of the one installed. Recent sign-in. 201 with the service's answer; the service's refusals as for an upload.",
    body: ["kind", "key"],
  },
  "POST /api/documentation-plans": {},
  "POST /api/documentation-plans/:id/projects": {},
  "POST /api/eac-cpf": {
    about:
      "POST /api/eac-cpf?template=<key>: the same, then one new draft record on the working site through the service's createRecord, with every check a hand-made record gets (who may make agents there, the template, the field checks). It never changes an existing record; a likely duplicate is said, not refused.",
  },
  "POST /api/eac-cpf/plan": {
    about:
      "POST /api/eac-cpf/plan?template=<key>: the file read and mapped, nothing written: the draft's title, type and fields, what the file had that isn't imported, relationships to link by hand, and likely duplicates among the authorities the person sees on the working site.",
  },
  "POST /api/ead-imports": {
    about:
      "EAD import: POST /api/ead-imports/plan (the dry run) and POST /api/ead-imports (the import) take the file as a raw upload (at most MAX_EAD_IMPORT_BYTES, counted as it streams; its name in X-Oculus-File-Name) with ?template=, ?identifierType=, ?fillMissing=1 and ?asCopy=1, in their own rate bucket (import); ?from=marc takes one MARC 21 record (MARCXML or .mrc) instead, read into EAD 2002 first. The same file again is ",
  },
  "POST /api/ead-imports/jobs": {},
  "POST /api/ead-imports/jobs/:jobId/cancel": {},
  "POST /api/ead-imports/plan": {
    about:
      "EAD import: POST /api/ead-imports/plan (the dry run) and POST /api/ead-imports (the import) take the file as a raw upload (at most MAX_EAD_IMPORT_BYTES, counted as it streams; its name in X-Oculus-File-Name) with ?template=, ?identifierType=, ?fillMissing=1 and ?asCopy=1, in their own rate bucket (import); ?from=marc takes one MARC 21 record (MARCXML or .mrc) instead, read into EAD 2002 first. The same file again is ",
  },
  "POST /api/exhibitions": {
    about:
      'POST /api/exhibitions { exhibition }: a new one. 201, ETag: "v1", Location, and the exhibition as read.',
    body: ["exhibition"],
  },
  "POST /api/exhibitions/:id/close": {},
  "POST /api/exhibitions/:id/install": {
    about:
      "POST /api/exhibitions/:id/install and /close with If-Match: each object's move to the exhibition's place, or back to its normal location, and the new status: { view, moved, left }, the exhibition's new ETag.",
  },
  "POST /api/exits": {
    about: 'POST /api/exits { exit }: a new one. 201, ETag: "v1".',
    body: ["exit"],
  },
  "POST /api/exits/:id/moves": {
    about:
      "POST /api/exits/:id/moves { move: { recordId, locationId, movedOn?, note? } } with If-Match: one catalogued object's move out of a done exit, and the exit's link to it. 201 { move, exit }, the exit's new ETag.",
    body: ["move"],
  },
  "POST /api/exits/:id/signatures": {},
  "POST /api/file-holds/:holdId/approve": {},
  "POST /api/file-holds/:holdId/reject": {},
  "POST /api/file-holds/:holdId/withdraw": {},
  "POST /api/gift-campaigns": {},
  "POST /api/gift-funds": {
    about:
      "POST /api/gift-funds / /api/gift-campaigns { key, fund | campaign }; PUT /api/gift-funds/:key / /api/gift-campaigns/:key with If-Match.",
  },
  "POST /api/gifts": {
    about: "POST /api/gifts { gift }; PUT /api/gifts/:id { gift } with If-Match.",
    body: ["gift"],
  },
  "POST /api/incidents": {
    about: "POST /api/incidents { siteId, incident }: records one. 201.",
    body: ["siteId", "incident"],
  },
  "POST /api/incidents/:id/objects/:recordId/description.pdf": {
    body: ["fields", "photos"],
  },
  "POST /api/incidents/:id/reports": {
    about:
      "POST /api/incidents/:id/reports { report }: a condition report of one of its objects, with pictures (digital asset records). 201.",
    body: ["report"],
  },
  "POST /api/insurance-policies": {
    about:
      "POST /api/insurance-policies { policy }; PUT /api/insurance-policies/:id { policy, expectedVersion }. A policy may name loanIds; ?loanId= lists those naming one.",
    body: ["policy"],
  },
  "POST /api/intakes": {
    about: 'POST /api/intakes { intake }: a new one. 201, ETag: "v1".',
    body: ["intake"],
  },
  "POST /api/intakes/:id/accession": {
    about:
      'POST /api/intakes/:id/accession { accession, intakeVersion }: "Accession this": a new accession from an open intake, and the intake marked accessioned, in one step. 201, the accession.',
    body: ["accession", "intakeVersion"],
  },
  "POST /api/intakes/:id/signatures": {},
  "POST /api/inventories": {
    about:
      'Inventory checks over HTTP: GET /api/inventories ({ inventories }: those of the sites the person sees whole), POST /api/inventories { siteId, name, scope } (201, { inventory } with its entries), GET /api/inventories/:id, POST /api/inventories/:id/marks { recordId, action: "found" | "missing" | "undo", locationId?, note? }, POST /api/inventories/:id/finish { expectedVersion, confirm: true, applyMoves? }, and GET /api/',
    body: ["siteId", "name", "scope"],
  },
  "POST /api/inventories/:id/finish": {
    body: ["expectedVersion", "confirm", "applyMoves"],
  },
  "POST /api/inventories/:id/marks": {
    body: ["recordId", "action", "locationId", "note"],
  },
  "POST /api/loan-reminders": {
    about:
      "POST /api/loan-reminders { loanIds, note? }: one email to each member of staff who may change the loans, { sent, reminded, skipped }; without mail, 409 mail_not_set_up.",
    body: ["loanIds", "note"],
  },
  "POST /api/loans": {
    about: 'POST /api/loans { loan }: a new loan. 201, ETag: "v1", Location, and the loan as read.',
    body: ["loan"],
  },
  "POST /api/loans/:id/extensions": {
    about:
      "POST /api/loans/:id/extensions { extension } with If-Match: a loan out's later end date, with another loan_out move for each item away. 201, { loan, moves } and the loan's new ETag.",
    body: ["extension"],
  },
  "POST /api/loans/:id/moves": {
    about:
      "POST /api/loans/:id/moves { move } with If-Match: the next move of one item and the loan's link to it, in one save. 201, the loan's new ETag, and { move, loan, fitWarning } (the warning never stops the move).",
    body: ["move"],
  },
  "POST /api/loans/:id/renewals": {
    about:
      "POST /api/loans/:id/renewals { renewal } with If-Match: renews it as a new loan that continues it. 201, the new loan as read, its ETag and Location. The loan in the address isn't edited.",
    body: ["renewal"],
  },
  "POST /api/managed-sites/:id/deletion": {
    about:
      "POST /api/managed-sites/:id/deletion { name, reason }: asks; a system manager's goes to the trash. PUT { approve }: a system manager's answer. DELETE: takes the request back.",
    body: ["name", "reason"],
  },
  "POST /api/managed-sites/:id/restore": {
    about: "POST /api/managed-sites/:id/restore: out of the trash.",
  },
  "POST /api/membership-levels": {
    about: 'POST /api/membership-levels { key, level }: a new level. 201, ETag: "v1".',
    body: ["key", "level"],
  },
  "POST /api/membership-reminders": {
    body: ["membershipIds", "note"],
  },
  "POST /api/memberships": {
    about: 'POST /api/memberships { membership }: a new one. 201, ETag: "v1", Location.',
    body: ["membership"],
  },
  "POST /api/missing-records": {
    body: ["recordId", "missing", "note"],
  },
  "POST /api/mods": {
    about:
      "POST /api/mods?template=<key>[&kind=<kind>]: the same, then one new draft record on the working site through the service's createRecord, with every check a hand-made record gets. It never changes an existing record. Agents are imported as EAC-CPF, not here.",
  },
  "POST /api/mods/plan": {
    about:
      "POST /api/mods/plan?template=<key>[&kind=<kind>]: a MODS file read and mapped by the template's fields' MODS citations, nothing written: the draft's title and fields and what wasn't imported.",
  },
  "POST /api/nagpra/documents": {
    body: ["siteId", "kind", "document", "dueOn"],
  },
  "POST /api/nagpra/documents/:id/consultations": {
    body: ["consultation"],
  },
  "POST /api/nagpra/documents/:id/consultations/:consultationId/files": {},
  "POST /api/nagpra/documents/:id/extensions": {
    body: ["extension"],
  },
  "POST /api/nagpra/documents/:id/extensions/:extensionId/decide": {},
  "POST /api/nagpra/documents/:id/requests": {},
  "POST /api/nagpra/documents/:id/requests/:requestId/steps": {},
  "POST /api/nagpra/documents/:id/requests/:requestId/steps/:stepId/take-back": {},
  "POST /api/nagpra/documents/:id/requests/:requestId/transfer": {},
  "POST /api/newspaper-import/run": {
    about:
      "POST /api/newspaper-import/run: { batch, languages? } starts importing a batch into the working site (needs a recent sign-in), and answers the status (202); the import runs after the answer;",
    body: ["batch", "languages"],
  },
  "POST /api/newspaper-import/stop": {
    about: "POST /api/newspaper-import/stop: asks the running import to stop;",
  },
  "POST /api/nomenclature/match": {
    body: ["names", "limit"],
  },
  "POST /api/notifications/changes": {
    about:
      'POST /api/notifications/changes { action, items: [{ key, level }], until?, timeZone? }: read, unread, clear, restore or snooze (until: later_today, tomorrow, next_week or a day); answers { undo }, which { action: "undo", undo } puts back.',
    body: ["action", "items", "until", "timeZone", "undo"],
  },
  "POST /api/omeka-files/copy": {
    about:
      "POST /api/omeka-files/copy { …, itemId, mediaIds, recordId, templateKey, rights? }: copies up to MAX_OMEKA_FILES_A_COPY of that item's media onto recordId, one after another with a pause between downloads; answers each one's new record or why not.",
  },
  "POST /api/omeka-files/items": {
    about:
      "POST /api/omeka-files/items { address, keyIdentity?, keyCredential?, allowPrivate?, search?, page? }: a page of the site's items (ID, title, media count);",
  },
  "POST /api/omeka-files/media": {
    about:
      "POST /api/omeka-files/media { …, itemId }: one item's media (ID, title, type, whether it has an original to copy, its rights words);",
  },
  "POST /api/omeka-import/dry-run": {
    about:
      "POST /api/omeka-import/dry-run: the plan's report, nothing written, with the records that may be the same items copied by hand;",
  },
  "POST /api/omeka-import/read": {
    about:
      "POST /api/omeka-import/read: starts (or resumes) reading the Omeka S site into the snapshot: { address, keyIdentity?, keyCredential?, allowPrivate?, pauseMs?, perPage?, downloadFiles?, fresh? } (fresh: from the start, in place of the snapshot there is). The key is taken from the body only (never a query, which servers log), handed to the read and nothing else, and never answered back;",
  },
  "POST /api/omeka-import/run": {
    about: "POST /api/omeka-import/run: starts the import into the working site;",
  },
  "POST /api/omeka-import/stop": {
    about: "POST /api/omeka-import/stop: asks the running read or import to stop;",
  },
  "POST /api/omeka-import/upload": {
    about:
      "POST /api/omeka-import/upload: an offline export instead of a read: the snapshot folder's ZIP as the body, at most MAX_SNAPSHOT_ZIP_BYTES, ?replace=1 to take the place of the snapshot there is (409 snapshot_exists without it). Answered once it has arrived; checked and unpacked after that, as a job;",
  },
  "POST /api/packs": {
    about:
      'POST /api/packs { file } (the pack file\'s text): installs a new pack, checked whole by core first. 201, ETag: "v<revision>", { pack, sha256, revision, warnings }. System managers with a recent sign-in.',
    body: ["file"],
  },
  "POST /api/pastperfect-imports/:id/run": {
    about:
      "POST /api/pastperfect-imports/:id/run?head=N&stage=records|registers&after=N: does some of the stage and answers where to go on (next), and what was refused. The same body again on every call: no file is kept here.",
  },
  "POST /api/pastperfect-imports/:id/undo": {
    about:
      "POST /api/pastperfect-imports/:id/undo: takes back some, the newest first; remaining says how much is left to do.",
  },
  "POST /api/pastperfect-imports/plan": {
    about:
      "POST /api/pastperfect-imports/plan?head=N: the files checked, nothing saved: what would be made, what is here already, what can't be made and why, and where every column goes. The body is the choices (JSON, N bytes) and the files after them (pastperfect-files.ts). importId is the import to run: the one these files were started with before, or new.",
  },
  "POST /api/picked-records": {
    about:
      "Records ticked in the Items list, with no set: POST /api/picked-records { action, recordIds, check?, confirm?, … } and POST /api/picked-records/undo { steps }.",
  },
  "POST /api/picked-records/undo": {
    about:
      "Records ticked in the Items list, with no set: POST /api/picked-records { action, recordIds, check?, confirm?, … } and POST /api/picked-records/undo { steps }.",
  },
  "POST /api/pledges": {
    about:
      "Pledges: GET /api/records/:id/pledges ({ pledges }, each with its standing where amounts may be seen), POST /api/pledges { pledge }, PUT /api/pledges/:id with If-Match, GET /api/pledges/:id/history.",
    body: ["pledge"],
  },
  "POST /api/policy-reminders": {
    about:
      "POST /api/policy-reminders { policyIds, note? }: renewal reminders to the staff who may read each policy, one email per person listing their policies (insurer, number, end day), through the outbox's bulk lane; { sent, reminded, skipped }. Without mail set up, 409 mail_not_set_up. GET /api/policy-reminders: { batches }.",
    body: ["policyIds", "note"],
  },
  "POST /api/profiles": {
    about:
      'POST /api/profiles { profiles: ["fine-art", ...] }: adds what the named profiles hold that the organization lacks, for those who may change definitions, with a recent sign-in as any template save needs. It only adds: an existing template or record type under the same key is kept as it is and listed, so choosing again is safe and nothing is lost.',
    body: ["profiles"],
  },
  "POST /api/proposals/:changeId/approve": {},
  "POST /api/proposals/:changeId/reject": {},
  "POST /api/proposals/:changeId/withdraw": {},
  "POST /api/record-sheets": {
    about:
      "POST /api/record-sheets { layout, recordIds | setId, staffDetails? }: a PDF. A POST because the list can be long; it changes nothing, and takes the export bucket's rate.",
  },
  "POST /api/records": {
    body: ["record", "identifiers", "reason"],
  },
  "POST /api/records/:id/assessments": {},
  "POST /api/records/:id/community-invitations": {
    about:
      "POST /api/records/:id/community-invitations { voice, invited, message?, days?, emailTo? }: a one-time link (201): the invitation and, this once, its address on the site's host (path, and the whole url when the site's public address is known). The secret is in the query string, which the server never logs. With emailTo it is emailed too (409 mail_not_set_up without a mail sender, 409 site_not_public when the site has ",
  },
  "POST /api/records/:id/community-records": {},
  "POST /api/records/:id/community-records/:communityId/move": {},
  "POST /api/records/:id/condition-checks": {
    about:
      "POST /api/records/:id/condition-checks { check }: a check of that record (the record comes from the address; a recordId in the body is refused). 201 and the check as stored. Checks are never changed.",
    body: ["check"],
  },
  "POST /api/records/:id/duplicate": {},
  "POST /api/records/:id/events": {
    about:
      "POST /api/records/:id/events { event }: adds one (the record comes from the address; a recordId in the body is refused). 201 and the event as stored. Events are never changed.",
    body: ["event"],
  },
  "POST /api/records/:id/files": {
    about:
      "Files: POST /api/records/:id/files streams one file's bytes to the file store (an upload route: its own type list, the cap counted as it streams), after the session, CSRF, If-Match and the asset's edit permission are checked and before a byte is read; GET /api/records/:id/files lists an asset's files. Reading files, for anyone who may view the asset, only through fileReply: GET /api/records/:id/files/:fileId/content ",
  },
  "POST /api/records/:id/files/:fileId/text/read": {},
  "POST /api/records/:id/files/:fileId/tracks": {
    about:
      "POST /api/records/:id/files/:fileId/tracks { track: { kind, language, label, vtt } }: a new track (vtt is WebVTT or SubRip, checked and written out again). 201 and the track.",
  },
  "POST /api/records/:id/nagpra/consents": {
    body: ["consent"],
  },
  "POST /api/records/:id/nagpra/consents/:consentId/withdraw": {
    about: "POST /api/records/:id/nagpra/consents/:consentId/withdraw { reason }.",
    body: ["reason"],
  },
  "POST /api/records/:id/proposals": {
    body: ["record", "identifiers", "confirmDropped", "confirmTemplateMove", "reason"],
  },
  "POST /api/records/:id/publish": {},
  "POST /api/records/:id/return-to-draft": {},
  "POST /api/records/:id/returnable-files": {
    body: ["fileIds"],
  },
  "POST /api/records/:id/shares": {
    body: ["targetOrganizationId", "targetSiteId", "shownWhileLocked"],
  },
  "POST /api/records/:id/sites": {
    body: ["siteId"],
  },
  "POST /api/records/:id/stage": {
    body: ["from", "to", "note"],
  },
  "POST /api/records/:id/submit-for-review": {},
  "POST /api/records/:id/text/read": {
    about:
      'POST /api/records/:id/text/read {}: "Read the text of every file here": the unread files, at most 50 a press, noted for the background job.',
  },
  "POST /api/records/:id/treatments": {
    about:
      "POST /api/records/:id/treatments { treatment }: proposes one (the record comes from the address; a recordId in the body is refused). 201.",
    body: ["treatment"],
  },
  "POST /api/records/:id/valuations": {
    about: "POST /api/records/:id/valuations { valuation }: adds one. 201.",
    body: ["valuation"],
  },
  "POST /api/records/:id/versions/:version/restore": {},
  "POST /api/records/:id/versions/:version/restore-proposals": {},
  "POST /api/records/:id/withdraw": {},
  "POST /api/records/check": {
    body: ["record", "recordId"],
  },
  "POST /api/report-replies/:id/accept": {},
  "POST /api/report-replies/:id/dismiss": {},
  "POST /api/report-shares": {
    about:
      "POST /api/report-shares { kind, reportId, lifetimeDays?, note? }: 201 { share, path }; the path holds the secret and is told this once.",
  },
  "POST /api/report-shares/:id/revoke": {
    about: "POST /api/report-shares/:id/revoke: the link, revoked.",
  },
  "POST /api/reports/run": {
    about:
      "GET /api/reports/saved/:id: one, with its definition, to run with POST /api/reports/run.",
    body: ["definition", "title"],
  },
  "POST /api/reproduction-requests": {
    about: "POST /api/reproduction-requests { siteId, request }: records one. 201.",
    body: ["siteId", "request"],
  },
  "POST /api/researchers": {
    about: "POST /api/researchers { researcher }: register one (201, ETag).",
    body: ["researcher"],
  },
  "POST /api/researchers/:id/copies": {
    about:
      "POST /api/researchers/:id/copies { copy: { recordId, method, madeBy, count, madeOn?, use?, feeAmount?, feeCurrency?, note? } } (201). How long names stay, and statistics without names:",
    body: ["copy"],
  },
  "POST /api/researchers/:id/requests": {
    about:
      "POST /api/researchers/:id/requests { request: { recordId, note? } }: a researcher asks for a box, folder or item (201).",
    body: ["request"],
  },
  "POST /api/researchers/:id/visits": {
    about: "POST /api/researchers/:id/visits { visit }: record a visit (201).",
    body: ["visit"],
  },
  "POST /api/return-reminders": {
    about:
      "POST /api/return-reminders { itemIds, note? }: emails everyone who may change them (send-reminders.ts).",
  },
  "POST /api/rights-records": {
    about: "POST /api/rights-records { siteId, rights }: records one. 201.",
    body: ["siteId", "rights"],
  },
  "POST /api/rights-reminders": {
    about:
      "POST /api/rights-reminders { itemIds, note? }: emails everyone who may edit the site each belongs to (send-reminders.ts).",
  },
  "POST /api/sets/:id/batch-box/apply": {},
  "POST /api/sets/:id/batch-box/preview": {},
  "POST /api/sets/:id/batch-edit/apply": {
    about:
      "Batch editing a set: POST /api/sets/:id/batch-edit/preview { edits, after? } (a page of the set's records with what would change), POST /api/sets/:id/batch-edit/apply { edits, records: [{ id, version }], reason? } (each saved through the ordinary save, or proposed where review holds it), POST /api/sets/:id/batch-edit/undo { steps, reason?, confirmMadePublic? }. Batch publish or withdraw: POST /api/sets/:id/batch-stat",
  },
  "POST /api/sets/:id/batch-edit/preview": {
    about:
      "Batch editing a set: POST /api/sets/:id/batch-edit/preview { edits, after? } (a page of the set's records with what would change), POST /api/sets/:id/batch-edit/apply { edits, records: [{ id, version }], reason? } (each saved through the ordinary save, or proposed where review holds it), POST /api/sets/:id/batch-edit/undo { steps, reason?, confirmMadePublic? }. Batch publish or withdraw: POST /api/sets/:id/batch-stat",
  },
  "POST /api/sets/:id/batch-edit/undo": {},
  "POST /api/sets/:id/batch-exhibition/apply": {},
  "POST /api/sets/:id/batch-exhibition/preview": {},
  "POST /api/sets/:id/batch-file/apply": {},
  "POST /api/sets/:id/batch-file/preview": {},
  "POST /api/sets/:id/batch-stage": {
    body: ["to", "note", "after"],
  },
  "POST /api/sets/:id/batch-state/apply": {},
  "POST /api/sets/:id/batch-state/preview": {},
  "POST /api/shares/:id/accept": {},
  "POST /api/shares/:id/decline": {},
  "POST /api/shares/:id/remove": {},
  "POST /api/shares/:id/withdraw": {},
  "POST /api/sites": {
    body: ["organizationId", "name", "publicPath"],
  },
  "POST /api/sites/:id/builder-preview": {
    body: ["part", "elements", "globals", "exhibit", "page", "inExhibit", "around"],
  },
  "POST /api/sites/:id/builder-templates": {},
  "POST /api/sites/:id/cultural-protocols": {},
  "POST /api/sites/:id/design/publish": {
    about:
      "POST /api/sites/:id/design/publish {} or { confirm }: publishes every draft (or with only: [\"theme\"] just those parts', as the Themes tab's Apply button does) (409-style refusals: published_changed when the live settings changed since the draft started, nothing_to_publish). The accessibility check runs first on the whole design as it would be live: serious findings are 422 invalid with their own codes; warnings are 4",
    body: ["confirm", "only"],
  },
  "POST /api/sites/:id/design/to-blueprint": {},
  "POST /api/sites/:id/events": {},
  "POST /api/sites/:id/events/import": {
    about:
      "POST /api/sites/:id/events/import { sourceSiteId, eventId }: copies one as a new draft event of this site (201, { event } with importedFrom: { site, organization }); one not offered is 404.",
    body: ["sourceSiteId", "eventId"],
  },
  "POST /api/sites/:id/exhibit-trash/erase": {
    about:
      "POST /api/sites/:id/exhibit-trash/erase { exhibitIds }: erases those in the Trash for good, at most 100: { erased, kept }, kept those something still leads to, each with its issues.",
    body: ["exhibitIds"],
  },
  "POST /api/sites/:id/exhibits/:exhibitId/copy": {
    body: ["title"],
  },
  "POST /api/sites/:id/exhibits/:exhibitId/editors": {
    body: ["userId"],
  },
  "POST /api/sites/:id/exhibits/:exhibitId/past": {
    about:
      "POST /api/sites/:id/exhibits/:exhibitId/past, …/trash and …/put-back { confirm? }, and DELETE /api/sites/:id/exhibits/:exhibitId: moved off the site to Past exhibits or the Trash, put back (a past one is published), or erased from the Trash for good; each with If-Match, the exhibit's tag.",
  },
  "POST /api/sites/:id/exhibits/:exhibitId/preview": {
    body: ["days"],
  },
  "POST /api/sites/:id/exhibits/:exhibitId/publish": {
    body: ["confirm"],
  },
  "POST /api/sites/:id/exhibits/:exhibitId/put-back": {
    body: ["confirm"],
  },
  "POST /api/sites/:id/exhibits/:exhibitId/return": {},
  "POST /api/sites/:id/exhibits/:exhibitId/review": {},
  "POST /api/sites/:id/exhibits/:exhibitId/trash": {},
  "POST /api/sites/:id/exhibits/:exhibitId/unpublish": {},
  "POST /api/sites/:id/header-versions/:version/restore": {
    body: ["exhibitId"],
  },
  "POST /api/sites/:id/news": {
    about:
      "POST /api/sites/:id/news { title, slug, date, paragraphs, mediaId?, state }: a new post (201), checked whole by core; mediaId is one of the site's own pictures; state is draft or published, and one dated ahead is public from that day on; an address another post of the site has is slug_taken.",
  },
  "POST /api/sites/:id/pages/:pageId/copy": {
    body: ["title"],
  },
  "POST /api/sites/:id/pages/:pageId/revisions/:revision/restore": {},
  "POST /api/sites/:id/personnel": {
    about:
      "POST /api/sites/:id/personnel { type, userId?, listed?, profile } (201) marks someone; PUT …/personnel/:profileId (If-Match) changes them; DELETE …/personnel/:profileId (If-Match) unmarks them.",
  },
  "POST /api/sites/:id/redirects": {
    about:
      "POST /api/sites/:id/redirects { from, to }: adds one (201); redirect_exists when the old path already has one.",
    body: ["from", "to"],
  },
  "POST /api/sites/:id/submissions/:submissionId/draft-record": {
    about:
      "POST /api/sites/:id/submissions/:submissionId/draft-record { kind, level?, templateKey, title?, fields }: makes a draft record from it, fields mapping a template field to one of its answers; 201 { recordId, version }. Only a site manager working in that site who may also make records there.",
    body: ["kind", "level", "templateKey", "title", "fields"],
  },
  "POST /api/sites/:id/transcriptions/erase-email": {
    about:
      "POST /api/sites/:id/transcriptions/erase-email { email }: erases a volunteer's email address from every page they sent on the site, at their request: { erased }, how many.",
    body: ["email"],
  },
  "POST /api/sites/:id/visitor-groups": {},
  "POST /api/sites/:id/visitor-groups/:groupId/members": {
    body: ["email"],
  },
  "POST /api/sites/:siteId/broken-links/check": {},
  "POST /api/sites/:siteId/broken-links/fix": {
    body: ["place", "kind", "target", "to"],
  },
  "POST /api/sites/:siteId/handwriting": {},
  "POST /api/sites/:siteId/handwriting/:pageId/approve": {},
  "POST /api/sites/:siteId/handwriting/:pageId/reject": {},
  "POST /api/sites/:siteId/item-messages/:id/replies": {
    body: ["body"],
  },
  "POST /api/sites/:siteId/logo": {},
  "POST /api/sites/:siteId/media": {},
  "POST /api/sites/:siteId/media/:mediaId/replace": {},
  "POST /api/sites/:siteId/media/from-address": {
    body: ["address"],
  },
  "POST /api/sites/:siteId/missed-addresses/ignore": {
    body: ["address", "ignore"],
  },
  "POST /api/sites/:siteId/partners": {
    about: "POST /api/sites/:siteId/partners { partner }: adds one, off.",
  },
  "POST /api/sites/:siteId/partners/:partnerId/collect": {},
  "POST /api/sites/:siteId/partners/:partnerId/turn": {},
  "POST /api/sites/:siteId/picture-folders": {},
  "POST /api/spreadsheet-imports": {
    about:
      "POST /api/spreadsheet-imports?...: the same file checked again, then each row made as a draft through the service's createRecord: every check, and the permission to make records there, of a hand-made record. Never published, never over an existing record. It needs a recent sign-in, refuses a file with refused rows (409 has_refused_rows) unless &skipRefused=1, and at most MAX_ROWS_SAVED rows at once (413 too_many_rows",
  },
  "POST /api/spreadsheet-imports/columns": {},
  "POST /api/spreadsheet-imports/names": {},
  "POST /api/spreadsheet-imports/plan": {
    about:
      "POST /api/spreadsheet-imports/plan?template=<key>&kind=<kind>: the file (an upload, at most MAX_SHEET_BYTES) read and checked, nothing saved. kind is object, event or archival_unit (then &level=), &type= is an optional record type key, and &mapping= (JSON, column heading to title or a field key) the staff's mapping; left out, the headings that match a field are mapped (suggested: true). The answer: the header, the ma",
  },
  "POST /api/spreadsheet-imports/updates": {},
  "POST /api/spreadsheet-imports/updates/:id/undo": {
    body: ["movedOn", "after", "confirmPublic"],
  },
  "POST /api/spreadsheet-imports/updates/plan": {},
  "POST /api/staff-files": {
    about:
      "POST /api/staff-files (its name in X-Oculus-File-Name): a file's bytes, at most 5 MB: { id }; GET /api/staff-files/:fileId: always a download, never shown.",
  },
  "POST /api/staff-messages": {
    about:
      "GET /api/staff-messages?find=: { conversations, mail }; POST /api/staff-messages { to, name?, body, records?, files? }: { id }.",
  },
  "POST /api/staff-messages/:id": {
    about:
      "GET /api/staff-messages/:id?before=: { conversation, messages, more }; POST /api/staff-messages/:id { body, records?, files? }: { seq }; PUT /api/staff-messages/:id/read { through }.",
  },
  "POST /api/staff-tickets": {
    about:
      "GET /api/staff-tickets?view=everyone|mine|ideas: { tickets, manager }; POST /api/staff-tickets { kind, title, body, weight?, place?, technical?, records?, files? }: { number }.",
  },
  "POST /api/staff-tickets/:number/posts": {
    about:
      "GET /api/staff-tickets/:number; PUT { state?, handler?, passed? }; POST /api/staff-tickets/:number/posts { body, records?, files?, note? }; PUT /api/staff-tickets/:number/joined { joined }: each the ticket, whole.",
  },
  "POST /api/storage/labels": {
    body: ["labels"],
  },
  "POST /api/storage/location-changes": {
    about:
      "POST /api/storage/location-changes { changes }: many locations changed in one save, each { locationId, expectedVersion, location }, all or none: { locations } with their new versions.",
    body: ["changes"],
  },
  "POST /api/storage/locations": {
    about:
      "POST /api/storage/locations { location }: a new location or container. 201 and ETag. A container's type, indicator, barcode and profile are fields of the location.",
    body: ["location"],
  },
  "POST /api/storage/locations/:id/assessments": {},
  "POST /api/storage/merges": {
    about:
      "POST /api/storage/merges { merge: { from, into, movedOn, note? } }: empty one container into another: { moved, rehoused }.",
    body: ["merge"],
  },
  "POST /api/storage/moves": {
    about:
      "POST /api/storage/moves { move }: one record to one location, with an optional position in it. 201 and the move as written down.",
    body: ["move"],
  },
  "POST /api/storage/profiles": {
    about:
      "POST /api/storage/profiles { profile }, PUT /api/storage/profiles/:id { profile } with If-Match: container profiles.",
    body: ["profile"],
  },
  "POST /api/storage/text-links": {
    about:
      "POST /api/storage/text-links { link: { placeId, recordId, movedOn, apply } }: box and folder text into containers: { applied, made, placed, unplaced }; apply: false only says what it would do.",
    body: ["link"],
  },
  "POST /api/system/file-scans/release": {
    body: ["sha256", "signature", "reason"],
  },
  "POST /api/system/file-scans/rescan": {},
  "POST /api/system/health": {
    about:
      "POST /api/system/health — the host check now, saved; answers as GET. System managers only, both; warnings and stops go to the Problems list.",
  },
  "POST /api/system/page-text/read": {
    about:
      'GET /api/system/page-text?site= and POST /api/system/page-text/read { siteId?, stopped? }: how the text of every file stands (read, waiting, unread, stopped, notClean, stoppedFiles), with pace, how many files the background job reads and how often in minutes, and serverOff: true when OCULUS_OCR=off turned reading off on the server; and "Read the text of every file not read yet" (202, the same and queued).',
  },
  "POST /api/system/portal/sites/:id": {
    about:
      "POST /api/system/portal/sites/:id { inPortal, confirm }: { sites }. Putting a site in takes confirm: true; another organization's or a missing site: 404.",
    body: ["inPortal", "confirm"],
  },
  "POST /api/system/preservation/archivematica/transfers": {
    body: ["bagId", "again"],
  },
  "POST /api/system/preservation/bags": {
    body: ["scope", "recordId", "siteId", "contents"],
  },
  "POST /api/system/preservation/bags/:id/check": {},
  "POST /api/system/preservation/fixity/repair": {
    body: ["sha256", "damaged"],
  },
  "POST /api/system/preservation/fixity/seen": {
    body: ["until"],
  },
  "POST /api/system/preservation/formats/identify-again": {},
  "POST /api/system/preservation/formats/registry": {
    body: ["key", "risk", "reason"],
  },
  "POST /api/system/preservation/formats/rules": {
    body: ["key", "master", "access"],
  },
  "POST /api/system/preservation/offsite/check": {},
  "POST /api/system/preservation/offsite/removals": {
    body: ["copies"],
  },
  "POST /api/system/printed-fonts/:id/download": {
    body: ["weight"],
  },
  "POST /api/system/problems/:id/diagnose": {
    about:
      "POST /api/system/problems/:id/diagnose — starts a conversation with Claude about the problem (409 when the person has no Claude); answers as a conversation turn.",
  },
  "POST /api/system/problems/checks": {
    about:
      "POST /api/system/problems/checks — runs Oculus's checks on itself now (the database role, the files folder, virus scanning, the Claude key), records what fails, and answers every check's result.",
  },
  "POST /api/system/saved-pages/clear": {
    about:
      "GET /api/system/saved-pages — the public pages the front keeps for the next visitors: savedPages { on, serverOff, pages }, or null where no front keeps any; PUT { on } turns them on or off, and POST /api/system/saved-pages/clear takes every one away. Each answers as GET. System managers only.",
  },
  "POST /api/system/setup/finish": {
    about:
      "POST /api/system/setup/finish: marks the setup finished, so the admin stops offering it; finishing again keeps the first time.",
  },
  "POST /api/system/setup/test-email": {
    about:
      "POST /api/system/setup/test-email: a test message to the asking system manager's own address (fixed words), at most SETUP_TESTS_PER_HOUR an hour per person counted in the database, in the mail's bulk lane so it never takes a security notice's room; each one queued is in the change log, who asked and when, never the address. 202 when it is queued; 409 mail_not_set_up without a real sender; 429 past the limit.",
  },
  "POST /api/template-presets/:preset": {
    body: ["key", "label"],
  },
  "POST /api/templates/:key/omeka-details": {
    body: ["expectedTemplateVersion", "records"],
  },
  "POST /api/templates/:key/starter-links": {
    body: ["expectedTemplateVersion"],
  },
  "POST /api/themes": {
    about:
      'POST /api/themes { theme }: installs a new theme (the parsed JSON of its file). 201, ETag: "v<revision>", and { theme, revision, warnings }. Needs a recent sign-in.',
    body: ["theme"],
  },
  "POST /api/themes/starters": {
    about:
      "POST /api/themes/starters {}: installs every one not installed yet, each through installTheme as above, after the same recent sign-in and system-manager checks, made before anything is installed. { installed: [keys] }; a theme installed meanwhile by someone else is skipped, not an error.",
  },
  "POST /api/themes/starters/:key": {},
  "POST /api/track-holds/:holdId/approve": {},
  "POST /api/track-holds/:holdId/reject": {},
  "POST /api/track-holds/:holdId/withdraw": {},
  "POST /api/transcriptions/:id/approve": {
    about:
      "POST /api/transcriptions/:id/approve { public, note? }: its text becomes the page's text; POST /api/transcriptions/:id/reject { note? }. Both answer { transcription }.",
    body: ["public", "note"],
  },
  "POST /api/transcriptions/:id/reject": {
    about:
      "POST /api/transcriptions/:id/approve { public, note? }: its text becomes the page's text; POST /api/transcriptions/:id/reject { note? }. Both answer { transcription }.",
    body: ["note"],
  },
  "POST /api/volunteer-hours": {
    about: "POST /api/volunteer-hours { entry }; PUT /api/volunteer-hours/:id with If-Match.",
    body: ["entry"],
  },
  "PUT /api/accessions/:id": {
    body: ["accession"],
  },
  "PUT /api/authorities/:id/main-picture": {
    about:
      "The pictures on an authority's card over HTTP, for staff: GET /api/authorities/:id/photos ({ photos, more, main?, canChange }) and PUT /api/authorities/:id/main-picture { fileId, part } (part a box in fractions of the picture as shown, or null for its middle), which answers the same list. A record the person may not see, or that isn't a person, family, organization, place or event, answers 404. Loaded on first use (s",
    body: ["fileId", "part"],
  },
  "PUT /api/care-tasks/:id": {
    about: "PUT /api/care-tasks/:id { task, expectedVersion }.",
    body: ["task", "expectedVersion"],
  },
  "PUT /api/collection-reviews/:id": {},
  "PUT /api/collection-uses/:id": {
    about:
      "PUT /api/collection-uses/:id { use, expectedVersion }: changes one; 412 version_conflict when someone changed it meanwhile.",
    body: ["use", "expectedVersion"],
  },
  "PUT /api/deaccessions/:id": {
    about:
      "PUT /api/deaccessions/:id { deaccession } with If-Match: the whole deaccession again, one step on (approve, reject, record the disposal, complete, cancel). A stale version is 412.",
    body: ["deaccession"],
  },
  "PUT /api/deed-templates/:id": {
    about:
      "PUT /api/deed-templates/:id { template } with If-Match: the next version (its language can't change).",
    body: ["template"],
  },
  "PUT /api/documentation-plans/:id": {},
  "PUT /api/documentation-projects/:id": {
    about:
      "Plans: GET /api/documentation-plans?siteId= gives { plans, backlog, today, mayEdit }; POST there { siteId, plan }; PUT .../:id { plan, expectedVersion }; POST .../:id/projects { project } and PUT /api/documentation-projects/:id { project, expectedVersion }, each answering the plan; GET /api/documentation-staff?siteId= the people a project can name.",
  },
  "PUT /api/donors/:agentId/contact": {
    body: ["contact"],
  },
  "PUT /api/entry-terms": {
    body: ["siteId", "text", "expectedVersion"],
  },
  "PUT /api/exhibitions/:id": {
    about:
      "PUT /api/exhibitions/:id { exhibition } with If-Match: the whole exhibition again. A stale version is 412.",
    body: ["exhibition"],
  },
  "PUT /api/exits/:id": {
    about:
      "PUT /api/exits/:id { exit } with If-Match: the whole exit again. A stale version is 412.",
    body: ["exit", "returnIntake"],
  },
  "PUT /api/gift-campaigns/:key": {},
  "PUT /api/gift-funds/:key": {
    about:
      "POST /api/gift-funds / /api/gift-campaigns { key, fund | campaign }; PUT /api/gift-funds/:key / /api/gift-campaigns/:key with If-Match.",
  },
  "PUT /api/gifts/:id": {
    about: "POST /api/gifts { gift }; PUT /api/gifts/:id { gift } with If-Match.",
    body: ["gift"],
  },
  "PUT /api/identifier-types/:key": {
    body: [
      "identifierType",
      "confirm",
      "confirmPublished",
      "confirmPublishedCount",
      "confirmDropped",
    ],
  },
  "PUT /api/incidents/:id": {
    body: ["incident", "expectedVersion"],
  },
  "PUT /api/insurance-policies/:id": {
    about:
      "POST /api/insurance-policies { policy }; PUT /api/insurance-policies/:id { policy, expectedVersion }. A policy may name loanIds; ?loanId= lists those naming one.",
    body: ["policy", "expectedVersion"],
  },
  "PUT /api/intakes/:id": {
    about:
      "PUT /api/intakes/:id { intake } with If-Match: the whole intake again. A stale version is 412.",
    body: ["intake"],
  },
  "PUT /api/loan-agreement-wordings/:direction": {
    about:
      'PUT /api/loan-agreement-wordings/:direction { body } with If-None-Match: * the first time, then If-Match: "v<version>".',
    body: ["body"],
  },
  "PUT /api/loans/:id": {
    about:
      'PUT /api/loans/:id { loan } with If-Match: "v<version>": the whole loan again. A stale version is 412.',
    body: ["loan"],
  },
  "PUT /api/managed-sites/:id/deletion": {
    body: ["approve"],
  },
  "PUT /api/me/profiles/:siteId": {
    about:
      "GET /api/me/profiles: the signed-in person's own; PUT /api/me/profiles/:siteId { listed, profile } (If-Match).",
    body: ["listed", "profile"],
  },
  "PUT /api/membership-levels/:key": {
    about:
      "PUT /api/membership-levels/:key { level } with If-Match: the whole level again. A stale version is 412.",
    body: ["level"],
  },
  "PUT /api/memberships/:id": {
    about:
      "PUT /api/memberships/:id { membership } with If-Match: the whole membership again (its member never changes).",
    body: ["membership"],
  },
  "PUT /api/nagpra/documents/:id": {
    about:
      "Summaries and inventories: GET /api/nagpra/documents ({ today, documents, canCreateOn }); POST there { siteId, kind, document, dueOn? } (201); GET/PUT /api/nagpra/documents/:id (PUT: { expectedVersion, document, dueOn?, completedOn? }); …/history ({ changes }); PUT/DELETE …/items/:recordId (PUT: { item, expectedVersion? }); POST …/extensions { extension } (201); POST …/extensions/:extensionId/decide { outcome, decide",
  },
  "PUT /api/nagpra/documents/:id/consultations/:consultationId": {
    body: ["expectedVersion", "consultation"],
  },
  "PUT /api/nagpra/documents/:id/items/:recordId": {
    body: ["item", "expectedVersion"],
  },
  "PUT /api/nagpra/documents/:id/notice": {},
  "PUT /api/nagpra/documents/:id/parties/:recordId": {
    body: ["kind"],
  },
  "PUT /api/nagpra/documents/:id/requests/:requestId": {},
  "PUT /api/nagpra/settings": {
    body: ["enabled"],
  },
  "PUT /api/notifications/choices": {
    about: "PUT /api/notifications/choices { muted }: the groups turned off.",
    body: ["muted"],
  },
  "PUT /api/old-maps/:fileId": {
    about:
      "Old maps laid over today's, over HTTP, for staff: GET /api/records/:id/old-maps ({ pictures }: the pictures of an item or a scan, and what each lined up one covers), PUT /api/old-maps/:fileId { annotation?, shown?, expectedVersion } (the Georeference Annotation as pasted or read from an uploaded file) and DELETE /api/old-maps/:fileId?version=N. A record or picture the person may not see answers 404. Loaded on first u",
    body: ["annotation", "shown", "expectedVersion"],
  },
  "PUT /api/omeka-import/copies": {
    about:
      "PUT /api/omeka-import/copies: whether each is ({ answers: [{ omekaId, recordId, same }] }); the import waits for all of them (409 copies_unanswered);",
    body: ["answers"],
  },
  "PUT /api/omeka-import/mapping": {
    about:
      "GET/PUT /api/omeka-import/mapping: the mapping (saved, else the default) and saving one ({ mapping }, checked against its template);",
    body: ["mapping"],
  },
  "PUT /api/organization/approval-step": {
    body: ["required"],
  },
  "PUT /api/organization/ead-settings": {
    body: ["settings"],
  },
  "PUT /api/organization/time-zone": {
    body: ["timeZone"],
  },
  "PUT /api/packs/:key": {
    about:
      'PUT /api/packs/:key { file } with If-Match: "v<revision>": installs a new version of the pack key (the file\'s own key must be the same).',
    body: ["file"],
  },
  "PUT /api/photo-tags/:id": {
    about:
      "People tagged in a photo over HTTP, for staff: GET /api/records/:id/photo-tags ({ tags, history }: the tags on the files of a record and of its digital assets, and their last changes), PUT /api/photo-tags/:id { tag, expectedVersion } (201 when new), and DELETE /api/photo-tags/:id?version=N; and the work lists GET /api/photo-tags/unidentified and GET /api/photo-tags/people-without-photos (?after=&limit=: { records, ne",
    body: ["tag", "expectedVersion", "fromMessage"],
  },
  "PUT /api/pledges/:id": {
    about:
      "Pledges: GET /api/records/:id/pledges ({ pledges }, each with its standing where amounts may be seen), POST /api/pledges { pledge }, PUT /api/pledges/:id with If-Match, GET /api/pledges/:id/history.",
    body: ["pledge"],
  },
  "PUT /api/reading-room/retention": {
    about: "PUT /api/reading-room/retention { years }: system managers only.",
    body: ["years"],
  },
  "PUT /api/record-types/:key": {
    body: ["recordType", "confirm"],
  },
  "PUT /api/records/:id": {
    body: ["record", "identifiers", "confirmDropped", "confirmTemplateMove", "reason"],
  },
  "PUT /api/records/:id/care-needs": {
    body: ["needs", "expectedVersion"],
  },
  "PUT /api/records/:id/community-records/:communityId": {
    about:
      "PUT /api/records/:id/community-records/:communityId: the same fields and version, the one read (412 version_conflict when it moved on).",
  },
  "PUT /api/records/:id/community-records/:communityId/protocol": {},
  "PUT /api/records/:id/cultural-labels": {
    body: ["labels"],
    about:
      "GET /api/local-contexts/projects/:projectId: { projectId, title, labels, unmatched } (core's labelsFromHubProject). Nothing is stored: staff save the list through PUT /api/records/:id/cultural-labels, as any list, so who may change a record's Labels is decided there. Asking again refreshes them.",
  },
  "PUT /api/records/:id/cultural-protocol": {
    body: ["protocolId"],
  },
  "PUT /api/records/:id/files/:fileId/text/:page": {},
  "PUT /api/records/:id/files/:fileId/tracks/:trackId": {
    about: "PUT /api/records/:id/files/:fileId/tracks/:trackId { track }: that track replaced.",
  },
  "PUT /api/records/:id/hidden": {
    body: ["hidden"],
  },
  "PUT /api/records/:id/image-adjustments": {
    body: ["fileId", "all", "adjust", "steps", "reset"],
  },
  "PUT /api/records/:id/image-rights": {},
  "PUT /api/records/:id/nagpra": {
    body: ["mark"],
  },
  "PUT /api/records/:id/position": {
    body: ["position"],
  },
  "PUT /api/records/:id/reproduction": {
    body: ["reproduction", "expectedVersion"],
  },
  "PUT /api/records/:id/scan-order": {
    body: ["scans"],
  },
  "PUT /api/records/:id/sign-in-picture": {
    body: ["credit"],
  },
  "PUT /api/records/:id/transcription": {
    body: ["open", "columns"],
  },
  "PUT /api/records/:id/volunteer": {
    about: "PUT /api/records/:id/volunteer { volunteer } (If-Match, or none for a new one).",
    body: ["volunteer"],
  },
  "PUT /api/relationship-types/:key": {
    about:
      'PUT /api/relationship-types/:key { type }: If-None-Match: * for a new one, If-Match: "v<version>" to change one. catalog.definitions only (system managers). A type is never deleted.',
    body: ["type"],
  },
  "PUT /api/reports/saved/:id": {
    about:
      "PUT /api/reports/saved/:id { name, definition, shared, organization?, expectedVersion }: a new report (the client makes the ID, expectedVersion 0) or the owner's next version; organization: true for the organization's own, by those who may change its definitions.",
    body: ["name", "definition", "shared", "organization", "expectedVersion"],
  },
  "PUT /api/reproduction-requests/:id": {
    body: ["request", "expectedVersion"],
  },
  "PUT /api/researchers/:id": {
    about: "PUT /api/researchers/:id { researcher } with If-Match: change one.",
    body: ["researcher"],
  },
  "PUT /api/rights-records/:id": {
    body: ["rights", "expectedVersion"],
  },
  "PUT /api/salvage-priority": {
    body: ["recordId", "locationId", "priority", "note"],
  },
  "PUT /api/sets/:id": {
    body: ["name", "shared", "contents", "expectedVersion"],
  },
  "PUT /api/sites/:id": {
    body: ["organizationId", "name"],
  },
  "PUT /api/sites/:id/advanced-design": {
    body: ["enabled", "confirm"],
  },
  "PUT /api/sites/:id/cultural-protocols/:protocolId": {
    about:
      "POST there { name, access, groupIds?, season?, description? }, PUT /api/sites/:id/cultural-protocols/:protocolId, DELETE that address: as groups (protocol_in_use while a record is under it).",
  },
  "PUT /api/sites/:id/deed-templates": {
    about:
      "GET and PUT /api/sites/:id/deed-templates { templateIds }: the templates a site offers (its managers).",
    body: ["templateIds"],
  },
  "PUT /api/sites/:id/design/field-display": {
    about:
      "PUT /api/sites/:id/design/field-display { hidden } (with If-None-Match: * for a new draft, else If-Match: \"v<draft version>\"): saves them as a draft (the page_templates part), checked whole by core against the organization's templates: a staff field (staff_field), rights (rights_always_shown), and a template or field it doesn't have (unknown_template, unknown_field) are 422.",
    body: ["hidden"],
  },
  "PUT /api/sites/:id/design/header-footer": {
    about:
      'PUT /api/sites/:id/design/header-footer { header, footer, notice? } (with If-None-Match: * for a new draft, else If-Match: "v<draft version>"): saves them as a draft, checked whole by core.',
    body: ["header", "footer", "notice", "itemTabs", "pageParts"],
  },
  "PUT /api/sites/:id/design/menus": {
    about:
      "PUT /api/sites/:id/design/menus { main, footer, more? } (with If-None-Match: * for a new draft, else If-Match: \"v<draft version>\"): saves the menus as a draft, checked whole by core; a link to a record that isn't the organization's is unknown_record, as a missing one.",
    body: ["main", "footer", "more"],
  },
  "PUT /api/sites/:id/design/pages": {
    about:
      "PUT /api/sites/:id/design/pages { pages?, globals?, exhibits?, remove?, hide?, show?, versions }: saves those in the draft and nothing else, each whole; versions says which version each was read at (0 for a new one), and one changed since is 412.",
  },
  "PUT /api/sites/:id/design/theme": {
    about:
      "The live settings are never saved directly: they change by publishing the design draft (PUT /api/sites/:id/design/theme, below).",
    body: ["themeKey", "adjustments"],
  },
  "PUT /api/sites/:id/emergency-plan": {
    body: ["plan", "expectedVersion"],
  },
  "PUT /api/sites/:id/events/:eventId": {},
  "PUT /api/sites/:id/exhibits/:exhibitId/publish-date": {},
  "PUT /api/sites/:id/footer-credit": {
    body: ["shown"],
  },
  "PUT /api/sites/:id/image-rights": {},
  "PUT /api/sites/:id/languages": {
    body: ["offered", "default"],
  },
  "PUT /api/sites/:id/news/:postId": {
    about:
      'PUT /api/sites/:id/news/:postId (the same body, with If-Match: "v<version>"): its next version.',
  },
  "PUT /api/sites/:id/packs": {
    body: ["offered"],
  },
  "PUT /api/sites/:id/personnel-order": {
    about:
      "PUT /api/sites/:id/personnel-types { types, expectedVersion }: the site's groups; PUT /api/sites/:id/personnel-order { profileIds }.",
    body: ["profileIds"],
  },
  "PUT /api/sites/:id/personnel-types": {
    about:
      "PUT /api/sites/:id/personnel-types { types, expectedVersion }: the site's groups; PUT /api/sites/:id/personnel-order { profileIds }.",
    body: ["types", "expectedVersion"],
  },
  "PUT /api/sites/:id/personnel/:profileId": {},
  "PUT /api/sites/:id/public-access": {
    about:
      "A site's public access: GET/PUT /api/sites/:id/public-access ({ access }: open, password or restricted; If-None-Match: * the first time, then If-Match: \"v<N>\"), for the site's managers and system managers, every change with the password entered in the last 10 minutes; any other site is 404.",
    body: ["access"],
  },
  "PUT /api/sites/:id/public-path": {
    body: ["organizationId", "publicPath"],
  },
  "PUT /api/sites/:id/publish-date": {},
  "PUT /api/sites/:id/redirects": {
    about:
      "PUT /api/sites/:id/redirects { from, to }: changes where the redirect from from goes (404 when there is none).",
    body: ["from", "to"],
  },
  "PUT /api/sites/:id/rights-choices": {
    body: ["hidden"],
  },
  "PUT /api/sites/:id/search": {
    about:
      'PUT /api/sites/:id/search { indexing, description, categoryIcons?, favicon?, exhibitionHistory?, embedOrigins?, shareImage? } (with If-None-Match: * the first time, else If-Match: "v<version>"): saves them, live at once (not part of the design draft).',
    body: [
      "indexing",
      "description",
      "categoryIcons",
      "favicon",
      "exhibitionHistory",
      "embedOrigins",
      "shareImage",
    ],
  },
  "PUT /api/sites/:id/submissions/:submissionId/status": {
    about:
      "PUT /api/sites/:id/submissions/:submissionId/status { status }: marks it new, read or archived ({ submission }).",
    body: ["status"],
  },
  "PUT /api/sites/:id/visitor-groups/:groupId": {
    about:
      "POST there { name, kind, description? }: makes one; PUT /api/sites/:id/visitor-groups/:groupId the same body changes one; both answer { groups }. DELETE that address removes one no protocol names (group_in_use otherwise).",
  },
  "PUT /api/sites/:id/visitor-groups/:groupId/members/:visitorId": {
    body: ["steward"],
  },
  "PUT /api/sites/:id/visitor-sign-in": {
    body: ["on"],
  },
  "PUT /api/sites/:siteId/handwriting/:pageId/lines": {},
  "PUT /api/sites/:siteId/handwriting/:pageId/reading": {},
  "PUT /api/sites/:siteId/insight-settings": {
    body: ["counting", "heatmaps", "notice", "words", "keepDays", "googleId"],
  },
  "PUT /api/sites/:siteId/item-message-alerts": {
    body: ["emailManagers"],
  },
  "PUT /api/sites/:siteId/item-message-readers/:userId": {},
  "PUT /api/sites/:siteId/item-messages/:id": {
    body: ["state", "note", "junk"],
  },
  "PUT /api/sites/:siteId/logo/description": {
    body: ["description"],
  },
  "PUT /api/sites/:siteId/media/:mediaId/citation": {
    body: ["description", "citation"],
  },
  "PUT /api/sites/:siteId/media/:mediaId/description": {
    body: ["description"],
  },
  "PUT /api/sites/:siteId/media/:mediaId/folder": {},
  "PUT /api/sites/:siteId/ocr-languages": {
    about: "GET and PUT /api/sites/:siteId/ocr-languages { languages }: a site's OCR languages.",
    body: ["languages"],
  },
  "PUT /api/sites/:siteId/partners/:partnerId": {},
  "PUT /api/sites/:siteId/picture-folders/:folderId": {},
  "PUT /api/sites/:siteId/pictures/archive/:recordId": {},
  "PUT /api/spreadsheet-imports/mappings/:id": {
    body: ["name", "templateKey", "mapping", "expectedVersion"],
  },
  "PUT /api/staff-directory/:userId/photo": {
    body: ["photo"],
  },
  "PUT /api/staff-directory/:userId/profile": {
    body: ["displayName", "profile", "later"],
  },
  "PUT /api/staff-mail": {
    about: "PUT /api/staff-mail { messages }: whether they are emailed.",
  },
  "PUT /api/staff-messages/:id/read": {
    about:
      "GET /api/staff-messages/:id?before=: { conversation, messages, more }; POST /api/staff-messages/:id { body, records?, files? }: { seq }; PUT /api/staff-messages/:id/read { through }.",
    body: ["through"],
  },
  "PUT /api/staff-tickets/:number": {},
  "PUT /api/staff-tickets/:number/joined": {
    about:
      "GET /api/staff-tickets/:number; PUT { state?, handler?, passed? }; POST /api/staff-tickets/:number/posts { body, records?, files?, note? }; PUT /api/staff-tickets/:number/joined { joined }: each the ticket, whole.",
    body: ["joined"],
  },
  "PUT /api/stage-sets/:id": {
    about:
      "Custom working stages over HTTP: GET /api/stage-sets ({ sets }, each with how many records of the reader's sites wait in each stage), PUT /api/stage-sets/:id { definition, expectedVersion } (201 when new; system managers only), DELETE /api/stage-sets/:id?version=N, GET /api/stage-sets/:id/queue?stages=a,b&mine=true&after=&limit= ({ records, next? }), GET /api/records/:id/stage ({ stage }: the record's stage, the set ",
    body: ["definition", "expectedVersion"],
  },
  "PUT /api/storage/levels": {
    about:
      'PUT /api/storage/levels { levels }: If-None-Match: * the first time (while core\'s defaults apply), then If-Match: "v<version>". System managers only.',
    body: ["levels"],
  },
  "PUT /api/storage/locations/:id": {
    about:
      "PUT /api/storage/locations/:id { location } with If-Match: the whole location again (send every field read, or it is cleared). Moving a box to another shelf is a change of its parentId.",
    body: ["location"],
  },
  "PUT /api/storage/profiles/:id": {
    about:
      "POST /api/storage/profiles { profile }, PUT /api/storage/profiles/:id { profile } with If-Match: container profiles.",
    body: ["profile"],
  },
  "PUT /api/system-settings": {},
  "PUT /api/system/google-analytics": {
    body: ["googleId"],
  },
  "PUT /api/system/preservation/archivematica/settings": {
    body: [
      "enabled",
      "dashboardUrl",
      "dashboardUser",
      "dashboardKey",
      "storageUrl",
      "storageUser",
      "storageKey",
      "locationUuid",
      "locationPath",
      "processingConfig",
      "version",
    ],
  },
  "PUT /api/system/preservation/bags/settings": {
    body: ["fullBags", "version"],
  },
  "PUT /api/system/preservation/offsite/settings": {
    body: ["enabled", "address", "region", "keyId", "secret", "bags", "takeOver", "version"],
  },
  "PUT /api/system/preservation/settings": {
    body: ["fixityDays", "backfillPace", "copyPace", "version"],
  },
  "PUT /api/system/problems/:id": {
    about: 'PUT /api/system/problems/:id { state, note } (If-Match: "v<version>").',
    body: ["state", "note"],
  },
  "PUT /api/system/saved-pages": {
    body: ["on"],
  },
  "PUT /api/system/setup/organization": {
    about:
      "PUT /api/system/setup/organization: the organization's postal address and contact email (contactAddress, contactEmail; an empty one clears it). A System settings change, so it asks for a recent sign-in like the time zone's.",
    body: ["contactAddress", "contactEmail"],
  },
  "PUT /api/templates/:key": {
    body: ["template", "confirm", "confirmPublished", "confirmPublishedCount"],
  },
  "PUT /api/templates/:key/dublin-core": {
    about:
      'Dublin Core mappings: GET/PUT /api/templates/:key/dublin-core, a template\'s stored mapping (If-None-Match: * for the first, If-Match: "v<N>" after; a change shown at once on published records answers 409 confirmation_required until confirmPublished). Saving a template, a mapping or an identifier type also needs a recent sign-in: each can show staff-only values on every published record.',
    body: ["mapping", "confirmPublished", "confirmPublishedCount"],
  },
  "PUT /api/themes/:key": {
    about:
      'PUT /api/themes/:key { theme } with If-Match: "v<revision>": installs a new version of the theme key (the file\'s own key must be the same). Refused (422, sites_would_fail) while a site using it would fail the contrast check with its own adjustments. Recent sign-in.',
    body: ["theme"],
  },
  "PUT /api/treatments/:id": {
    about:
      "PUT /api/treatments/:id { treatment, expectedVersion }: saves the next version (approve, record the work, complete, cancel).",
    body: ["treatment", "expectedVersion"],
  },
  "PUT /api/volunteer-hours/:id": {
    about: "POST /api/volunteer-hours { entry }; PUT /api/volunteer-hours/:id with If-Match.",
    body: ["entry"],
  },
  "PUT /api/wizard-drafts/:id": {
    about:
      "Unfinished wizards over HTTP: GET /api/wizard-drafts ({ drafts }: the person's own on the working site, without answers), GET /api/wizard-drafts/:id ({ draft }, with its answers), PUT /api/wizard-drafts/:id { wizard, label, contents, expectedVersion } (201 when new), DELETE /api/wizard-drafts/:id?version=N. A draft that isn't the person's own on the working site answers 404. Loaded on first use (staff-api.ts WIZARD_D",
    body: ["wizard", "label", "contents", "expectedVersion"],
  },
});
