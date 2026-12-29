// An unfinished wizard's saves (T-179) when a reply is lost on the way (S-2027).
import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_1, fakeServer } from "../testing.fixtures";
import { WizardDraftKeeper } from "./drafts";

afterEach(() => {
  vi.unstubAllGlobals();
});

const ID = "33333333-3333-4333-8333-333333333333";
const answers = (name: string) => ({ step: "name", notSure: [], answers: { name, about: "x" } });

/** A server that keeps one draft, and loses the reply to the save `lose` says. */
function server(lose: (save: number) => boolean, meddle?: () => object) {
  let kept: { version: number; contents: object } | undefined;
  let saves = 0;
  const sent = fakeServer({
    [`PUT /api/wizard-drafts/${ID}`]: (s) => {
      saves += 1;
      const body = s.body as { expectedVersion: number; contents: object };
      if (body.expectedVersion !== (kept?.version ?? 0)) {
        return [412, { error: "version_conflict" }];
      }
      kept = { version: body.expectedVersion + 1, contents: body.contents };
      if (lose(saves)) {
        if (meddle !== undefined) kept = { version: kept.version, contents: meddle() };
        return [504, {}];
      }
      return [200, { draft: { version: kept.version } }];
    },
    // As the database gives it back: the same answers, their keys in another order.
    [`GET /api/wizard-drafts/${ID}`]: () =>
      kept === undefined
        ? [404, { error: "not_found" }]
        : [
            200,
            {
              draft: {
                id: ID,
                wizard: "add-item",
                version: kept.version,
                contents: Object.fromEntries(Object.entries(kept.contents).reverse()),
              },
            },
          ],
  });
  return { sent, version: () => kept?.version };
}

describe("a wizard's saves after a lost reply (S-2027)", () => {
  it("goes on from the save that did arrive", async () => {
    const s = server((n) => n === 1);
    const keeper = new WizardDraftKeeper(SITE_1, "add-item", ID);
    await expect(keeper.save("A", answers("a"))).rejects.toBeTruthy();
    await keeper.save("B", answers("b"));
    await keeper.save("C", answers("c"));
    expect(s.version()).toBe(3);
  });

  it("never takes another tab's answers for its own", async () => {
    const s = server(
      (n) => n === 1,
      () => answers("someone else's"),
    );
    const keeper = new WizardDraftKeeper(SITE_1, "add-item", ID);
    await expect(keeper.save("A", answers("a"))).rejects.toBeTruthy();
    await expect(keeper.save("B", answers("b"))).rejects.toMatchObject({ status: 412 });
    expect(s.version()).toBe(1);
  });

  it("asks for nothing more when every reply comes", async () => {
    const s = server(() => false);
    const keeper = new WizardDraftKeeper(SITE_1, "add-item", ID);
    await keeper.save("A", answers("a"));
    await keeper.save("B", answers("b"));
    expect(s.sent.map((x) => x.method)).toEqual(["PUT", "PUT"]);
  });
});
