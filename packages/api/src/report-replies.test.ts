// A reader's reply to a shared report (T-176c, D-682): the form a link
// shows only when it was made to take one; what is sent waits and changes
// nothing; staff accept it (into the treatment, a new check or a new
// assessment, with its photographs on the record) or dismiss it. Every
// person, record and report here is invented.
import { randomBytes } from "node:crypto";
import { sql, type Sql } from "@oculus/db";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REPLY_POSTS_PER_HOUR } from "./report-shares-api.js";
import { makeObject } from "./staff-api.fixtures.js";
import { codesOf, makeStaffCaller, type StaffCaller } from "./staff-caller.fixtures.js";
import { SAME_ORIGIN } from "./test-server.fixtures.js";

interface Reply {
  id: string;
  state: string;
  kind: string;
  senderName: string;
  recommendations: string;
  files: { position: number; name: string; mediaType: string; scan: string }[];
}
interface Json extends Reply {
  share: { id: string; allowReply: boolean };
  path: string;
  replies: Reply[];
  reports: { kind: string; reportId: string }[];
  treatment: { id: string; recommendations?: string; afterPhotos?: string[]; status: string };
  checks: unknown[];
}

let c: StaffCaller<Json>;
const ids = { quilt: "", treatment: "", finished: "", check: "", assessment: "" };

let visitor = 0;
const nextIp = () => `192.0.2.${String((visitor += 1) % 250)}`;
interface Part {
  readonly field: string;
  readonly name: string;
  readonly bytes: Uint8Array;
}
/** Posts the form as a browser does: every box, the empty ones too. */
async function post(
  path: string,
  fields: Record<string, string>,
  photos: readonly Part[] = [],
  options: { ip?: string; origin?: string } = {},
) {
  const boundary = `----invented${randomBytes(8).toString("hex")}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  const boxes = ["photo1", "photo2", "photo3", "photo4"].map(
    (field) => photos.find((p) => p.field === field) ?? { field, name: "", bytes: Buffer.alloc(0) },
  );
  const more = photos.filter((p) => !/^photo[1-4]$/.test(p.field));
  for (const p of [...boxes, ...more]) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${p.field}"; filename="${p.name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      Buffer.from(p.bytes),
      Buffer.from("\r\n"),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  const r = await c.app.inject({
    method: "POST",
    url: `${path}/reply`,
    remoteAddress: options.ip ?? nextIp(),
    headers: {
      origin: options.origin ?? SAME_ORIGIN.origin,
      "content-type": `multipart/form-data; boundary=${boundary}`,
    },
    payload: Buffer.concat(chunks),
  });
  return { status: r.statusCode, body: r.body, headers: r.headers };
}
const visit = async (url: string) => {
  const r = await c.app.inject({ method: "GET", url, remoteAddress: nextIp() });
  return { status: r.statusCode, body: r.body, headers: r.headers };
};
const link = async (reportId: string, kind = "treatment", allowReply = true) => {
  const made = await c.call("POST", "/api/report-shares", "cataloger", {
    kind,
    reportId,
    allowReply,
  });
  expect(made.status).toBe(201);
  expect(made.json.share.allowReply).toBe(allowReply);
  return { id: made.json.share.id, path: made.json.path };
};
const words = { name: "Invented Conservator", recommendations: "Keep it flat & out of the light." };
const photo = (field = "photo1", name = "corner after.jpg"): Part => ({
  field,
  name,
  bytes: makeJpeg(60 + visitor, 40),
});
const replies = async (as: "cataloger" | "reader" = "cataloger") =>
  (await c.call("GET", `/api/report-replies?recordId=${ids.quilt}`, as)).json.replies;
/** Sends a reply through a new link; as staff then see it. */
const sent = async (reportId: string, kind: string, photos: readonly Part[] = []) => {
  const { path } = await link(reportId, kind);
  const done = await post(path, words, photos);
  expect(done.status).toBe(200);
  expect(done.body).toContain("Thank you");
  const newest = (await replies())[0];
  if (newest === undefined) throw new Error("no reply");
  expect(newest.state).toBe("waiting");
  return newest;
};
const decide = (
  id: string,
  what: "accept" | "dismiss",
  body: unknown = {},
  as: Parameters<StaffCaller["call"]>[2] = "cataloger",
) => c.call("POST", `/api/report-replies/${id}/${what}`, as, body);
const treatmentNow = async (id = ids.treatment) =>
  (await c.call("GET", `/api/treatments/${id}`, "root")).json;

beforeAll(async () => {
  c = await makeStaffCaller<Json>({ rateLimits: { write: 1_000 } }, { files: true });
  const { w } = c;
  ids.quilt = (await makeObject(w, w.a, w.a1, "Invented quilt")).id;
  const treat = async (extra: Record<string, unknown>) => {
    const made = await c.call("POST", `/api/records/${ids.quilt}/treatments`, "root", {
      treatment: { proposedOn: "2026-11-01", proposal: "Stitch the corner", ...extra },
    });
    expect(made.status).toBe(201);
    return made.json.treatment.id;
  };
  ids.treatment = await treat({ status: "proposed", recommendations: "Handle with gloves" });
  ids.finished = await treat({ status: "proposed" });
  const cancelled = await c.call("PUT", `/api/treatments/${ids.finished}`, "root", {
    treatment: {
      recordId: ids.quilt,
      proposedOn: "2026-11-01",
      proposal: "Stitch the corner",
      status: "cancelled",
    },
    expectedVersion: 1,
  });
  expect(cancelled.body).toContain('"cancelled"');
  const check = await c.call("POST", `/api/records/${ids.quilt}/condition-checks`, "cataloger", {
    check: {
      checkedOn: "2026-11-02",
      checkedBy: "Invented Checker",
      condition: "fair",
      reason: "routine",
    },
  });
  expect(check.status).toBeLessThan(300);
  const assessment = await c.call("POST", `/api/records/${ids.quilt}/assessments`, "cataloger", {
    assessment: { on: "2026-11-03", by: "Invented Assessor", conditionNote: "Sound" },
  });
  expect(assessment.status).toBeLessThan(300);
  const list = await c.call("GET", `/api/report-shares?recordId=${ids.quilt}`, "cataloger");
  const of = (kind: string) => list.json.reports.find((r) => r.kind === kind)?.reportId ?? "";
  ids.check = of("condition_check");
  ids.assessment = of("assessment");
}, 120_000);
afterAll(async () => {
  await c.close();
});

describe("sending a reply", () => {
  it("is offered only by a link made to take one", async () => {
    const no = await link(ids.treatment, "treatment", false);
    expect((await visit(no.path)).body).not.toContain("/reply");
    expect((await visit(`${no.path}/reply`)).status).toBe(404);
    expect((await post(no.path, words)).status).toBe(404);
    const yes = await link(ids.treatment);
    expect((await visit(yes.path)).body).toContain(`${yes.path}/reply`);
    const form = await visit(`${yes.path}/reply`);
    expect(form.status).toBe(200);
    expect(form.body).toContain('enctype="multipart/form-data"');
    expect(form.body).not.toContain("<script");
    // A browser posts a form from a no-referrer page as `Origin: null`, which is refused.
    expect(form.headers["referrer-policy"]).toBe("same-origin");
    expect(form.body).not.toContain("no-referrer");
    expect(await replies()).toEqual([]);
  });

  it("waits, and changes nothing on the record", async () => {
    const before = await treatmentNow();
    const reply = await sent(ids.treatment, "treatment", [photo()]);
    expect(reply).toMatchObject({
      kind: "treatment",
      senderName: words.name,
      recommendations: words.recommendations,
      files: [{ position: 1, name: "corner after.jpg", mediaType: "image/jpeg" }],
    });
    expect(await treatmentNow()).toEqual(before);
    const seen = await c.call("GET", `/api/report-replies/${reply.id}/photos/1`, "reader");
    expect(seen.status).toBe(200);
    expect(seen.headers["content-type"]).toBe("image/jpeg");
    // Never through the link (an address of its own, behind a session), and never for someone who can't see the record.
    for (const as of ["other", "stranger", "donor"] as const) {
      const far = await c.call("GET", `/api/report-replies/${reply.id}/photos/1`, as);
      expect(far.status).toBe(404);
      expect((await c.call("GET", `/api/report-replies?recordId=${ids.quilt}`, as)).status).toBe(
        404,
      );
    }
    expect((await decide(reply.id, "dismiss")).status).toBe(200);
  });

  it("says what is wrong and keeps what was typed", async () => {
    const { path } = await link(ids.treatment);
    const none = await post(path, { name: "", recommendations: '<b>"Flat"</b>' });
    expect(none.status).toBe(422);
    expect(none.body).toContain("Give your name.");
    expect(none.body).toContain("&lt;b&gt;");
    expect(none.body).not.toContain("<b>");
    const wrong = await post(path, words, [
      { field: "photo1", name: "x.jpg", bytes: Buffer.from("<svg onload=alert(1)>") },
    ]);
    expect(wrong.status).toBe(422);
    expect(wrong.body).toContain("Send JPEG or PNG photographs.");
    const extra = await post(path, words, [photo("photo5")]);
    expect(extra.status).toBe(422);
    expect((await post(path, words, [], { origin: "https://evil.example" })).status).toBe(403);
    expect((await replies()).filter((r) => r.state === "waiting")).toEqual([]);
    const kept = await c.w.db.rows(sql`SELECT 1 FROM public.report_share_reply_files`);
    expect(kept).toEqual([]);
  });

  it("is refused once the link is revoked", async () => {
    const { id, path } = await link(ids.treatment);
    await c.call("POST", `/api/report-shares/${id}/revoke`, "cataloger", {});
    expect((await visit(`${path}/reply`)).status).toBe(404);
    const late = await post(path, words, [photo()]);
    expect(late.status).toBe(404);
    expect(late.body).toContain("This link is not open");
    expect((await replies()).filter((r) => r.state === "waiting")).toEqual([]);
  });

  it("is taken five times a link, and ten times an hour from one address", async () => {
    const { path } = await link(ids.check, "condition_check");
    for (let i = 0; i < 5; i++) expect((await post(path, words)).status).toBe(200);
    const sixth = await post(path, words);
    expect(sixth.status).toBe(422);
    expect(sixth.body).toContain("all the replies it takes");
    const other = await link(ids.check, "condition_check");
    let last = 0;
    for (let i = 0; i <= REPLY_POSTS_PER_HOUR; i++) {
      last = (await post(other.path, { name: "", recommendations: "" }, [], { ip: "198.51.100.9" }))
        .status;
    }
    expect(last).toBe(429);
    for (const r of (await replies()).filter((x) => x.state === "waiting")) {
      expect((await decide(r.id, "dismiss")).status).toBe(200);
    }
  });
});

describe("accepting or dismissing a reply", () => {
  it("adds it to a treatment still open, its photographs as draft records", async () => {
    const reply = await sent(ids.treatment, "treatment", [
      photo("photo1"),
      photo("photo3", "b.jpg"),
    ]);
    expect((await decide(reply.id, "accept", {}, "reader")).status).toBe(403);
    expect((await decide(reply.id, "accept", {}, "stranger")).status).toBe(404);
    expect(codesOf(await decide(reply.id, "accept"))).toEqual(["required"]);
    const done = await decide(reply.id, "accept", { photoTemplateKey: "t-asset" });
    expect(done.status).toBe(200);
    expect(done.json).toMatchObject({ state: "accepted", files: [] });
    const { treatment } = await treatmentNow();
    expect(treatment.recommendations).toMatch(/^Handle with gloves\n\nInvented Conservator, /);
    expect(treatment.recommendations).toContain(words.recommendations);
    expect(treatment.afterPhotos).toHaveLength(2);
    const records = await c.w.db.rows<{ workflow_state: string }>(sql`
      SELECT workflow_state FROM public.records WHERE id = ANY(${treatment.afterPhotos ?? []}::uuid[])`);
    expect(records.map((r) => r.workflow_state)).toEqual(["draft", "draft"]);
    // Once only.
    const again = await decide(reply.id, "accept", { photoTemplateKey: "t-asset" });
    expect(codesOf(again)).toEqual(["already_decided"]);
    expect(codesOf(await decide(reply.id, "dismiss"))).toEqual(["already_decided"]);
    expect((await treatmentNow()).treatment.afterPhotos).toHaveLength(2);
  });

  it("makes a new condition check, with the condition staff choose", async () => {
    const reply = await sent(ids.check, "condition_check");
    expect(codesOf(await decide(reply.id, "accept"))).toEqual(["required"]);
    expect(codesOf(await decide(reply.id, "accept", { condition: "great" }))).toEqual([
      "invalid_condition",
    ]);
    expect((await decide(reply.id, "accept", { condition: "good" })).json.state).toBe("accepted");
    const list = await c.call("GET", `/api/records/${ids.quilt}/condition-checks`, "cataloger");
    expect(list.json.checks).toContainEqual(
      expect.objectContaining({
        checkedBy: words.name,
        condition: "good",
        note: words.recommendations,
      }),
    );
    expect(list.json.checks).toHaveLength(2);
  });

  it("makes a new assessment of one, and of a treatment already closed", async () => {
    const closed = await treatmentNow(ids.finished);
    for (const [id, kind] of [
      [ids.assessment, "assessment"],
      [ids.finished, "treatment"],
    ] as const) {
      const reply = await sent(id, kind);
      expect((await decide(reply.id, "accept")).json.state).toBe("accepted");
    }
    expect(await treatmentNow(ids.finished)).toEqual(closed);
    const list = await c.call("GET", `/api/report-shares?recordId=${ids.quilt}`, "cataloger");
    expect(list.json.reports.filter((r) => r.kind === "assessment")).toHaveLength(3);
  });

  describe("once, whoever tries and whatever stops it (S-1463)", () => {
    /** Runs `work` while what `stop` (triggers calling `invented_stop`) names fails. */
    const failing = async (stop: Sql, work: () => Promise<void>) => {
      await c.w.db.execute(sql`CREATE FUNCTION public.invented_stop() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'invented stop'; END $$`);
      await c.w.db.execute(stop);
      try {
        await work();
      } finally {
        await c.w.db.execute(sql`DROP FUNCTION public.invented_stop() CASCADE`);
      }
    };
    const noSecondFile = sql`CREATE TRIGGER invented_stop BEFORE INSERT ON public.stored_files
      FOR EACH ROW WHEN (NEW.original_name = 'two.jpg') EXECUTE FUNCTION public.invented_stop()`;
    const noDecision = sql`CREATE TRIGGER invented_stop BEFORE UPDATE ON public.report_share_replies
      FOR EACH ROW WHEN (NEW.state = 'accepted') EXECUTE FUNCTION public.invented_stop()`;
    const kept = async () => {
      const [n] = await c.w.db.rows<{ pictures: number; checks: number; assessments: number }>(sql`
        SELECT (SELECT count(*)::integer FROM public.records WHERE kind = 'digital_asset') AS pictures,
          (SELECT count(*)::integer FROM public.condition_checks) AS checks,
          (SELECT count(*)::integer FROM public.collection_assessments) AS assessments`);
      if (n === undefined) throw new Error("nothing counted");
      return n;
    };
    const body = { photoTemplateKey: "t-asset", condition: "fair" };

    it("two people at once add it once", async () => {
      const reply = await sent(ids.treatment, "treatment", [photo()]);
      const [before, had] = [await kept(), await treatmentNow()];
      const both = await Promise.all([
        decide(reply.id, "accept", body),
        decide(reply.id, "accept", body, "root"),
      ]);
      expect(both.filter((r) => r.status === 200)).toHaveLength(1);
      expect(["being_accepted", "already_decided"]).toContain(
        codesOf(both.find((r) => r.status !== 200) as never)[0],
      );
      expect((await kept()).pictures).toBe(before.pictures + 1);
      const { afterPhotos, recommendations } = (await treatmentNow()).treatment;
      expect(afterPhotos).toHaveLength((had.treatment.afterPhotos ?? []).length + 1);
      expect(recommendations?.length).toBeLessThan(
        (had.treatment.recommendations ?? "").length + 99,
      );
    });

    it("goes on from the photographs an interrupted try kept", async () => {
      const reply = await sent(ids.check, "condition_check", [
        photo("photo1", "one.jpg"),
        photo("photo2", "two.jpg"),
      ]);
      const before = await kept();
      await failing(noSecondFile, async () => {
        expect((await decide(reply.id, "accept", body)).status).toBeGreaterThanOrEqual(400);
      });
      expect(await kept()).toEqual({ ...before, pictures: before.pictures + 2 });
      expect((await decide(reply.id, "accept", body)).json.state).toBe("accepted");
      expect(await kept()).toEqual({
        ...before,
        pictures: before.pictures + 2,
        checks: before.checks + 1,
      });
      const bare = await c.w.db.rows(sql`
        SELECT 1 FROM public.records r WHERE r.kind = 'digital_asset' AND r.title LIKE '%(from %'
          AND NOT EXISTS (SELECT 1 FROM public.stored_files f WHERE f.record_id = r.id)`);
      expect(bare).toEqual([]);
    });

    it("isn't added again when only marking it accepted failed", async () => {
      for (const [id, kind] of [
        [ids.check, "condition_check"],
        [ids.assessment, "assessment"],
        [ids.treatment, "treatment"],
      ] as const) {
        const reply = await sent(id, kind, [photo()]);
        await failing(noDecision, async () => {
          expect((await decide(reply.id, "accept", body)).status).toBeGreaterThanOrEqual(400);
        });
        const [once, treated] = [await kept(), await treatmentNow()];
        expect((await decide(reply.id, "accept", body)).json.state).toBe("accepted");
        expect([await kept(), await treatmentNow()]).toEqual([once, treated]);
      }
      expect(await c.w.db.rows(sql`SELECT 1 FROM public.report_reply_acceptances`)).toEqual([]);
    });

    it("can't be dismissed while someone is adding it, and can after", async () => {
      const reply = await sent(ids.assessment, "assessment");
      await c.w.db.execute(sql`
        INSERT INTO public.report_reply_acceptances
          (organization_id, reply_id, claim, claimed_until, photo_ids, became_id)
        VALUES (${c.w.a}::uuid, ${reply.id}::uuid, gen_random_uuid(),
          clock_timestamp() + interval '5 minutes', '{}', gen_random_uuid())`);
      expect(codesOf(await decide(reply.id, "dismiss"))).toEqual(["being_accepted"]);
      expect(codesOf(await decide(reply.id, "accept", body))).toEqual(["being_accepted"]);
      expect((await replies()).find((r) => r.id === reply.id)?.state).toBe("waiting");
      await c.w.db.execute(sql`
        UPDATE public.report_reply_acceptances SET claimed_until = clock_timestamp()`);
      expect((await decide(reply.id, "dismiss")).status).toBe(200);
    });
  });

  it("keeps a dismissed one's words and lets its photographs go", async () => {
    const before = await treatmentNow();
    const reply = await sent(ids.treatment, "treatment", [photo()]);
    expect((await decide(reply.id, "dismiss", {}, "reader")).status).toBe(403);
    const done = await decide(reply.id, "dismiss");
    expect(done.json).toMatchObject({
      state: "dismissed",
      recommendations: words.recommendations,
      files: [],
    });
    expect((await c.call("GET", `/api/report-replies/${reply.id}/photos/1`, "root")).status).toBe(
      404,
    );
    expect(await treatmentNow()).toEqual(before);
  });
});
