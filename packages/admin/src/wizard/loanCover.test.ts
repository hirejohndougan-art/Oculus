// A borrowed loan's insurance and values (S-474): exact totals, a valuation
// for each thing given one, and a new policy naming the loan. Everything is
// invented.
import { afterEach, describe, expect, it, vi } from "vitest";
import { EMPTY_COVER, loanValuations, policyText, savePolicyFor, totalOf } from "./loanCover";

afterEach(() => {
  vi.unstubAllGlobals();
});

function server(status: number, body: unknown) {
  const sent: { method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((_url: string, init: RequestInit) => {
      sent.push({
        method: init.method ?? "GET",
        body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
      });
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
  return sent;
}

const NEW = {
  ...EMPTY_COVER,
  policyInsurer: " Invented Mutual ",
  policyNumber: "FA-1",
  policyBegins: "2026-01-01",
  policyEnds: "2026-12-31",
};

describe("a borrowed loan's cover (S-474)", () => {
  it("adds values exactly, and only when every item has a good one", () => {
    expect(totalOf(["0.1", "0.2", "100"])).toBe("100.30");
    expect(totalOf(["10", ""])).toBe("");
    expect(totalOf(["10", "1,000"])).toBe("");
    expect(totalOf([])).toBe("");
    expect(totalOf(["999999999999999", "1"])).toBe("");
  });

  it("values only what was given a value", () => {
    const made = loanValuations(
      [
        { recordId: "a", value: " 12.50 " },
        { recordId: "b", value: "" },
        { recordId: "c", value: "lots" },
      ],
      "",
      "usd",
      "2026-06-01",
      "LI-1",
    );
    expect(made).toEqual([
      {
        recordId: "a",
        valuation: {
          valuedOn: "2026-06-01",
          valuer: "The lender",
          amount: "12.50",
          currency: "USD",
          purpose: "loan",
          note: "Value given for loan in LI-1",
        },
      },
    ]);
  });

  it("makes a new policy naming the loan, says why it couldn't, and does nothing without one", async () => {
    expect(policyText(NEW)).toBe("Invented Mutual, policy FA-1");
    const sent = server(201, {});
    expect(await savePolicyFor(NEW, "loan-1")).toBeUndefined();
    expect(sent).toEqual([
      {
        method: "POST",
        body: {
          policy: {
            kind: "insurance",
            insurer: "Invented Mutual",
            policyNumber: "FA-1",
            beginsOn: "2026-01-01",
            endsOn: "2026-12-31",
            recordIds: [],
            loanIds: ["loan-1"],
          },
        },
      },
    ]);
    server(422, { error: "invalid", issues: [{ path: [], code: "x", message: "Finances only." }] });
    expect(await savePolicyFor(NEW, "loan-1")).toBe("Finances only.");
    const none = server(500, {});
    expect(await savePolicyFor({ ...EMPTY_COVER, policyInsurer: "Only a name" }, "l")).toBe(
      undefined,
    );
    expect(none).toEqual([]);
    server(200, { policies: [] });
    expect(await savePolicyFor({ ...EMPTY_COVER, policyId: "gone" }, "l")).toMatch(/no longer/);
  });
});
