// Tickets (S-3310, D-1502) over HTTP: who reads one and how much of it, who
// may answer, join, change or write a note; the ones like it; what the bell
// and the email say, and don't. Everyone here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OpenedTicket } from "@oculus/service";
import { renderStaffTickets, type StaffTicketsMailInput } from "./mail-messages.js";
import { sendStaffMessageMail } from "./staff-message-mail.js";
import { makeStaffCaller, type PersonName, type StaffCaller } from "./staff-caller.fixtures.js";

type Answer = OpenedTicket & {
  readonly number: number;
  readonly id: string;
  readonly tickets: { number: number; title: string; state: string }[];
  readonly notifications: { kind: string; link: string; count?: number; name?: string }[];
  readonly issues: { code: string }[];
  readonly mail: object;
};
let c: StaffCaller<Answer>;
const TICKETS = "/api/staff-tickets";

beforeAll(async () => {
  c = await makeStaffCaller<Answer>();
}, 120_000);
afterAll(async () => {
  await c.close();
});

const send = async (as: PersonName, input: object) => {
  const got = await c.call("POST", TICKETS, as, { body: "Invented words", ...input });
  expect(got.status, got.body).toBe(201);
  return got.json.number;
};
const open = (as: PersonName, number: number) => c.call("GET", `${TICKETS}/${String(number)}`, as);
const answer = (as: PersonName, number: number, body: object) =>
  c.call("POST", `${TICKETS}/${String(number)}/posts`, as, body);
const change = (as: PersonName, number: number, body: object) =>
  c.call("PUT", `${TICKETS}/${String(number)}`, as, body);
const join = (as: PersonName, number: number, joined: boolean) =>
  c.call("PUT", `${TICKETS}/${String(number)}/joined`, as, { joined });
const codes = (reply: { json: Answer }) => reply.json.issues.map((i) => i.code);

describe("a ticket", () => {
  it("about something broken is read by all, without where it was or its files", async () => {
    const file = await c.call("POST", "/api/staff-files", "cataloger", "picture", {
      "content-type": "application/octet-stream",
      "x-oculus-file-name": "screen.png",
    });
    const number = await send("cataloger", {
      kind: "broken",
      title: "Labels print off the edge",
      weight: "slows",
      place: "Items, [Invented depot]",
      technical: "Firefox 146",
      files: [file.json.id],
    });
    const own = (await open("cataloger", number)).json;
    expect(own.ticket).toMatchObject({ number, state: "new", mine: true, weight: "slows" });
    expect(own.ticket.place).toBe("Items, [Invented depot]");
    expect(own.ticket.technical).toMatch(/^Firefox 146; Oculus /);
    expect(own.posts[0]?.files).toHaveLength(1);
    expect(own).toMatchObject({ manager: false, mayAnswer: true, mayJoin: false, handlers: [] });
    const other = (await open("reader", number)).json;
    expect(other.ticket).toMatchObject({ title: "Labels print off the edge", place: "" });
    expect(other.ticket.technical).toBe("");
    expect(other.posts[0]).toMatchObject({ body: "Invented words", files: [] });
    expect(other).toMatchObject({ mayAnswer: false, mayJoin: true });
    const get = (as: PersonName) => c.call("GET", `/api/staff-files/${file.json.id}`, as);
    expect((await get("root")).status).toBe(200);
    expect((await get("reader")).status).toBe(404);
    expect((await open("stranger", number)).status).toBe(404);
  });

  it("of any other kind is between whoever sent it and system managers", async () => {
    const number = await send("cataloger", { kind: "access", title: "Let me edit the newspapers" });
    for (const other of ["reader", "manager"] as const) {
      expect((await open(other, number)).status).toBe(404);
      expect((await join(other, number, true)).status).toBe(404);
      const list = await c.call("GET", `${TICKETS}?view=ideas`, other);
      expect(list.json.tickets.map((t) => t.number)).not.toContain(number);
    }
    expect((await open("root", number)).json.manager).toBe(true);
    expect((await c.call("GET", `${TICKETS}?view=everyone`, "manager")).status).toBe(403);
    const all = await c.call("GET", `${TICKETS}?view=everyone`, "root");
    expect(all.json.tickets[0]?.number).toBe(number);
  });

  it("like the one being typed is offered, unless it is finished or private", async () => {
    const like = async (words: string) =>
      (await c.call("GET", `/api/similar-tickets?words=${encodeURIComponent(words)}`, "reader"))
        .json.tickets;
    const [found] = await like("My labels are cut off");
    expect(found?.title).toBe("Labels print off the edge");
    expect(await like("edit newspapers")).toEqual([]);
    await change("root", found?.number ?? 0, { state: "done" });
    expect(await like("My labels are cut off")).toEqual([]);
  });

  it("is refused without a kind, a first line or words, and weighed only when broken", async () => {
    const post = async (body: object) => codes(await c.call("POST", TICKETS, "reader", body));
    expect(await post({ kind: "rant", title: "x", body: "x" })).toEqual(["invalid_kind"]);
    expect(await post({ kind: "idea", title: " ", body: " " })).toEqual(["empty", "empty"]);
    expect(await post({ kind: "idea", title: "x", body: "x", weight: "stops" })).toEqual([
      "invalid_weight",
    ]);
    expect(await post({ kind: "idea", title: "x".repeat(151), body: "x" })).toEqual(["too_long"]);
  });
});

describe("answering one", () => {
  it("is for its sender, those who want it and system managers; a note is the managers' alone", async () => {
    const number = await send("cataloger", { kind: "idea", title: "Show the last five items" });
    expect((await answer("reader", number, { body: "Me too" })).status).toBe(403);
    expect((await join("cataloger", number, true)).status).toBe(403);
    const joined = await join("reader", number, true);
    expect(joined.json.ticket.wanted).toBe(true);
    expect((await answer("reader", number, { body: "On the home page" })).status).toBe(201);
    expect((await answer("reader", number, { body: "x", note: true })).status).toBe(403);
    expect((await answer("root", number, { body: "Hard to do", note: true })).status).toBe(201);
    expect((await open("root", number)).json.posts.map((p) => p.kind)).toEqual([
      "words",
      "words",
      "note",
    ]);
    for (const as of ["cataloger", "reader"] as const) {
      const seen = await open(as, number);
      expect(seen.json.posts.map((p) => p.kind)).toEqual(["words", "words"]);
      expect(seen.body).not.toContain("Hard to do");
    }
    expect((await join("reader", number, false)).json.ticket.wanted).toBe(false);
    expect((await answer("reader", number, { body: "Still here" })).status).toBe(403);
  });

  it("moves one that waited for its sender on, and only managers move it otherwise", async () => {
    const number = await send("cataloger", { kind: "record", title: "Wrong year" });
    expect((await change("cataloger", number, { state: "done" })).status).toBe(403);
    expect(codes(await change("root", number, { state: "lost" }))).toEqual(["invalid_state"]);
    expect(codes(await change("root", number, { handler: c.w.manager }))).toEqual([
      "unknown_person",
    ]);
    const given = await change("root", number, { state: "waiting", handler: c.w.root });
    expect(given.json.ticket.handler?.userId).toBe(c.w.root);
    const after = await answer("cataloger", number, { body: "It was 1911" });
    expect(after.json.ticket.state).toBe("looking");
    expect(after.json.posts.map((p) => [p.kind, p.value])).toEqual([
      ["words", ""],
      ["state", "waiting"],
      ["handler", given.json.ticket.handler?.displayName],
      ["words", ""],
      ["state", "looking"],
    ]);
    await change("root", number, { passed: true, handler: null });
    expect((await open("root", number)).json.posts.at(-1)?.kind).toBe("passed");
    expect((await open("cataloger", number)).json.posts.at(-1)?.kind).toBe("handler");
  });
});

describe("the bell and the email", () => {
  const told = async (as: PersonName) =>
    (await c.call("GET", "/api/notifications", as)).json.notifications.filter((n) =>
      n.kind.startsWith("ticket"),
    );
  const mails = async () => {
    const out: StaffTicketsMailInput[] = [];
    await sendStaffMessageMail({
      db: c.w.db,
      waitSeconds: 0,
      deliver: () => Promise.resolve(),
      deliverTickets: (m) => {
        out.push(m);
        return Promise.resolve();
      },
      log: () => undefined,
    });
    return out;
  };

  it("say there is news until it is opened, once by email, and nothing of what it is", async () => {
    await mails();
    const number = await send("reader", { kind: "other", title: "Invented question" });
    expect((await told("root")).find((n) => n.kind === "tickets_new")?.count).toBeGreaterThan(0);
    expect(await told("reader")).toEqual([]);
    const [first, ...others] = await mails();
    expect(others).toEqual([]);
    expect(first).toMatchObject({ answered: [], fresh: 1 });
    await answer("root", number, { body: "A note", note: true });
    expect(await told("reader")).toEqual([]);
    await answer("root", number, { body: "An answer" });
    expect(await told("reader")).toMatchObject([
      { kind: "ticket_answered", link: `/tickets/${String(number)}`, name: "Invented question" },
    ]);
    expect(await mails()).toMatchObject([{ answered: [number], fresh: 0 }]);
    expect(await mails()).toEqual([]);
    await open("reader", number);
    expect(await told("reader")).toEqual([]);
    await c.call("PUT", "/api/staff-mail", "reader", { tickets: false });
    expect((await c.call("GET", "/api/staff-messages", "reader")).json.mail).toEqual({
      messages: true,
      tickets: false,
    });
    await change("root", number, { state: "done" });
    expect(await mails()).toEqual([]);
  });

  it("the email gives numbers and links", () => {
    const mail = renderStaffTickets(
      { email: "root@example.org", answered: [24], fresh: 2 },
      "https://admin.example",
    );
    expect(mail.subject).toBe("Your ticket in Oculus has news");
    expect(mail.text).toContain("https://admin.example/tickets/24");
    expect(mail.text).toContain("2 new tickets have come in.");
  });
});
