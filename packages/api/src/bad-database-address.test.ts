// A database address the driver can't use, in one-request mode (S-1542): the
// settings' fault, so the visitor is told to come back (503, never a 400, for
// which a search robot drops the page), and the log says why, with no value.
import { describe, expect, it } from "vitest";
import { runCgiCron } from "./cgi-cron.js";
import { answerCgiRequest } from "./cgi.js";

const GOOD = "postgresql://writer@localhost:1/oculus";
const BAD = "postgresql://writer:invented-word@db.example.org/oculus?sslmode=disable";
const request = { method: "GET", url: "/", headers: { host: "oculus.example.org" } };

describe("a database address that can't be used", () => {
  for (const [which, env] of [
    ["the writer's", { OCULUS_DATABASE_URL: BAD }],
    ["the public reader's", { OCULUS_DATABASE_URL: GOOD, OCULUS_PUBLIC_DATABASE_URL: BAD }],
  ] as const) {
    it(`answers 503 and says why in the log: ${which}`, async () => {
      const said: string[] = [];
      const answer = await answerCgiRequest(request, env, (line) => said.push(line), new Map());
      expect(answer.status).toBe(503);
      expect(said).toHaveLength(1);
      expect(said[0]).toMatch(/^Oculus refused this request: ./);
      expect(said.join()).not.toContain("invented-word");
    });

    it(`doesn't run the background jobs, and says why: ${which}`, async () => {
      const said: string[] = [];
      expect(await runCgiCron(env, (line) => said.push(line))).toBe(1);
      expect(said.at(-1)).toMatch(/^Oculus cron did not run: ./);
      expect(said.join()).not.toContain("invented-word");
    });
  }
});
