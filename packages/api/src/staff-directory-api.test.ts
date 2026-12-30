// The people who sign in, for each other (S-3170, D-1500), over the staff
// API: everyone sees everyone who can sign in, never the address they sign in
// with or a contact kept for system managers; each changes their own and a
// system manager anyone's; a name changed is changed everywhere, and logged;
// photos; and another organization sees nothing. Everyone is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EMPTY_STAFF_PROFILE } from "@oculus/core/staff-profile";
import { sql } from "@oculus/db";
import type { DirectoryPerson, EditableStaffProfile, StaffDirectory } from "@oculus/service";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { actorOf, ok } from "./staff-api.fixtures.js";
import {
  codesOf,
  makeStaffCaller,
  type PersonName,
  type StaffCaller,
} from "./staff-caller.fixtures.js";

type J = StaffDirectory & EditableStaffProfile & { person: DirectoryPerson };
let c: StaffCaller<J>;
const path = (userId: string, rest = "") => `/api/staff-directory/${userId}${rest}`;

beforeAll(async () => {
  c = await makeStaffCaller<J>();
}, 120_000);
afterAll(async () => {
  await c.close();
});

const FIRST = { "if-none-match": "*" };
const from = (version: number) => ({ "if-match": `"v${String(version)}"` });
const profile = {
  ...EMPTY_STAFF_PROFILE,
  title: "Keeper of invented maps",
  subjects: ["Maps"],
  email: "desk@example.org",
  mobile: "555-0177",
};
const save = (as: PersonName, whose: string, body: unknown, headers: Record<string, string>) =>
  c.call("PUT", path(whose, "/profile"), as, body, headers);

describe("the directory", () => {
  it("lists everyone who can sign in here, with roles, and never their sign-in address", async () => {
    const all = await c.call("GET", "/api/staff-directory", "reader");
    expect(all.status).toBe(200);
    const ids = all.json.people.map((p) => p.userId);
    expect(ids).toEqual(
      expect.arrayContaining([c.w.manager, c.w.cataloger, c.w.reader, c.w.other]),
    );
    expect(ids).not.toContain(c.w.stranger);
    expect(all.json.people.find((p) => p.userId === c.w.cataloger)?.roles).toEqual([
      expect.objectContaining({ role: "cataloger", label: "Cataloger", siteId: c.w.a1 }),
    ]);
    const addresses = await c.w.db.rows<{ email: string }>(sql`SELECT email FROM public.users`);
    for (const { email } of addresses) expect(all.body).not.toContain(email);
  });

  it("leaves out an account that is turned off", async () => {
    await c.w.db.execute(
      sql`UPDATE public.users SET disabled_at = clock_timestamp() WHERE id = ${c.w.donor}::uuid`,
    );
    const all = await c.call("GET", "/api/staff-directory", "reader");
    expect(all.json.people.map((p) => p.userId)).not.toContain(c.w.donor);
    expect((await c.call("GET", path(c.w.donor), "reader")).status).toBe(404);
  });

  it("answers another organization's person, and nobody, alike", async () => {
    const nobody = "11111111-1111-4111-8111-111111111111";
    for (const id of [c.w.stranger, nobody, "nonsense"]) {
      for (const rest of ["", "/photo"]) {
        expect((await c.call("GET", path(id, rest), "reader")).status).toBe(404);
      }
    }
    expect((await c.call("GET", "/api/staff-directory", "stranger")).body).not.toContain(
      c.w.reader,
    );
  });
});

describe("a profile", () => {
  it("is each person's own: a kept contact is seen by system managers and its owner alone", async () => {
    const mine = await c.call("GET", path(c.w.cataloger, "/profile"), "cataloger");
    expect(mine.json).toMatchObject({ filled: false, version: 0 });
    const saved = await save(
      "cataloger",
      c.w.cataloger,
      { displayName: mine.json.displayName, profile },
      FIRST,
    );
    expect(saved.status).toBe(200);
    expect(saved.json).toMatchObject({ filled: true, version: 1, profile: { mobile: "555-0177" } });

    for (const as of ["reader", "manager"] as const) {
      const seen = await c.call("GET", path(c.w.cataloger), as);
      expect(seen.json.person.profile).toMatchObject({ email: "desk@example.org", mobile: "" });
      expect((await c.call("GET", "/api/staff-directory", as)).body).not.toContain("555-0177");
    }
    for (const as of ["root", "cataloger"] as const) {
      expect((await c.call("GET", path(c.w.cataloger), as)).body).toContain("555-0177");
    }
  });

  it("is changed by its owner and system managers, nobody else", async () => {
    const body = { displayName: "Someone Else", profile };
    for (const as of ["reader", "manager"] as const) {
      expect((await c.call("GET", path(c.w.cataloger, "/profile"), as)).status).toBe(403);
      expect((await save(as, c.w.cataloger, body, from(1))).status).toBe(403);
      expect((await c.call("PUT", path(c.w.cataloger, "/photo"), as, { photo: null })).status).toBe(
        403,
      );
    }
    expect((await save("stranger", c.w.cataloger, body, from(1))).status).toBe(403);
  });

  it("refuses an old version, a bad name and a bad address, saving nothing", async () => {
    expect(
      (await save("cataloger", c.w.cataloger, { displayName: "A", profile }, FIRST)).status,
    ).toBe(412);
    const bad = await save(
      "cataloger",
      c.w.cataloger,
      { displayName: "Ada\nInvented", profile: { ...profile, email: "nope" } },
      from(1),
    );
    expect(bad.status).toBe(422);
    expect(codesOf(bad)).toEqual(["invalid_name", "invalid_email"]);
    expect((await c.call("GET", path(c.w.cataloger, "/profile"), "root")).json.version).toBe(1);
  });

  it("changes the account's name everywhere, and the change log says who did it", async () => {
    const before = (await c.call("GET", path(c.w.cataloger), "root")).json.person.displayName;
    const renamed = await save(
      "root",
      c.w.cataloger,
      { displayName: " Ada Renamed ", profile },
      from(1),
    );
    expect(renamed.json.displayName).toBe("Ada Renamed");
    expect((await c.call("GET", path(c.w.cataloger), "reader")).json.person.displayName).toBe(
      "Ada Renamed",
    );
    // A page at a time, so its place in the log is one the next page starts from.
    const logOf = async (who: Parameters<typeof actorOf>[0]) => {
      const out: string[] = [];
      let after: string | undefined;
      for (;;) {
        const page = ok(
          await c.service.auditTrail(
            { organizationId: c.w.a, actor: actorOf(who) },
            { limit: 1, ...(after === undefined ? {} : { after }) },
          ),
        );
        for (const e of page.entries) {
          if (e.type === "staff_profile") {
            out.push(`${e.action} ${e.name} (${e.formerName}) by ${e.actor}`);
          }
        }
        if (page.next === null) return out.reverse();
        after = page.next;
      }
    };
    expect(await logOf(c.w.root)).toEqual([
      `changed Ada Renamed () by ${actorOf(c.w.cataloger)}`,
      `renamed Ada Renamed (${before}) by ${actorOf(c.w.root)}`,
      `changed Ada Renamed () by ${actorOf(c.w.root)}`,
    ]);
    // Only for those who see the whole organization's log.
    expect(await logOf(c.w.manager)).toEqual([]);
  });

  it("can be put off: asked once, nothing filled in, and nothing written is lost", async () => {
    const later = await save("reader", c.w.reader, { later: true }, FIRST);
    expect(later.json).toMatchObject({ filled: false, version: 1 });
    const after = await save("cataloger", c.w.cataloger, { later: true }, from(2));
    expect(after.json).toMatchObject({
      filled: true,
      version: 2,
      profile: { title: profile.title },
    });
  });
});

describe("a photo", () => {
  const photo = Buffer.from(makeJpeg(40, 40)).toString("base64");

  it("is shown to everyone who signs in, changes its mark, and is taken off", async () => {
    expect((await c.call("GET", path(c.w.reader, "/photo"), "cataloger")).status).toBe(404);
    const put = await c.call("PUT", path(c.w.reader, "/photo"), "reader", { photo });
    expect(put.status).toBe(200);
    expect(put.json.filled).toBe(true);
    const got = await c.call("GET", path(c.w.reader, "/photo"), "cataloger");
    expect(got.headers["content-type"]).toBe("image/jpeg");
    expect(Buffer.from(got.raw).toString("base64")).toBe(photo);
    const again = await c.call("PUT", path(c.w.reader, "/photo"), "root", { photo });
    expect(again.json.photo).not.toBe(put.json.photo);
    const off = await c.call("PUT", path(c.w.reader, "/photo"), "reader", { photo: null });
    expect(off.json.photo).toBeNull();
    expect((await c.call("GET", path(c.w.reader, "/photo"), "cataloger")).status).toBe(404);
  });

  it("is a small JPEG and nothing else", async () => {
    const svg = Buffer.from(`<svg onload="x()">${" ".repeat(200)}</svg>`).toString("base64");
    const large = Buffer.concat([Buffer.from(makeJpeg(40, 40)), Buffer.alloc(320 * 1024)]);
    for (const bad of [svg, "not base64!", 7, large.toString("base64")]) {
      const r = await c.call("PUT", path(c.w.reader, "/photo"), "reader", { photo: bad });
      expect(r.status).toBe(422);
      expect(codesOf(r)).toEqual(["invalid_photo"]);
    }
  });
});
