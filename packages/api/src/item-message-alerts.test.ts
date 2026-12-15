// The email to a site's managers about messages from the public (T-196c3),
// over a fresh database: nothing while the setting is off or for messages
// already there when it was turned on; one email per manager for a burst;
// urgent ones at once, the rest at most hourly; two runs at once send one
// email; never a message's text or a sender's details. Every name and
// address is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PUBLIC_ITEM_MESSAGE_ACTOR } from "@oculus/core/item-messages";
import { sql } from "@oculus/db";
import { sendItemMessageAlerts } from "./item-message-alerts.js";
import { renderItemMessages, type ItemMessagesMailInput } from "./mail-messages.js";
import { makeWorld, publishAs, type World } from "./staff-api.fixtures.js";

let w: World;
let unit = "";
let n = 0;

beforeAll(async () => {
  w = await makeWorld();
  const ctx = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
  const made = await w.service.createRecord(ctx, {
    kind: "archival_unit",
    level: "item",
    title: "Invented picnic photograph",
    templateKey: "t-unit",
    fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
  });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  unit = made.value.record.id;
  await publishAs(w, w.a, unit);
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
});

async function send(kind: string): Promise<void> {
  n += 1;
  const sent = await w.service.receiveItemMessage(
    { organizationId: w.a, actor: PUBLIC_ITEM_MESSAGE_ACTOR },
    w.a1,
    unit,
    {
      kind,
      name: "Invented Visitor",
      email: "visitor@example.org",
      message: `Secret invented words ${String(n)}`,
    },
    n.toString(16).padStart(32, "0"),
  );
  if (!sent.ok) throw new Error(JSON.stringify(sent.issues));
}

async function run(): Promise<ItemMessagesMailInput[]> {
  const mails: ItemMessagesMailInput[] = [];
  await sendItemMessageAlerts({
    db: w.db,
    deliver: (m) => {
      mails.push(m);
      return Promise.resolve();
    },
    log: () => undefined,
  });
  return mails;
}

const manager = () => ({ organizationId: w.a, actor: `user:${w.manager}` });

describe("the email to a site's managers (T-196c3)", () => {
  it("is off by default, and only managers turn it on", async () => {
    await send("know_more");
    expect(await run()).toEqual([]);
    const setting = await w.service.itemMessageAlertSetting(manager(), w.a1);
    expect(setting.ok && setting.value.emailManagers).toBe(false);
    const refused = await w.service.setItemMessageAlertSetting(
      { organizationId: w.a, actor: `user:${w.cataloger}` },
      w.a1,
      { emailManagers: true },
    );
    expect(refused.ok).toBe(false);
    const bad = await w.service.setItemMessageAlertSetting(manager(), w.a1, {
      emailManagers: "yes",
    });
    expect(bad.ok).toBe(false);
    const on = await w.service.setItemMessageAlertSetting(manager(), w.a1, {
      emailManagers: true,
    });
    expect(on.ok && on.value.emailManagers).toBe(true);
    // What was there before it was turned on is not emailed.
    expect(await run()).toEqual([]);
  });

  it("sends one email for a burst, then waits an hour unless one is urgent", async () => {
    await send("know_more");
    await send("wrong");
    const first = await run();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({
      siteId: w.a1,
      kinds: { know_more: 1, wrong: 1 },
      urgent: 0,
      items: ["Invented picnic photograph"],
      itemCount: 1,
    });
    expect(JSON.stringify(first)).not.toContain("Secret invented words");
    expect(JSON.stringify(first)).not.toContain("visitor@example.org");
    expect(await run()).toEqual([]);
    await send("broken");
    expect(await run()).toEqual([]);
    await send("privacy");
    const urgent = await run();
    expect(urgent).toHaveLength(1);
    expect(urgent[0]).toMatchObject({ kinds: { broken: 1, privacy: 1 }, urgent: 1 });
    const [one] = urgent;
    if (one === undefined) throw new Error("no email");
    const mail = renderItemMessages(one, "https://admin.example");
    expect(mail.subject).toMatch(/^Urgent: a report from the public on /);
    expect(mail.text).toContain(`https://admin.example/sites/${w.a1}/item-messages`);
    expect(mail.text).not.toContain("Secret invented words");
  });

  it("sends after an hour, and two runs at once send one email", async () => {
    await send("know_more");
    expect(await run()).toEqual([]);
    // As if the hour had passed: a digest every 0 ms is due at once.
    const both = await Promise.all([
      sendItemMessageAlerts({
        db: w.db,
        deliver: () => Promise.resolve(),
        log: () => undefined,
        everyMs: 0,
      }),
      sendItemMessageAlerts({
        db: w.db,
        deliver: () => Promise.resolve(),
        log: () => undefined,
        everyMs: 0,
      }),
    ]);
    expect(both[0] + both[1]).toBe(1);
  });

  it("sends nothing once turned off, and never moves what was emailed back", async () => {
    await w.service.setItemMessageAlertSetting(manager(), w.a1, { emailManagers: false });
    await send("privacy");
    expect(await run()).toEqual([]);
    await expect(
      w.db.execute(sql`UPDATE public.item_message_alerts
        SET notified_through = notified_through - interval '1 day'
        WHERE organization_id = ${w.a}::uuid`),
    ).rejects.toThrow(/only moves forward/);
  });
});

describe("renderItemMessages", () => {
  const input: ItemMessagesMailInput = {
    email: "manager@example.org",
    siteName: "Invented Archive",
    siteId: "0b0e0c4a-1111-4222-8333-4444555566ac",
    kinds: { know_more: 2 },
    urgent: 0,
    items: ["An invented‮ picnic\nphotograph", ""],
    itemCount: 13,
  };

  it("names the kinds and the items on one line each, with the screen's link", () => {
    const mail = renderItemMessages(input, "https://admin.example");
    expect(mail.kind).toBe("item_messages");
    expect(mail.subject).toBe("New messages from the public on Invented Archive");
    expect(mail.text).toContain("Visitors sent 2 messages about items on Invented Archive.");
    expect(mail.text).toContain("Knows more about it: 2.");
    expect(mail.text).toContain(
      "About: An invented picnic photograph; Untitled item; and 11 more.",
    );
    expect(mail.text).toContain(
      "https://admin.example/sites/0b0e0c4a-1111-4222-8333-4444555566ac/item-messages",
    );
    expect(mail.html).not.toContain("‮");
  });

  it("refuses what it can't build", () => {
    expect(() => renderItemMessages({ ...input, siteId: "../x" }, "https://admin.example")).toThrow(
      /bad_value/,
    );
    expect(() => renderItemMessages({ ...input, kinds: {} }, "https://admin.example")).toThrow(
      /bad_value/,
    );
    expect(() =>
      renderItemMessages({ ...input, email: "Not An Address" }, "https://admin.example"),
    ).toThrow(/bad_address/);
  });
});
