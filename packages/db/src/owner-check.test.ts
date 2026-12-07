// T-126 (D-308): the owner check the update run makes once the password typed
// in the Updates tab arrives. Against a throwaway database: the role that
// ran the migrations is the owner; before any migration nobody is; a server
// that isn't there is unreachable, not a wrong password.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";
import { checkOwnerConnection } from "./owner-check.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let empty: TestDatabase;
let migrated: TestDatabase;

beforeAll(async () => {
  empty = await freshDatabase();
  migrated = await freshDatabase();
  await migrate({ connectionString: migrated.url, log: () => undefined });
}, 180_000);

afterAll(async () => {
  await empty.drop();
  await migrated.drop();
});

describe("checkOwnerConnection", () => {
  it("is ok for the role that owns Oculus's migration bookkeeping", async () => {
    expect(await checkOwnerConnection(migrated.url)).toBe("ok");
  });

  it("is not_owner where Oculus's tables aren't there", async () => {
    expect(await checkOwnerConnection(empty.url)).toBe("not_owner");
  });

  it("is unreachable when no server answers", async () => {
    expect(await checkOwnerConnection("postgresql://owner:invented@127.0.0.1:1/oculus", 2000)).toBe(
      "unreachable",
    );
  });
});
