// The operator's JHOVE on preservation copies (S-538, D-774): each new TIFF
// is checked once, its verdict and profile go in its history as a PREMIS
// validation event shown with the original's, one JHOVE calls not valid goes
// on the Problems list, and a JHOVE that fails is no problem of the copy's:
// it is tried again later. JHOVE is a stand-in here, answering as JHOVE 1.28
// does; the real one runs where `OCULUS_JHOVE` names it. Every image and
// name is invented.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RecordId } from "@oculus/core";
import { sql } from "@oculus/db";
import { fileHistory } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { runOperatorTool } from "@oculus/service/operator-tool";
import { premisSchemaProblems } from "../../core/src/premis.schema.fixtures.js";
import { COPY_FIXTURES } from "../../service/src/preservation-images.fixtures.js";
import { actorOf } from "../../service/src/people.fixtures.js";
import {
  jhoveCommand,
  readJhoveAnswer,
  validateWaitingCopies,
  type CopyValidationOptions,
  type CopyValidationProblem,
} from "./copy-validation-pass.js";
import { identifyWaitingFormats } from "./format-pass.js";
import { bugReportLink } from "./problems.js";
import { INC, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";

/** JHOVE 1.28's answer for a TIFF, as far as Oculus reads it. */
function jhove(status: string, profiles: readonly string[] = [], errors: readonly string[] = []) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<jhove xmlns="http://schema.openpreservation.org/ois/xml/ns/jhove" name="Jhove" release="1.28.0" date="2023-07-15">
 <date>2026-12-23T11:39:39-06:00</date>
 <repInfo uri="/tmp/x/copy.tif">
  <reportingModule release="1.9.4" date="2023-03-16">TIFF-hul</reportingModule>
  <format>TIFF</format>
  <status>${status}</status>
  <messages>
   <message severity="info" id="TIFF-HUL-1">Only a note</message>
   ${errors.map((e) => `<message severity="error" id="TIFF-HUL-2">${e}</message>`).join("\n   ")}
  </messages>
  <profiles>${profiles.map((p) => `<profile>${p}</profile>`).join("")}</profiles>
 </repInfo>
</jhove>
`;
}
const VALID = jhove("Well-Formed and valid", ["Baseline RGB (Class R)"]);

describe("readJhoveAnswer (S-538)", () => {
  it("reads the verdict, the profile, JHOVE's version and its errors", () => {
    expect(readJhoveAnswer(VALID)).toEqual({
      verdict: "valid",
      validator: "jhove 1.28.0",
      note: "JHOVE's TIFF module: Well-Formed and valid. Profile: Baseline RGB (Class R).",
    });
    expect(
      readJhoveAnswer(jhove("Well-Formed, but not valid", [], ["Bad tag: 270", "Two &lt;b&gt;"])),
    ).toEqual({
      verdict: "not_valid",
      validator: "jhove 1.28.0",
      note: "JHOVE's TIFF module: Well-Formed, but not valid. No profile named. Errors: Bad tag: 270; Two <b>.",
    });
    expect(readJhoveAnswer(jhove("Not well-formed"))?.verdict).toBe("not_well_formed");
    const many = Array.from({ length: 200 }, (_, i) => `error ${String(i)} ${"x".repeat(200)}`);
    expect(readJhoveAnswer(jhove("Not well-formed", [], many))?.note.length).toBe(500);
  });

  it("reads nothing into any other answer", () => {
    for (const other of [
      "",
      "Jhove (Rel. 1.28.0)",
      "<jhove/>",
      "<other/>",
      jhove("Unknown"),
      '<!DOCTYPE jhove [<!ENTITY a "b">]><jhove/>',
    ]) {
      expect(readJhoveAnswer(other)).toBeUndefined();
    }
  });

  it("takes the command only by its full path", () => {
    expect(jhoveCommand({})).toBeUndefined();
    expect(jhoveCommand({ OCULUS_JHOVE: "off" })).toBeUndefined();
    expect(jhoveCommand({ OCULUS_JHOVE: "jhove" })).toBeUndefined();
    expect(jhoveCommand({ OCULUS_JHOVE: " /opt/jhove/jhove " })).toBe("/opt/jhove/jhove");
  });
});

describe("the check of preservation copies (S-538)", () => {
  let w: World;
  let dir: string;
  let store: FileStore;
  let service: RecordService;
  let asset: RecordId;
  const problems: CopyValidationProblem[] = [];
  const ENV = { OCULUS_JHOVE: "/opt/invented/jhove" };
  const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
  const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root) });
  const image = (name: string) =>
    Buffer.from(COPY_FIXTURES.find((f) => f.name === name)?.base64 ?? "", "base64");
  const pass = (options: Partial<CopyValidationOptions> = {}) =>
    validateWaitingCopies({
      db: w.db,
      store,
      env: ENV,
      budgetMs: 120_000,
      report: (p) => problems.push(p),
      ...options,
    });
  const says =
    (xml: string, seen: string[][] = []): typeof runOperatorTool =>
    (command, args) => {
      seen.push([command, ...args]);
      // A TIFF in a private folder, under a name of its own.
      expect(readFileSync(args.at(-1) ?? "").subarray(0, 4)).toEqual(Buffer.from("II*\0"));
      return Promise.resolve(xml);
    };

  /** Attached, identified, and its preservation TIFF made; the file's ID. */
  async function copied(name: string): Promise<string> {
    const body = image(name);
    const received = await store.receive(
      w.a,
      (async function* () {
        await Promise.resolve();
        yield body;
      })(),
    );
    if (!received.ok) throw new Error(received.code);
    const rows = await w.db.rows<{ version: number }>(
      sql`SELECT version FROM public.records WHERE id = ${asset}::uuid`,
    );
    const done = await service.attachFile(ctx(), asset, received.file, {
      name,
      expectedVersion: rows[0]?.version ?? 1,
    });
    if (!done.ok) throw new Error(JSON.stringify(done.issues));
    await identifyWaitingFormats({ db: w.db, store, env: {}, budgetMs: 60_000 });
    expect((await service.makePreservationCopies({ budgetMs: 60_000 })).made).toBe(1);
    const found = await w.db.rows<{ id: string }>(
      sql`SELECT id::text AS id FROM public.stored_files WHERE sha256 = ${sha(body)}`,
    );
    return found[0]?.id ?? "";
  }
  const validations = async (fileId: string) =>
    (await fileHistory(w.db, w.a, asset, fileId))?.events.filter((e) => e.type === "validation") ??
    [];

  beforeAll(async () => {
    w = await makeWorld();
    dir = mkdtempSync(join(tmpdir(), "oculus-validate-"));
    store = await openFileStore({ dir });
    service = createService(w.db, { files: store });
    expect(await service.bindFileStore()).toEqual({ ok: true });
    asset = (await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      mediaType: "image/bmp",
      templateKey: "t-asset",
      fields: { rights: { uri: INC } },
      title: "An invented scan",
    })) as RecordId;
  }, 120_000);

  afterAll(async () => {
    await w.db.close();
    await w.testDb.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("does nothing without JHOVE, and checks what was made before once it is there", async () => {
    const file = await copied("rle8.bmp");
    expect(await pass({ env: {} })).toEqual({ valid: 0, notValid: 0, notChecked: 0 });
    const seen: string[][] = [];
    expect(await pass({ run: says(VALID, seen) })).toEqual({
      valid: 1,
      notValid: 0,
      notChecked: 0,
    });
    expect(seen).toEqual([
      ["/opt/invented/jhove", "-m", "TIFF-hul", "-h", "xml", expect.stringMatching(/copy\.tif$/)],
    ]);
    const history = await fileHistory(w.db, w.a, asset, file);
    expect(await validations(file)).toMatchObject([
      {
        outcome: "success",
        agent: "jhove 1.28.0",
        relatedSha256: history?.preservationCopy?.sha256,
        note: "JHOVE's TIFF module: Well-Formed and valid. Profile: Baseline RGB (Class R).",
      },
    ]);
    // Once, whatever comes after; and no private copy is left.
    expect((await pass({ run: says(VALID, seen) })).valid).toBe(0);
    expect(seen).toHaveLength(1);
    expect(readdirSync(tmpdir()).filter((n) => n.startsWith("oculus-jhove-"))).toEqual([]);
    expect(problems).toEqual([]);
    const premis = await service.fileHistoryPremis(ctx(), asset, file);
    if (!premis.ok) throw new Error("no PREMIS");
    expect(premis.value.xml).toContain("<eventType>validation</eventType>");
    expect(await premisSchemaProblems([premis.value.xml])).toEqual([]);
  });

  it("puts a copy JHOVE calls not valid on the Problems list, naming no file", async () => {
    const file = await copied("pal4.bmp");
    const bad = jhove("Well-Formed, but not valid", [], ["Bad tag"]);
    expect(await pass({ run: says(bad) })).toMatchObject({ notValid: 1 });
    expect(await validations(file)).toMatchObject([{ outcome: "failure" }]);
    expect(problems).toEqual([
      {
        source: "check",
        place: `preservation copy: not valid: ${w.a}`,
        errorName: "failed",
        errorCode: "preservation_copy_not_valid",
      },
    ]);
    const link = bugReportLink({
      ...problems[0],
      frames: [],
      occurrences: 1,
      oculusVersion: null,
      firstSeen: "now",
      lastSeen: "now",
    } as never);
    expect(link.body).toContain("The original is unharmed.");
    const report = await service.formatReport(ctx());
    expect(report.ok && report.value.copies).toMatchObject({ validated: 2, notValid: 1 });
    // The copy stays.
    expect((await fileHistory(w.db, w.a, asset, file))?.preservationCopy).not.toBeNull();
  });

  it("tries again later when JHOVE gives no verdict, saying nothing against the copy", async () => {
    const file = await copied("pil24.bmp");
    const before = problems.length;
    expect(await pass({ run: () => Promise.reject(new Error("invented failure")) })).toEqual({
      valid: 0,
      notValid: 0,
      notChecked: 1,
    });
    // Not before its time.
    expect(await pass({ run: says(VALID) })).toMatchObject({ valid: 0, notChecked: 0 });
    expect(await validations(file)).toEqual([]);
    expect(problems).toHaveLength(before);
    await w.db.execute(sql`
      UPDATE public.preservation_copy_validations SET retry_at = clock_timestamp()
      WHERE verdict = 'not_checked'`);
    // Closing in the middle says nothing either.
    const stop = new AbortController();
    await pass({
      signal: stop.signal,
      run: () => {
        stop.abort();
        return Promise.reject(new Error("killed"));
      },
    });
    expect(await pass({ run: says(VALID) })).toMatchObject({ valid: 1 });
    expect(await validations(file)).toHaveLength(1);
  });

  it("lets the others have their turn when one copy is slower than a run (S-1881)", async () => {
    await copied("rgb565.bmp");
    let time = 0;
    const stop = new AbortController();
    const done = await pass({
      signal: stop.signal,
      now: () => time,
      run: () => {
        time += 30_000;
        stop.abort();
        return Promise.reject(new Error("killed"));
      },
    });
    expect(done).toMatchObject({ notChecked: 1 });
    // Not first again in the next run.
    expect(await pass({ run: says(VALID) })).toEqual({ valid: 0, notValid: 0, notChecked: 0 });
    await w.db.execute(sql`
      UPDATE public.preservation_copy_validations SET retry_at = clock_timestamp()
      WHERE verdict = 'not_checked'`);
    // With no room for a private copy, the pass goes on and the copy waits.
    expect(
      await pass({ tempRoot: join(dir, "not-there"), run: () => Promise.reject(new Error("no")) }),
    ).toMatchObject({ notChecked: 1 });
    await w.db.execute(sql`
      DELETE FROM public.preservation_copies WHERE source_sha256 = ${sha(image("rgb565.bmp"))}`);
  });

  it("drops a verdict with its copy", async () => {
    await w.db.execute(sql`
      DELETE FROM public.preservation_copies WHERE source_sha256 = ${sha(image("pil24.bmp"))}`);
    await pass({ run: says(VALID) });
    const left = await w.db.rows<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM public.preservation_copy_validations`,
    );
    expect(left).toEqual([{ n: "2" }]);
  });

  const real = process.env.OCULUS_JHOVE?.trim() ?? "";
  // The operator's own JHOVE (D-113): never bundled, so the gate runs without it.
  it.runIf(real !== "")("finds the real copies valid, when JHOVE is installed", async () => {
    await w.db.execute(sql`DELETE FROM public.preservation_copy_validations`);
    const found = await pass({ env: { ...process.env, OCULUS_JHOVE: real } });
    expect(found).toMatchObject({ notValid: 0, notChecked: 0 });
    expect(found.valid).toBeGreaterThan(0);
  });
});
