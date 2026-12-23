// Reports shared outside Oculus over HTTP (T-176b2, D-681): a link shows
// only the report it was made for, without money, staff notes or any ID;
// its photographs and PDF open only through it; it closes when it is
// revoked, when it expires and when the person who made it can no longer see
// the record; what is kept, logged and indexed of it. Every person, record
// and report here is invented.
import { sql } from "@oculus/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SHARED_REPORT_REQUESTS } from "./report-shares-api.js";
import { loggedPath } from "./paths.js";
import { makeObject } from "./staff-api.fixtures.js";
import { codesOf, makeStaffCaller, type StaffCaller } from "./staff-caller.fixtures.js";

interface Json {
  share: { id: string; open: boolean; note: string | null; opened: number };
  path: string;
  open: boolean;
  revokedByName: string | null;
  mayShare: boolean;
  reports: { kind: string; reportId: string }[];
  shares: { id: string; open: boolean; opened: number; downloaded: number; note: string }[];
  treatment: { id: string };
  assessment: { id: string };
  id: string;
}

let c: StaffCaller<Json>;
const ids = {
  quilt: "",
  other: "",
  far: "",
  treatment: "",
  second: "",
  check: "",
  photo: "",
  hidden: "",
};

/** Opens an address with no session at all, from its own client address. */
let visitor = 0;
async function visit(url: string, ip = `192.0.2.${String((visitor += 1) % 250)}`, host?: string) {
  const r = await c.app.inject({
    method: "GET",
    url,
    remoteAddress: ip,
    ...(host === undefined ? {} : { headers: { host } }),
  });
  return { status: r.statusCode, body: r.body, headers: r.headers, raw: r.rawPayload };
}
const share = (body: Record<string, unknown>, as: "root" | "cataloger" | "reader" = "cataloger") =>
  c.call("POST", "/api/report-shares", as, body);
const link = async (reportId: string, kind = "treatment") => {
  const made = await share({ kind, reportId });
  expect(made.status).toBe(201);
  return { id: made.json.share.id, path: made.json.path };
};
const expectClosed = async (path: string) => {
  for (const url of [path, `${path}/report.pdf`, `${path}/photos/0`]) {
    const seen = await visit(url);
    expect(seen.status).toBe(404);
    expect(seen.body).toContain("This link is not open");
    expect(seen.body).not.toContain("quilt");
  }
};

beforeAll(async () => {
  c = await makeStaffCaller<Json>({}, { files: true });
  const { w } = c;
  ids.quilt = (await makeObject(w, w.a, w.a1, "Invented quilt")).id;
  ids.other = (await makeObject(w, w.a, w.a1, "Invented saddle")).id;
  ids.far = (await makeObject(w, w.a, w.a2, "Invented far clock")).id;
  ids.photo = await c.picture(ids.quilt, "The torn corner");
  const treat = async (recordId: string, extra: Record<string, unknown> = {}) => {
    const made = await c.call("POST", `/api/records/${recordId}/treatments`, "root", {
      treatment: {
        status: "proposed",
        proposedOn: "2026-11-01",
        proposal: "Stitch the corner",
        conservator: "Invented Conservator",
        ...extra,
      },
    });
    expect(made.status).toBe(201);
    return made.json.treatment.id;
  };
  ids.treatment = await treat(ids.quilt, {
    beforePhotos: [ids.photo],
    cost: { amount: "912.50", currency: "USD" },
    note: "Ask the board first",
  });
  ids.second = await treat(ids.other, { proposal: "Oil the saddle" });
  const check = await c.call("POST", `/api/records/${ids.quilt}/condition-checks`, "cataloger", {
    check: {
      checkedOn: "2026-11-02",
      checkedBy: "Invented Checker",
      condition: "fair",
      reason: "routine",
      note: "Faded along one edge",
    },
  });
  expect(check.status).toBeLessThan(300);
  const list = await c.call("GET", `/api/report-shares?recordId=${ids.quilt}`, "cataloger");
  ids.check = list.json.reports.find((r) => r.kind === "condition_check")?.reportId ?? "";
}, 120_000);

afterAll(async () => {
  await c.close();
});

describe("a shared report's link", () => {
  it("shows only its own report, to someone with no account", async () => {
    const made = await share({
      kind: "treatment",
      reportId: ids.treatment,
      note: "For the conservator",
    });
    expect(made.status).toBe(201);
    expect(made.json.share).toMatchObject({ open: true, note: "For the conservator" });
    const { path } = made.json;
    expect(path).toMatch(/^\/shared-report\/[A-Za-z0-9_-]{43}$/);
    const page = await visit(path);
    expect(page.status).toBe(200);
    for (const shown of ["Invented quilt", "Stitch the corner", "The torn corner"]) {
      expect(page.body).toContain(shown);
    }
    // No money, staff note, user, record or link ID; nothing of another report or record.
    for (const kept of [
      "912",
      "Ask the board",
      "For the conservator",
      "Faded",
      "saddle",
      ids.quilt,
      ids.treatment,
      ids.photo,
      made.json.share.id,
      c.w.root,
    ]) {
      expect(page.body).not.toContain(kept);
    }
    expect(page.headers["x-robots-tag"]).toBe("noindex, nofollow, noarchive");
    expect(page.headers["cache-control"]).toBe("no-store");
    expect(page.headers["content-security-policy"]).not.toContain("script");
    expect(page.headers["referrer-policy"]).toBe("no-referrer");
    expect(page.headers["set-cookie"]).toBeUndefined();

    const photo = await visit(`${path}/photos/0`);
    expect(photo.status).toBe(200);
    expect(photo.headers["content-type"]).toBe("image/jpeg");
    expect(photo.headers["x-robots-tag"]).toContain("noindex");
    for (const n of ["1", "00", "-1", ids.photo]) {
      expect((await visit(`${path}/photos/${n}`)).status).toBe(404);
    }
    const pdf = await visit(`${path}/report.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.raw.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.raw.toString("latin1")).toContain("/DCTDecode");
    expect(pdf.headers["x-robots-tag"]).toContain("noindex");
    // The secret opens nothing of the staff API.
    const token = path.split("/").at(-1) ?? "";
    expect((await visit(`/api/records/${ids.quilt}?token=${token}`)).status).toBe(401);
  });

  it("shows a condition check without its record's other reports", async () => {
    const { path } = await link(ids.check, "condition_check");
    const page = await visit(path);
    expect(page.body).toContain("Faded along one edge");
    expect(page.body).not.toContain("Stitch");
    expect((await visit(`${path}/photos/0`)).status).toBe(404);
  });

  it("closes at once when it is revoked, and only that link", async () => {
    const [one, two] = [await link(ids.treatment), await link(ids.treatment)];
    const revoke = (as: "cataloger" | "reader" | "stranger" | "other") =>
      c.call("POST", `/api/report-shares/${one.id}/revoke`, as, {});
    expect((await revoke("reader")).status).toBe(403);
    expect((await revoke("stranger")).status).toBe(404);
    expect((await revoke("other")).status).toBe(404);
    expect((await visit(one.path)).status).toBe(200);
    const done = await revoke("cataloger");
    expect(done.json).toMatchObject({ open: false, revokedByName: "Invented Cataloger" });
    await expectClosed(one.path);
    expect((await visit(two.path)).status).toBe(200);
    // Again: nothing more is written, and it can't be opened again.
    expect((await revoke("cataloger")).status).toBe(200);
    await expect(
      c.w.db.execute(sql`
        UPDATE public.report_shares SET revoked_at = NULL, revoked_by = NULL
        WHERE id = ${one.id}::uuid`),
    ).rejects.toThrow(/revoked once/);
  });

  it("closes when it expires, at most 30 days on", async () => {
    const made = await share({ kind: "treatment", reportId: ids.treatment, lifetimeDays: 1 });
    const { path } = made.json;
    expect((await visit(path)).status).toBe(200);
    // A day passes: the times are moved back, the guard off for this alone.
    await c.w.db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.report_shares DISABLE TRIGGER report_shares_guard`);
      await q.execute(sql`
        UPDATE public.report_shares
        SET created_at = created_at - interval '1 day 1 second',
            expires_at = expires_at - interval '1 day 1 second'
        WHERE id = ${made.json.share.id}::uuid`);
      await q.execute(
        sql`ALTER TABLE public.report_shares ENABLE ALWAYS TRIGGER report_shares_guard`,
      );
    });
    await expectClosed(path);
    const list = await c.call("GET", `/api/report-shares?recordId=${ids.quilt}`, "reader");
    expect(list.json.shares.find((s) => s.id === made.json.share.id)?.open).toBe(false);
    for (const lifetimeDays of [0, 31, 1.5]) {
      expect(
        codesOf(await share({ kind: "treatment", reportId: ids.treatment, lifetimeDays })),
      ).toEqual(["invalid_lifetime"]);
    }
  });

  it("closes when the person who made it can no longer see the record", async () => {
    const { path } = await link(ids.treatment);
    expect((await visit(path)).status).toBe(200);
    await c.w.db.execute(sql`
      DELETE FROM public.role_assignments
      WHERE organization_id = ${c.w.a}::uuid AND user_id = ${c.w.cataloger}::uuid`);
    await expectClosed(path);
    const { grant } = await import("../../service/src/people.fixtures.js");
    await grant(c.w.service, c.w.root, c.w.a, {
      userId: c.w.cataloger,
      role: "cataloger",
      siteId: c.w.a1,
    });
    expect((await visit(path)).status).toBe(200);
  });

  it("answers a wrong secret as a closed link, and too many requests with 429", async () => {
    await expectClosed(`/shared-report/${"A".repeat(43)}`);
    await expectClosed("/shared-report/short");
    const ip = "198.51.100.7";
    let last = 0;
    for (let i = 0; i <= SHARED_REPORT_REQUESTS; i++) {
      last = (await visit(`/shared-report/${"B".repeat(43)}`, ip)).status;
    }
    expect(last).toBe(429);
    expect((await visit(`/shared-report/${"B".repeat(43)}`, "198.51.100.8")).status).toBe(404);
  });

  it("is never logged with its secret", () => {
    expect(loggedPath(`/shared-report/${"C".repeat(43)}/photos/0?x=1`)).toBe("/shared-report/…");
    expect(loggedPath("/api/records?q=1")).toBe("/api/records");
  });
});

describe("staff sharing reports", () => {
  it("see a record's reports, links and openings, never a secret", async () => {
    const list = await c.call("GET", `/api/report-shares?recordId=${ids.quilt}`, "reader");
    expect(list.json.mayShare).toBe(false);
    expect(list.json.reports.map((r) => r.kind).sort()).toEqual(["condition_check", "treatment"]);
    const first = list.json.shares.find((s) => s.note === "For the conservator");
    // Opened once and its PDF taken once: more within the hour isn't counted again.
    expect(first).toMatchObject({ opened: 1, downloaded: 1, open: true });
    expect(list.body).not.toMatch(/token|hash|shared-report/);
    const rows = await c.w.db.rows<{ token_hash: string }>(
      sql`SELECT token_hash FROM public.report_shares`,
    );
    for (const r of rows) expect(r.token_hash).toMatch(/^[0-9a-f]{64}$/);
    for (const as of ["other", "stranger", "donor"] as const) {
      const far = await c.call("GET", `/api/report-shares?recordId=${ids.quilt}`, as);
      expect(far.status).toBe(404);
    }
  });

  it("make one only for a report of a record they may edit", async () => {
    const body = { kind: "treatment", reportId: ids.treatment };
    expect((await share(body, "reader")).status).toBe(403);
    expect((await c.call("POST", "/api/report-shares", "stranger", body)).status).toBe(404);
    expect((await c.call("POST", "/api/report-shares", "other", body)).status).toBe(404);
    // A real report named as another kind is no report.
    expect((await share({ kind: "assessment", reportId: ids.treatment })).status).toBe(404);
    expect(codesOf(await share({ ...body, email: "x" }))).toEqual(["unknown_key"]);
  });
});

describe("the links' address", () => {
  it("opens on the admin's own host only", async () => {
    const only = await makeStaffCaller<Json>({ sharedReportOrigin: "https://admin.example.org" });
    try {
      const r = await only.app.inject({
        method: "GET",
        url: `/shared-report/${"A".repeat(43)}`,
        headers: { host: "www.example.org" },
      });
      expect(r.statusCode).toBe(404);
      expect(r.body).not.toContain("This link is not open");
    } finally {
      await only.close();
    }
  }, 60_000);
});
