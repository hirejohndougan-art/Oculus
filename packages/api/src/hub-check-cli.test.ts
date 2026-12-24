// `npm run hub:check` (S-612) against a stand-in for the Local Contexts Hub:
// it says whether the address, the key's header and the fields match, and
// never prints the key. Every project, community and key is invented.
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { runHubCheck } from "./hub-check-cli.js";
import type { HttpGet } from "./update-github.js";

const KEY = "Invented.Key-0123456789abcdef";
const ID = "e4c0de12-973a-4957-865b-d1f624983637";
const PATH = `/api/v2/projects/${ID}/`;

const PROJECT = {
  unique_id: ID,
  title: "Invented project",
  project_privacy: "Public",
  tk_labels: [
    {
      name: "Invented winter name",
      label_type: "seasonal",
      language_tag: "en",
      label_text: "Winter only.",
      community: "Invented River People",
    },
  ],
  bc_labels: [],
};

interface StandIn {
  /** Which header the stand-in reads the key from. */
  readonly header?: "x-api-key" | "authorization";
  readonly path?: string;
  readonly project?: unknown;
  readonly open?: boolean;
  readonly key?: string;
}

function standIn(options: StandIn = {}) {
  const asked: URL[] = [];
  const get: HttpGet = (url, headers) => {
    asked.push(url);
    const reply = (status: number, body: unknown) =>
      Promise.resolve({
        status,
        header: () => "application/json",
        body: Readable.from([Buffer.from(JSON.stringify(body))]),
        close: () => undefined,
      });
    const header = options.header ?? "x-api-key";
    const want = (header === "authorization" ? "Api-Key " : "") + (options.key ?? KEY);
    if (options.open !== true && headers[header] !== want) {
      return reply(403, { detail: `No: ${JSON.stringify(headers)}` });
    }
    if (url.pathname === "/api/v2/projects/") return reply(200, { results: [{ unique_id: ID }] });
    if (url.pathname !== (options.path ?? PATH)) return reply(404, {});
    return reply(200, options.project ?? PROJECT);
  };
  return { get, asked };
}

async function run(
  args: readonly string[],
  hub: ReturnType<typeof standIn>,
  env: Record<string, string> = {},
) {
  const lines: string[] = [];
  const secrets: boolean[] = [];
  const code = await runHubCheck(
    args,
    env,
    {
      out: (l) => lines.push(l),
      err: (l) => lines.push(l),
      ask: (_q, { secret }) => {
        secrets.push(secret);
        return Promise.resolve(KEY);
      },
    },
    hub.get,
  );
  const text = lines.join("\n");
  expect(text).not.toContain(KEY);
  return { code, text, secrets };
}

describe("npm run hub:check", () => {
  it("says everything matches, asking the sandbox only, the key typed unseen", async () => {
    const hub = standIn();
    const got = await run([], hub);
    expect(got.code).toBe(0);
    expect(got.secrets).toEqual([true]);
    expect(got.text).toContain("MATCHES        Project address: /api/v2/projects/<ID>/");
    expect(got.text).toContain("MATCHES        Header for the key: x-api-key");
    expect(got.text).toContain("Field for a Label's wording: label_text");
    expect(got.text).toContain("recognizes: all 1");
    expect(got.text).not.toContain("DOESN'T MATCH");
    expect(new Set(hub.asked.map((u) => u.origin))).toEqual(
      new Set(["https://sandbox.localcontextshub.org"]),
    );
  });

  it("takes the key from the environment, a project's ID and --live", async () => {
    const hub = standIn();
    const got = await run(["--live", ID.toUpperCase()], hub, {
      OCULUS_LOCAL_CONTEXTS_API_KEY: KEY,
    });
    expect(got).toMatchObject({ code: 0, secrets: [] });
    expect(hub.asked[0]?.href).toBe(`https://localcontextshub.org${PATH}`);
  });

  it("takes an organization's own key with --organization (S-877)", async () => {
    const org = "0b6c3a1e-2f4d-4e8a-9c1b-7d5e3f2a1b0c";
    const other = "1c7d4b2f-3a5e-4f9b-8d2c-8e6f4a3b2c1d";
    const env = {
      OCULUS_LOCAL_CONTEXTS_API_KEY: "shared-invented-key-999",
      OCULUS_LOCAL_CONTEXTS_API_KEYS: `${other}=another-invented-key-1; ${org.toUpperCase()}=${KEY}`,
    };
    const got = await run(["--organization", org, ID], standIn(), env);
    // The stand-in takes only KEY: the shared key would be refused.
    expect(got).toMatchObject({ code: 0, secrets: [] });
    expect(got.text).not.toContain("shared-invented-key-999");
    expect(got.text).not.toContain("another-invented-key-1");
    // Not listed: said so, and the key asked for.
    const unlisted = await run(
      ["--organization", "2d8e5c3a-4b6f-4a0c-9e3d-9f7a5b4c3d2e", ID],
      standIn(),
      env,
    );
    expect(unlisted).toMatchObject({ code: 0, secrets: [true] });
    expect(unlisted.text).toContain("has no key for this organization");
    expect((await run(["--organization", "nope"], standIn())).code).toBe(2);
    expect((await run(["--organization"], standIn())).code).toBe(2);
  });

  it("names the header the Hub takes when it is the other one", async () => {
    const got = await run([ID], standIn({ header: "authorization" }));
    expect(got.code).toBe(1);
    expect(got.text).toContain("DOESN'T MATCH  Header for the key");
    expect(got.text).toContain("Authorization: Api-Key");
    expect((await run([], standIn({ header: "authorization" }))).text).toContain(
      "DOESN'T MATCH  Header for the key",
    );
  });

  it("says a refused key is refused, without showing the Hub's reply", async () => {
    const got = await run([ID], standIn({ key: "another-key-123" }));
    expect(got.code).toBe(1);
    expect(got.text).toContain("the Hub refused the key");
    expect(got.text).not.toContain("No:");
  });

  it("doesn't call the header right when the project needs no key", async () => {
    const got = await run([ID], standIn({ open: true }));
    expect(got.code).toBe(1);
    expect(got.text).toContain("NOT CHECKED    Header for the key");
  });

  it("says a wrong address, and fields with other names, by name only", async () => {
    expect((await run([ID], standIn({ path: "/api/v2/project/" }))).text).toContain(
      "DOESN'T MATCH  Project address",
    );
    const label = { type: "seasonal", people: "Invented River People", words: "Winter only." };
    const got = await run(
      [ID],
      standIn({ project: { unique_id: ID, title: "T", tk_labels: [label], [KEY]: 1 } }),
    );
    expect(got.code).toBe(1);
    expect(got.text).toContain("Oculus reads community; the Hub sent type, people, words");
    expect(got.text).not.toContain("Winter only.");
    const other = await run([ID], standIn({ project: { id: ID, [KEY]: 1 } }));
    expect(other.text).toContain("Oculus reads unique_id; the Hub sent id");
  });

  it("asks for a project with Labels when this one has only a Notice", async () => {
    const got = await run(
      [ID],
      standIn({
        project: { unique_id: ID, title: "T", notice: [{ notice_type: "biocultural" }] },
      }),
    );
    expect(got.code).toBe(1);
    expect(got.text).toContain("NOT CHECKED    Fields inside a Label");
    expect(got.text).toContain("recognizes: all 1");
  });

  it("refuses what isn't a project ID without repeating it, and no answer isn't a match", async () => {
    const hub = standIn();
    const got = await run([KEY], hub);
    expect(got.code).toBe(2);
    expect(hub.asked).toHaveLength(0);
    const down = await run([ID], {
      asked: [],
      get: () => Promise.reject(new Error(`sent ${KEY}`)),
    });
    expect(down.code).toBe(1);
    expect(down.text).toContain("the Hub didn't answer");
  });
});
