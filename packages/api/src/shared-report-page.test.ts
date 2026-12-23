// The page a shared report's link opens (T-176b1), without a database. Every
// report, title and secret here is invented.
import { describe, expect, it } from "vitest";
import {
  newReportShareToken,
  sharedAssessmentReport,
  sharedConditionCheckReport,
  sharedTreatmentReport,
  type SharedReport,
} from "@oculus/core/report-shares";
import { pageSecurityHeaders } from "./pages.js";
import {
  MAX_PAGE_PHOTOS,
  sharedReportClosedPage,
  sharedReportPage,
  sharedReportPaths,
  sharedReportPhotoAt,
  shownPhotos,
} from "./shared-report-page.js";

const about = { organizationName: "Bayou Historical Society", title: "Quilt <made> by hand" };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const treatment = (photos: number): SharedReport => {
  const before = Array.from({ length: photos }, (_, i) => id(i + 1));
  const after = [id(900)];
  const titles = new Map<string, string>([
    ...before.map((b, i) => [b, `Before ${String(i)}`] as const),
    [id(900), `After "clean"`],
  ]);
  return sharedTreatmentReport(
    {
      status: "completed",
      proposedOn: "2026-11-01",
      proposal: "Surface clean & reline",
      conservator: "A. Conservator",
      completedOn: "2026-12-01",
      cost: { amount: "900.00", currency: "USD" },
      note: "staff only: insurer asked",
      beforePhotos: before,
      afterPhotos: after,
    } as unknown as Parameters<typeof sharedTreatmentReport>[0],
    about,
    titles as unknown as Parameters<typeof sharedTreatmentReport>[2],
  );
};

describe("a shared report's page", () => {
  const token = newReportShareToken();

  it("shows the report's facts in words, escaped, and links only under the link", () => {
    const report = sharedConditionCheckReport(
      {
        checkedOn: "2026-12-10",
        checkedBy: "J. Volunteer",
        condition: "needs_conservation",
        reason: "loan_out",
        fitToMove: false,
        note: "Tear <script>alert(1)</script> at hem",
      },
      about,
    );
    const page = sharedReportPage({ report, token, expiresAt: new Date("2026-12-29T12:00:00Z") });
    expect(page.status).toBe(200);
    expect(page.body).toContain("<h1>Condition report</h1>");
    expect(page.body).toContain("Quilt &lt;made&gt; by hand");
    expect(page.body).toContain("<dd>Needs conservation</dd>");
    expect(page.body).toContain("<dd>Before a loan out</dd>");
    expect(page.body).toContain("<dt>Fit to move</dt>");
    expect(page.body).toContain("Tear &lt;script&gt;alert(1)&lt;/script&gt; at hem");
    expect(page.body).not.toContain("<script");
    expect(page.body).toContain(`href="/shared-report/${token}/report.pdf"`);
    expect(page.body).toContain("open until 2026-12-29");
    expect(page.body).toContain('content="noindex, nofollow, noarchive"');
    expect(page.body).toContain('<meta name="referrer" content="no-referrer"');
    const hrefs = [...page.body.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]);
    // Its look is the one address that isn't under the link (T-176b2): the same for every link.
    expect(hrefs.shift()).toBe("/shared-report/style.css");
    expect(hrefs.every((h) => h?.startsWith(`/shared-report/${token}/`))).toBe(true);
    const headers = pageSecurityHeaders(page);
    expect(headers["cache-control"]).toBe("no-store");
    expect(headers["content-security-policy"]).not.toContain("script-src");
  });

  it("shows a treatment's photographs by place, never by ID, and never its cost or note", () => {
    const report = treatment(2);
    const page = sharedReportPage({ report, token, expiresAt: new Date("2026-12-29T00:00:00Z") });
    expect(page.body).toContain(`src="/shared-report/${token}/photos/0"`);
    expect(page.body).toContain(`src="/shared-report/${token}/photos/2"`);
    expect(page.body).toContain('alt="After &quot;clean&quot;"');
    expect(page.body).toContain("Before: Before 0");
    expect(page.body).toContain("After: After &quot;clean&quot;");
    expect(page.body).toContain("Surface clean &amp; reline");
    for (const hidden of ["00000000-0000", "900.00", "USD", "staff only", "insurer"]) {
      expect(page.body).not.toContain(hidden);
    }
  });

  it("shows at most the photographs the PDF draws and says how many more", () => {
    const report = treatment(MAX_PAGE_PHOTOS + 4);
    expect(shownPhotos(report)).toHaveLength(MAX_PAGE_PHOTOS);
    const page = sharedReportPage({ report, token, expiresAt: new Date("2026-12-29T00:00:00Z") });
    expect(page.body.match(/<img /g)).toHaveLength(MAX_PAGE_PHOTOS);
    expect(page.body).toContain("5 more photographs are not shown here");
  });

  it("shows an assessment without its valuation", () => {
    const report = sharedAssessmentReport(
      {
        on: "2026-12-02",
        by: "Archivist",
        condition: "fair",
        housing: ["rehouse", "fragile"],
        processing: "partly",
        processedPercent: 40,
        valuation: "12000",
      } as Parameters<typeof sharedAssessmentReport>[0],
      about,
    );
    const page = sharedReportPage({ report, token, expiresAt: new Date("2026-12-29T00:00:00Z") });
    expect(page.body).toContain("<h1>Assessment report</h1>");
    expect(page.body).toContain("<dd>Rehouse, Fragile</dd>");
    expect(page.body).toContain("<dd>Partly processed</dd>");
    expect(page.body).not.toContain("12000");
    expect(page.body).not.toContain("<section");
  });

  it("refuses a secret that isn't one", () => {
    const report = treatment(0);
    for (const bad of ["", "abc", `${token}/../x`, `${token.slice(0, 42)}"`]) {
      expect(() => sharedReportPaths(bad)).toThrow(TypeError);
      expect(() => sharedReportPage({ report, token: bad, expiresAt: new Date() })).toThrow();
    }
  });
});

describe("a photograph's place", () => {
  const report = treatment(3);
  it("finds the photograph at a place the page wrote, before ones first", () => {
    expect(sharedReportPhotoAt(report, "0")?.title).toBe("Before 0");
    expect(sharedReportPhotoAt(report, "3")?.title).toBe('After "clean"');
  });
  it("finds nothing at any other place", () => {
    for (const bad of ["4", "-1", "01", "1.0", " 1", "1e0", "", "99999", "0x1"]) {
      expect(sharedReportPhotoAt(report, bad)).toBeUndefined();
    }
  });
});

describe("a closed link", () => {
  it("is one 404 page that never says why", () => {
    const page = sharedReportClosedPage();
    expect(page.status).toBe(404);
    expect(page.body).toContain("This link is not open");
    expect(page.body).toContain('content="noindex, nofollow, noarchive"');
  });
});
