// Storage, containers and moves over the staff API (T-133b, D-290): a
// cataloger makes rooms, boxes and container profiles with the session's
// CSRF token and the version read; readers read and scan; a box's contents
// list only records the person may see; another organization's location,
// profile and barcode answer the same 404 as missing ones. Every person,
// place and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { createService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";
const MISSING = "3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const ids: Record<string, string> = {};
const at = (name: string): string => {
  const value = ids[name];
  if (value === undefined) throw new Error(`${name} isn't made yet`);
  return value;
};

interface Reply {
  status: number;
  headers: Record<string, unknown>;
  json: Record<string, unknown>;
}

async function send(
  path: string,
  s: {
    as?: string;
    method?: "GET" | "POST" | "PUT";
    body?: unknown;
    csrf?: boolean;
    headers?: Record<string, string>;
  } = {},
): Promise<Reply> {
  const method = s.method ?? "GET";
  const token = s.as === undefined ? undefined : tokens[s.as];
  const headers: Record<string, string> = { origin: ORIGIN, host: "localhost", ...s.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((s.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  const r = await app.inject({
    method,
    url: path,
    headers,
    ...(s.body === undefined ? {} : { payload: s.body as Record<string, unknown> }),
  });
  let json: Record<string, unknown> = {};
  try {
    json = r.json<Record<string, unknown>>();
  } catch {
    // An empty reply.
  }
  return { status: r.statusCode, headers: r.headers, json };
}

beforeAll(async () => {
  w = await makeWorld();
  const service = createService(w.db);
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service,
      log: () => undefined,
      toolSetting: { publicOrigin: () => "https://archive.example.org" },
      rateLimits: { write: 10_000, read: 10_000, ead: 10_000 },
    }),
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["cataloger", w.cataloger, w.a],
    ["reader", w.reader, w.a],
    ["other", w.other, w.a],
    ["donor", w.donor, w.a],
    ["bRoot", w.root, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  ids.letters = (await makeObject(w, w.a, w.a1, "Invented letters")).id;
  ids.far = (await makeObject(w, w.a, w.a2, "An invented far-site clock")).id;
  ids.bRoom = ok(
    await w.service.saveStorageLocation(
      { organizationId: w.b, actor: actorOf(w.root) },
      null,
      { kind: "storage", name: "Invented B room", level: 0 },
      { expectedVersion: 0 },
    ),
  ).location.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("storage over the staff API (T-133b)", () => {
  it("makes a room, a profile and a barcoded box, and finds the box by scanning", async () => {
    const room = await send("/api/storage/locations", {
      as: "cataloger",
      method: "POST",
      body: { location: { kind: "storage", name: "Invented Archive Room", level: 0 } },
    });
    expect(room.status, JSON.stringify(room.json)).toBe(201);
    expect(room.headers.etag).toBe('"v1"');
    ids.room = (room.json.location as { id: string }).id;

    const profile = await send("/api/storage/profiles", {
      as: "cataloger",
      method: "POST",
      body: {
        profile: { name: "Invented carton", width: 15, height: 10, depth: 12, unit: "in" },
      },
    });
    expect(profile.status, JSON.stringify(profile.json)).toBe(201);
    ids.profile = (profile.json.profile as { id: string }).id;

    const box = await send("/api/storage/locations", {
      as: "cataloger",
      method: "POST",
      body: {
        location: {
          kind: "storage",
          name: "Box 12",
          level: 2,
          parentId: ids.room,
          container: true,
          containerType: "Box",
          indicator: "12",
          barcode: "INV-12",
          profileId: ids.profile,
        },
      },
    });
    expect(box.status, JSON.stringify(box.json)).toBe(201);
    ids.box = (box.json.location as { id: string }).id;

    const scan = await send("/api/storage/barcodes/inv-12", { as: "reader" });
    expect(scan.status).toBe(200);
    expect((scan.json.location as { id: string }).id).toBe(ids.box);
    expect(scan.json.label).toBe("Invented Archive Room › Box 12");

    const all = await send("/api/storage", { as: "reader" });
    expect(all.status).toBe(200);
    expect((all.json.profiles as unknown[]).length).toBe(1);
    expect((all.json.locations as unknown[]).length).toBe(2);
  });

  it("refuses a taken barcode and a profile that isn't there as problems with the location", async () => {
    const twin = await send("/api/storage/locations", {
      as: "cataloger",
      method: "POST",
      body: {
        location: {
          kind: "storage",
          name: "Box 13",
          level: 2,
          parentId: ids.room,
          container: true,
          barcode: "Inv-12",
        },
      },
    });
    expect(twin.status).toBe(422);
    expect(JSON.stringify(twin.json)).toContain("duplicate_barcode");
    const noProfile = await send("/api/storage/locations", {
      as: "cataloger",
      method: "POST",
      body: {
        location: {
          kind: "storage",
          name: "Box 14",
          level: 2,
          parentId: ids.room,
          container: true,
          profileId: MISSING,
        },
      },
    });
    expect(noProfile.status).toBe(422);
    expect(JSON.stringify(noProfile.json)).toContain("unknown_profile");
  });

  it("keeps changes to people who may make them, with the version read", async () => {
    for (const who of ["reader", "donor"]) {
      const r = await send("/api/storage/profiles", {
        as: who,
        method: "POST",
        body: { profile: { name: "Invented x", width: 1, height: 1, depth: 1, unit: "cm" } },
      });
      expect(r.status).toBe(403);
    }
    const noCsrf = await send("/api/storage/locations", {
      as: "cataloger",
      method: "POST",
      csrf: false,
      body: { location: { kind: "storage", name: "Invented Room 9", level: 0 } },
    });
    expect(noCsrf.status).toBe(403);
    const box = {
      kind: "storage",
      name: "Box 12",
      level: 2,
      parentId: ids.room,
      container: true,
      containerType: "Box",
      indicator: "12",
      barcode: "INV-12",
      profileId: ids.profile,
    };
    const noVersion = await send(`/api/storage/locations/${at("box")}`, {
      as: "cataloger",
      method: "PUT",
      body: { location: box },
    });
    expect(noVersion.status).toBe(428);
    const renamed = await send(`/api/storage/locations/${at("box")}`, {
      as: "cataloger",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: { location: { ...box, name: "Box 12A" } },
    });
    expect(renamed.status, JSON.stringify(renamed.json)).toBe(200);
    expect(renamed.headers.etag).toBe('"v2"');
    const stale = await send(`/api/storage/locations/${at("box")}`, {
      as: "cataloger",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: { location: box },
    });
    expect(stale.status).toBe(412);
    // Levels: system managers only, If-None-Match the first time.
    const levels = { levels: ["Room", "Shelf", "Box", "Folder"] };
    const byCataloger = await send("/api/storage/levels", {
      as: "cataloger",
      method: "PUT",
      headers: { "if-none-match": "*" },
      body: levels,
    });
    expect(byCataloger.status).toBe(403);
    const first = await send("/api/storage/levels", {
      as: "root",
      method: "PUT",
      headers: { "if-none-match": "*" },
      body: levels,
    });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.headers.etag).toBe('"v1"');
  });

  it("moves a record into its folder in the box and lists the box's contents to those who may see", async () => {
    const move = await send("/api/storage/moves", {
      as: "cataloger",
      method: "POST",
      body: {
        move: {
          recordId: ids.letters,
          locationId: ids.box,
          position: "Folder 3",
          movedOn: "2026-12-01",
          reason: "placement",
        },
      },
    });
    expect(move.status, JSON.stringify(move.json)).toBe(201);
    // Another site's clock can't go in it, even by a system manager (S-3540).
    const far = await send("/api/storage/moves", {
      as: "root",
      method: "POST",
      body: {
        move: {
          recordId: ids.far,
          locationId: ids.box,
          movedOn: "2026-12-01",
          reason: "placement",
        },
      },
    });
    expect(far.status, JSON.stringify(far.json)).toBe(422);
    expect(JSON.stringify(far.json)).toContain("other_site");
    const where = await send(`/api/records/${at("letters")}/storage`, { as: "reader" });
    expect(where.status).toBe(200);
    expect((where.json.whereabouts as { position: string }).position).toBe("Folder 3");

    const seen = await send(`/api/storage/locations/${at("box")}/contents`, { as: "reader" });
    expect(seen.status).toBe(200);
    expect(seen.json.records).toEqual([
      {
        recordId: ids.letters,
        locationId: ids.box,
        position: "Folder 3",
        title: "Invented letters",
        siteId: w.a1,
      },
    ]);
    const byRoot = await send(`/api/storage/locations/${at("room")}/contents?within=true`, {
      as: "root",
    });
    expect((byRoot.json.records as unknown[]).length).toBe(1);
    expect(
      (await send(`/api/storage/locations/${at("box")}/contents?within=maybe`, { as: "reader" }))
        .status,
    ).toBe(400);
  });

  it("answers another organization's location, profile and barcode like missing ones", async () => {
    for (const path of [
      `/api/storage/locations/${at("bRoom")}/contents`,
      `/api/storage/locations/${MISSING}/contents`,
      "/api/storage/barcodes/INV-12",
      "/api/storage/barcodes/NOPE-1",
    ]) {
      const r = await send(path, { as: path.includes("INV") ? "bRoot" : "reader" });
      expect(r.status, path).toBe(404);
      expect(r.json).toEqual({ error: "not_found" });
    }
    const theirs = await send(`/api/storage/profiles/${at("profile")}`, {
      as: "bRoot",
      method: "PUT",
      headers: { "if-match": '"v1"' },
      body: { profile: { name: "Taken", width: 1, height: 1, depth: 1, unit: "in" } },
    });
    expect(theirs.status).toBe(404);
    const unsigned = await send("/api/storage");
    expect(unsigned.status).toBe(401);
  });

  it("prints box and item labels as a PDF for people who may see them (T-133d)", async () => {
    const labels = { stock: "avery-5160", start: 1, locationIds: [at("box")], recordIds: [] };
    const sheet = await send("/api/storage/labels", {
      as: "reader",
      method: "POST",
      body: { labels: { ...labels, recordIds: [at("letters")] } },
    });
    expect(sheet.status).toBe(200);
    // An attachment, sent as bytes to save (file-replies.ts), named as a PDF.
    expect(String(sheet.headers["content-disposition"])).toContain("attachment");
    expect(String(sheet.headers["content-disposition"])).toContain("labels.pdf");
    // A QR code on item labels (T-166): the same labels, a larger sheet, nothing else changes.
    const withQr = await send("/api/storage/labels", {
      as: "reader",
      method: "POST",
      body: { labels: { ...labels, recordIds: [at("letters")], qr: true } },
    });
    expect(withQr.status).toBe(200);
    expect(Number(withQr.headers["content-length"])).toBeGreaterThan(
      Number(sheet.headers["content-length"]),
    );
    const badQr = await send("/api/storage/labels", {
      as: "reader",
      method: "POST",
      body: { labels: { ...labels, qr: "yes" } },
    });
    expect(badQr.status).toBe(422);
    // Exhibit labels and object tags (T-166): the same records, another layout.
    for (const layout of ["exhibit", "tag"]) {
      const printed = await send("/api/storage/labels", {
        as: "reader",
        method: "POST",
        body: {
          labels: {
            ...labels,
            locationIds: [],
            recordIds: [at("letters")],
            layout,
            qr: true,
            creditLine: true,
          },
        },
      });
      expect([layout, printed.status]).toEqual([layout, 200]);
    }
    for (const bad of [{ layout: "poster" }, { creditLine: "yes" }]) {
      const refusedLayout = await send("/api/storage/labels", {
        as: "reader",
        method: "POST",
        body: { labels: { ...labels, recordIds: [at("letters")], ...bad } },
      });
      expect([bad, refusedLayout.status]).toEqual([bad, 422]);
    }
    // The far site's clock is out of the reader's sight: like a missing record.
    const far = await send("/api/storage/labels", {
      as: "reader",
      method: "POST",
      body: { labels: { ...labels, recordIds: [at("far")] } },
    });
    expect(far.status).toBe(404);
    // Another organization's people can't print this one's boxes.
    const theirs = await send("/api/storage/labels", {
      as: "bRoot",
      method: "POST",
      body: { labels },
    });
    expect(theirs.status).toBe(404);
    const noCsrf = await send("/api/storage/labels", {
      as: "reader",
      method: "POST",
      csrf: false,
      body: { labels },
    });
    expect(noCsrf.status).toBe(403);
    const extra = await send("/api/storage/labels", {
      as: "reader",
      method: "POST",
      body: { labels, more: true },
    });
    expect(extra.status).toBe(422);
    const badStock = await send("/api/storage/labels", {
      as: "reader",
      method: "POST",
      body: { labels: { ...labels, stock: "nope" } },
    });
    expect(badStock.status).toBe(422);
    expect((await send("/api/storage/labels", { method: "POST", body: { labels } })).status).toBe(
      401,
    );
  });

  it("changes boxes in one batch and merges one into another (T-133f1)", async () => {
    const second = await send("/api/storage/locations", {
      as: "cataloger",
      method: "POST",
      body: {
        location: {
          kind: "storage",
          name: "Box 20",
          level: 2,
          parentId: at("room"),
          container: true,
        },
      },
    });
    expect(second.status).toBe(201);
    const box20 = (second.json.location as { id: string }).id;
    const batch = await send("/api/storage/location-changes", {
      as: "cataloger",
      method: "POST",
      body: {
        changes: [
          {
            locationId: box20,
            expectedVersion: 1,
            location: {
              kind: "storage",
              name: "Box 20",
              level: 2,
              parentId: at("room"),
              container: true,
              profileId: at("profile"),
            },
          },
        ],
      },
    });
    expect(batch.status, JSON.stringify(batch.json)).toBe(200);
    expect((batch.json.locations as { version: number }[])[0]?.version).toBe(2);
    const merged = await send("/api/storage/merges", {
      as: "root",
      method: "POST",
      body: { merge: { from: at("box"), into: box20, movedOn: "2026-12-02" } },
    });
    expect(merged.status, JSON.stringify(merged.json)).toBe(200);
    expect(merged.json).toEqual({ moved: 1, rehoused: 0 });
    const theirs = await send("/api/storage/merges", {
      as: "bRoot",
      method: "POST",
      body: { merge: { from: at("box"), into: box20, movedOn: "2026-12-02" } },
    });
    expect(theirs.status).toBe(404);
  });
});
