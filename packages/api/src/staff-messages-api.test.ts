// Messages between the people who sign in (S-3300, D-1501) over HTTP: one
// conversation for two people, a group for more; read by those in it and by
// nobody else, a system manager included; files added, sent once and only
// ever downloaded; the number on the icon; and the email, which waits, says
// who wrote and nothing else, once. Everyone here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@oculus/db";
import { renderStaffMessages, type StaffMessagesMailInput } from "./mail-messages.js";
import { sendStaffMessageMail } from "./staff-message-mail.js";
import { makeStaffCaller, type PersonName, type StaffCaller } from "./staff-caller.fixtures.js";

interface Answer {
  readonly id: string;
  readonly seq: number;
  readonly messages: { seq: number; author: string; body: string; files: { id: string }[] }[];
  readonly conversation: { name: string; unread: number; open: boolean; people: object[] };
  readonly conversations: { id: string; name: string; unread: number; last: { body: string } }[];
  readonly mail: { messages: boolean };
  readonly issues: { code: string }[];
}
let c: StaffCaller<Answer & number>;
const MESSAGES = "/api/staff-messages";

beforeAll(async () => {
  c = await makeStaffCaller<Answer & number>();
}, 120_000);
afterAll(async () => {
  await c.close();
});

const write = async (as: PersonName, to: readonly string[], body: string, more: object = {}) => {
  const got = await c.call("POST", MESSAGES, as, { to, body, ...more });
  expect(got.status, got.body).toBe(201);
  return got.json.id;
};
const codes = (reply: { json: Answer }) => reply.json.issues.map((i) => i.code);

describe("a conversation", () => {
  it("is one for two people, whoever writes first, and read by them alone", async () => {
    const id = await write("cataloger", [c.w.reader], "Is this the depot?");
    expect(await write("reader", [c.w.cataloger], "Yes.\nThe old one.")).toBe(id);
    const read = await c.call("GET", `${MESSAGES}/${id}`, "cataloger");
    expect(read.json.messages.map((m) => [m.author, m.body])).toEqual([
      [c.w.cataloger, "Is this the depot?"],
      [c.w.reader, "Yes.\nThe old one."],
    ]);
    expect(read.json.conversation).toMatchObject({ unread: 1, open: true });
    for (const other of ["root", "manager", "stranger"] as const) {
      expect((await c.call("GET", `${MESSAGES}/${id}`, other)).status).toBe(404);
      expect((await c.call("POST", `${MESSAGES}/${id}`, other, { body: "x" })).status).toBe(404);
      expect((await c.call("GET", MESSAGES, other)).json.conversations).toEqual([]);
    }
  });

  it("counts what isn't read, until it is, and never back", async () => {
    const id = await write("cataloger", [c.w.reader], "One more");
    const waiting = () =>
      c.service.unreadStaffMessages({ organizationId: c.w.a, actor: `user:${c.w.reader}` });
    expect(await waiting()).toEqual({ ok: true, value: 1 });
    const read = await c.call("GET", `${MESSAGES}/${id}`, "reader");
    const through = read.json.messages.at(-1)?.seq;
    expect((await c.call("PUT", `${MESSAGES}/${id}/read`, "reader", { through })).status).toBe(200);
    await c.call("PUT", `${MESSAGES}/${id}/read`, "reader", { through: 1 });
    expect(await waiting()).toEqual({ ok: true, value: 0 });
  });

  it("is a new group for several, with a name, and found by name or words", async () => {
    const id = await write("manager", [c.w.reader, c.w.cataloger], "Who can pull boxes?", {
      name: "Exhibit helpers",
    });
    expect(await write("manager", [c.w.reader, c.w.cataloger], "Another")).not.toBe(id);
    const found = async (find: string) =>
      (await c.call("GET", `${MESSAGES}?find=${encodeURIComponent(find)}`, "reader")).json
        .conversations;
    expect((await found("exhibit")).map((x) => x.id)).toEqual([id]);
    expect((await found("PULL boxes")).map((x) => x.id)).toEqual([id]);
    expect(await found("100%")).toEqual([]);
    expect((await c.call("GET", `${MESSAGES}/${id}`, "root")).status).toBe(404);
  });

  it("is refused to nobody, oneself, a stranger, or with nothing to say", async () => {
    const post = (body: object) => c.call("POST", MESSAGES, "cataloger", body);
    expect(codes(await post({ to: [], body: "x" }))).toEqual(["nobody"]);
    expect(codes(await post({ to: [c.w.cataloger], body: "x" }))).toEqual(["nobody"]);
    expect(codes(await post({ to: [c.w.stranger], body: "x" }))).toEqual(["unknown_person"]);
    expect(codes(await post({ to: [c.w.reader], body: "  " }))).toEqual(["empty"]);
    expect(codes(await post({ to: [c.w.reader], body: "x", as: 1 }))).toEqual(["invalid_request"]);
  });
});

describe("a file", () => {
  const add = (as: PersonName, name = "invented letter.html", bytes = "<b>hello</b>") =>
    c.call("POST", "/api/staff-files", as, bytes, {
      "content-type": "application/octet-stream",
      "x-oculus-file-name": encodeURIComponent(name),
    });

  it("is sent once, by who added it, and downloaded by those it was sent to", async () => {
    const added = await add("cataloger");
    expect(added.status, added.body).toBe(201);
    const file = added.json.id;
    const get = (as: PersonName) => c.call("GET", `/api/staff-files/${file}`, as);
    expect((await get("reader")).status).toBe(404);
    const by = await c.call("POST", MESSAGES, "manager", {
      to: [c.w.reader],
      body: "",
      files: [file],
    });
    expect(codes(by)).toEqual(["unknown_file"]);
    const id = await write("cataloger", [c.w.reader], "", { files: [file] });
    const read = await c.call("GET", `${MESSAGES}/${id}`, "reader");
    expect(read.json.messages.at(-1)?.files).toEqual([
      { id: file, name: "invented letter.html", size: 12 },
    ]);
    const got = await get("reader");
    expect(got.body).toBe("<b>hello</b>");
    // Never shown in the browser, whatever it is.
    expect(got.headers["content-type"]).toBe("application/octet-stream");
    expect(String(got.headers["content-disposition"])).toMatch(/^attachment/);
    expect((await get("root")).status).toBe(404);
    const again = await c.call("POST", `${MESSAGES}/${id}`, "cataloger", {
      body: "x",
      files: [file],
    });
    expect(codes(again)).toEqual(["unknown_file"]);
  });

  it("is refused when empty, too large, or when too many wait", async () => {
    expect((await add("manager", "a.txt", "")).status).toBe(400);
    expect((await add("manager", "a.txt", "x".repeat(5 * 1024 * 1024 + 1))).status).toBe(413);
    for (let i = 0; i < 20; i += 1) expect((await add("manager")).status).toBe(201);
    expect(codes(await add("manager"))).toEqual(["too_many"]);
    await c.w.db.execute(sql`UPDATE public.staff_files SET added_at = added_at - interval '2 days'
      WHERE added_by = ${c.w.manager}::uuid`);
    expect((await add("manager")).status).toBe(201);
  });
});

describe("the email", () => {
  const run = async (waitSeconds: number) => {
    const mails: StaffMessagesMailInput[] = [];
    await sendStaffMessageMail({
      db: c.w.db,
      waitSeconds,
      deliver: (m) => {
        mails.push(m);
        return Promise.resolve();
      },
      log: () => undefined,
    });
    return mails;
  };

  it("waits, says who wrote, once, and stops when it is turned off", async () => {
    await run(0);
    const id = await write("cataloger", [c.w.manager], "Secret invented words");
    expect(await run(300)).toEqual([]);
    const [mail, ...rest] = await run(0);
    expect(rest).toEqual([]);
    expect(mail).toMatchObject({ count: 1 });
    expect(mail?.from).toHaveLength(1);
    expect(await run(0)).toEqual([]);
    await c.call("POST", `${MESSAGES}/${id}`, "cataloger", { body: "Again" });
    expect(await run(0)).toHaveLength(1);
    const off = await c.call("PUT", "/api/staff-mail", "manager", { messages: false });
    expect(off.json).toEqual({ messages: false, tickets: true });
    expect((await c.call("GET", MESSAGES, "manager")).json.mail).toEqual({
      messages: false,
      tickets: true,
    });
    await c.call("POST", `${MESSAGES}/${id}`, "cataloger", { body: "And again" });
    expect(await run(0)).toEqual([]);
  });

  it("names a few of those who wrote and links to the messages", () => {
    const mail = renderStaffMessages(
      { email: "reader@example.org", from: ["A", "B", "C", "D", "E", "F", "G"], count: 9 },
      "https://admin.example",
    );
    expect(mail.subject).toBe("You have 9 new messages in Oculus");
    expect(mail.text).toContain("A, B, C, D, E and 2 more wrote to you in Oculus: 9 messages.");
    expect(mail.text).toContain("https://admin.example/messages");
  });
});
