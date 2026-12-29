// Operations loaded on their first call: a load that failed is tried again
// by the next call (S-1673).
import { describe, expect, it } from "vitest";
import { onDemand } from "./service.js";

describe("operations loaded on demand (S-1673)", () => {
  it("load once, and load again after a load that failed", async () => {
    let loads = 0;
    const greeter = onDemand<{ greet(name: string): Promise<string> }>(async () => {
      loads += 1;
      if (loads === 1) throw Object.assign(new Error("too many open files"), { code: "EMFILE" });
      return Promise.resolve({ greet: (name: string) => Promise.resolve(`Hello, ${name}`) });
    }, ["greet"]);
    // Two calls at once share the load that fails.
    const first = await Promise.allSettled([greeter.greet("a"), greeter.greet("b")]);
    expect(first.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(loads).toBe(1);
    expect(await greeter.greet("Invented Ada")).toBe("Hello, Invented Ada");
    expect(await greeter.greet("Invented Cy")).toBe("Hello, Invented Cy");
    expect(loads).toBe(2);
  });
});
