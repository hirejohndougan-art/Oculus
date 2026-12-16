/**
 * What the newspaper batch import (T-118b2, D-614) looks up before it
 * writes: a title already in the catalogue by its LCCN, and the issues
 * already filed under a title (`@oculus/db/newspapers`' staff reads).
 * Loaded with `import()` on first use (never at one-request start-up, S-188).
 *
 * **Who.** A system manager, or someone who may make records on the whole
 * catalogue of the site the titles are looked for in (`records.create`
 * there). An issue list is for a title the person may view (`records.view`
 * on its site's whole catalogue); another organization's record, a missing
 * one and one the person can't see answer alike. Both answer record IDs
 * and the stored date and edition only: the import reads every record it
 * uses with `readRecord`, which checks it as always.
 */
import { holdsForWholeCatalog, isRecordId, isSiteId, issue, type RecordId } from "@oculus/core";
import { readRecordPlace } from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** An issue already filed under a title. */
export interface FiledIssue {
  readonly recordId: RecordId;
  readonly date: string;
  readonly edition: string;
}

export interface NewspaperRecordOperations {
  /**
   * The newspaper titles (`newspaper-title` archival units) of site `siteId`
   * whose LCCN is `lccn`, oldest first, at most five.
   */
  findNewspaperTitles(
    context: unknown,
    siteId: unknown,
    lccn: unknown,
  ): Promise<ServiceResult<readonly RecordId[]>>;
  /**
   * The `newspaper-issue` units filed directly under title `titleId`, with
   * their stored date and edition; `more` when there were more than the
   * import compares (60,000).
   */
  newspaperIssuesOf(
    context: unknown,
    titleId: unknown,
  ): Promise<ServiceResult<{ readonly issues: readonly FiledIssue[]; readonly more: boolean }>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const LCCN = /^[a-z]{0,3}[0-9]{8,10}$/;

export function newspaperRecordOperations(run: Runner): NewspaperRecordOperations {
  return {
    findNewspaperTitles(context, siteId, lccn) {
      return run("findNewspaperTitles", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof siteId !== "string" || !isSiteId(siteId)) {
          return refusal(["siteId"], "unknown_site", "There is no such site.");
        }
        if (
          !access.value.systemManager &&
          !holdsForWholeCatalog(access.value, "records.create", siteId)
        ) {
          return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
        }
        if (typeof lccn !== "string" || !LCCN.test(lccn)) {
          return refusal(
            ["lccn"],
            "bad_lccn",
            "An LCCN is up to three letters and 8 to 10 digits.",
          );
        }
        const { findNewspaperTitlesByLccn } = await import("@oculus/db/newspapers");
        const ids = await findNewspaperTitlesByLccn(tx, who.organizationId, siteId, lccn);
        return {
          ok: true,
          value: Object.freeze(ids.filter((id): id is RecordId => isRecordId(id))),
        };
      });
    },

    newspaperIssuesOf(context, titleId) {
      return run("newspaperIssuesOf", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const unknown = refusal(["titleId"], "unknown_record", "There is no such record.");
        if (typeof titleId !== "string" || !isRecordId(titleId)) return unknown;
        const place = await readRecordPlace(tx, who.organizationId, titleId);
        if (
          place === undefined ||
          !(
            access.value.systemManager ||
            (place.siteId !== null &&
              holdsForWholeCatalog(access.value, "records.view", place.siteId))
          )
        ) {
          return unknown;
        }
        const { listStoredIssues } = await import("@oculus/db/newspapers");
        const found = await listStoredIssues(tx, who.organizationId, titleId);
        const issues: FiledIssue[] = [];
        for (const i of found.issues) {
          if (!isRecordId(i.id)) continue;
          issues.push(Object.freeze({ recordId: i.id, date: i.date, edition: i.edition }));
        }
        return {
          ok: true,
          value: Object.freeze({ issues: Object.freeze(issues), more: found.more }),
        };
      });
    },
  };
}
