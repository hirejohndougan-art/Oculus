// What a sign-in costs a shared host (review run 2, S-1410). In one-request
// mode each request is its own process and hashes on its own thread (D-241),
// so there are no workers to start before the password is read: a sign-in
// is one hash, and one that is made to wait is none. A file of its own: the
// counts are the process's. Every person and address is invented.
import { afterAll, beforeAll, expect, it } from "vitest";
import { ACCOUNT_THROTTLE, argon2OnMainThread, passwordWorkCount } from "@oculus/core";
import { createFirstSystemAdmin, signIn } from "./accounts.js";
import { openDatabase, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const email = "one.request@example.org";
const password = "an invented one-request passphrase";
let testDb: TestDatabase;
let db: Database;

beforeAll(async () => {
  argon2OnMainThread(true);
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 2 });
  const made = await createFirstSystemAdmin(db, {
    email,
    displayName: "Invented Manager",
    password,
  });
  expect(made.ok).toBe(true);
}, 120_000);

afterAll(async () => {
  argon2OnMainThread(false);
  await db.close();
  await testDb.drop();
});

async function work(run: () => Promise<unknown>): Promise<number> {
  const before = passwordWorkCount();
  await run();
  return passwordWorkCount() - before;
}

it("a sign-in is one hash, right or wrong, known address or not, and none while it must wait", async () => {
  const from = (typed: string, address: string, secret = password) =>
    signIn(db, { email: typed, password: secret, source: address });
  expect(await work(() => from(email, "10.61.0.1"))).toBe(1);
  expect(await work(() => from(email, "10.61.0.2", "not it at all"))).toBe(1);
  expect(await work(() => from("nobody@example.org", "10.61.0.3"))).toBe(1);
  for (let i = 0; i < ACCOUNT_THROTTLE.free + 2; i++) await from("nobody@example.org", "10.61.0.4");
  let answer: unknown;
  const spent = await work(async () => {
    answer = await from("nobody@example.org", "10.61.0.5");
  });
  expect(answer).toMatchObject({ code: "throttled" });
  expect(spent).toBe(0);
});
