// Test-only: a fake GitHub (T-106, D-207) behind the `HttpGet` transport,
// so no test ever reaches the real GitHub or any network. It serves an
// invented repository's release list, and its assets through the API's
// asset address with a redirect to a release-asset host, as GitHub does.
// Every request it sees is recorded (URL and headers), for the tests that
// check where the token went and which ranges were asked for.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildRelease } from "./release-cli.js";
import type { HttpGet, HttpReply } from "./update-github.js";
import { BUILT_AT, releaseFiles, type TestKey } from "./update.fixtures.js";
import { RELEASE_FILE } from "./update-package.js";

export const OWNER = "example-org";
export const REPO = "Oculus";

export interface FakeAsset {
  readonly id: number;
  readonly name: string;
  readonly data: Buffer;
  /** The size GitHub says (default the data's length). */
  readonly size?: number;
}

export interface FakeRelease {
  readonly tag: string;
  readonly draft?: boolean;
  readonly prerelease?: boolean;
  readonly body?: string;
  readonly assets: readonly FakeAsset[];
}

export interface Seen {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

/** A canned reply: status, headers and body chunks (or a generator for endless bodies). */
export interface Canned {
  readonly status: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: Buffer | (() => AsyncIterable<Buffer>);
}

export class FakeGitHub {
  releases: FakeRelease[] = [];
  readonly seen: Seen[] = [];
  /** Replies for exact URLs that take precedence over the release data. */
  readonly overrides = new Map<string, Canned | ((headers: Record<string, string>) => Canned)>();
  /** Where the API's asset address redirects to (default a release-asset host). */
  assetHost = "https://objects.githubusercontent.com";
  /** Ranges are answered (206) unless this is false. */
  ranges = true;

  readonly get: HttpGet = (url, headers, signal) => {
    if (signal.aborted) return Promise.reject(new Error("aborted"));
    this.seen.push({ url: url.toString(), headers: { ...headers } });
    const override = this.overrides.get(url.toString());
    if (override !== undefined) {
      return Promise.resolve(
        reply(typeof override === "function" ? override({ ...headers }) : override),
      );
    }
    const base = `/repos/${OWNER}/${REPO}`;
    if (url.hostname === "api.github.com" && url.pathname === `${base}/releases`) {
      const list = this.releases.map((r) => ({
        tag_name: r.tag,
        draft: r.draft ?? false,
        prerelease: r.prerelease ?? false,
        published_at: "2026-11-30T12:00:00Z",
        body: r.body ?? "",
        html_url: `https://github.com/${OWNER}/${REPO}/releases/tag/${r.tag}`,
        assets: r.assets.map((a) => ({
          id: a.id,
          name: a.name,
          size: a.size ?? a.data.length,
          url: `https://api.github.com${base}/releases/assets/${String(a.id)}`,
          browser_download_url: `https://github.com/${OWNER}/${REPO}/releases/download/${r.tag}/${a.name}`,
        })),
      }));
      return Promise.resolve(reply({ status: 200, body: Buffer.from(JSON.stringify(list)) }));
    }
    const assetMatch = new RegExp(`^${base}/releases/assets/(\\d+)$`).exec(url.pathname);
    if (url.hostname === "api.github.com" && assetMatch !== null) {
      return Promise.resolve(
        reply({
          status: 302,
          headers: { location: `${this.assetHost}/assets/${assetMatch[1] ?? ""}?signed=1` },
        }),
      );
    }
    const objectMatch = /^\/assets\/(\d+)$/.exec(url.pathname);
    if (url.hostname === "objects.githubusercontent.com" && objectMatch !== null) {
      const id = Number(objectMatch[1]);
      const asset = this.releases.flatMap((r) => r.assets).find((a) => a.id === id);
      if (asset === undefined) return Promise.resolve(reply({ status: 404 }));
      const range = /^bytes=(\d+)-$/.exec(headers.Range ?? "");
      if (range !== null && this.ranges) {
        const from = Number(range[1]);
        return Promise.resolve(
          reply({
            status: 206,
            headers: {
              "content-range": `bytes ${String(from)}-${String(asset.data.length - 1)}/${String(asset.data.length)}`,
              "content-length": String(asset.data.length - from),
            },
            body: asset.data.subarray(from),
          }),
        );
      }
      return Promise.resolve(
        reply({
          status: 200,
          headers: { "content-length": String(asset.data.length) },
          body: asset.data,
        }),
      );
    }
    return Promise.resolve(reply({ status: 404 }));
  };
}

export function reply(c: Canned): HttpReply {
  const headers = Object.fromEntries(
    Object.entries(c.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
  );
  const state = { closed: false };
  const body = c.body;
  return {
    status: c.status,
    header: (name) => headers[name.toLowerCase()],
    body:
      typeof body === "function"
        ? (async function* () {
            for await (const chunk of body()) {
              if (state.closed) return;
              yield chunk;
            }
          })()
        : (async function* () {
            if (body === undefined) return;
            // In pieces, as a socket delivers them.
            for (let i = 0; i < body.length; i += 64 * 1024) {
              await Promise.resolve();
              if (state.closed) return;
              yield body.subarray(i, i + 64 * 1024);
            }
          })(),
    close: () => {
      state.closed = true;
    },
  };
}

/** A signed release for `version`: the package and its published manifest and signature. */
export function signedRelease(
  key: TestKey,
  version: string,
  options: {
    readonly migrations?: readonly string[];
    readonly notes?: string;
    readonly firstId?: number;
    readonly tag?: string;
    readonly prerelease?: boolean;
    readonly body?: string;
  } = {},
): FakeRelease & { readonly zip: Buffer; readonly manifest: Buffer; readonly signature: Buffer } {
  const built = buildRelease(releaseFiles(version, options.migrations), {
    version,
    builtAt: BUILT_AT,
    notes: options.notes ?? `Oculus ${version}, invented for tests.`,
    key: key.pem,
  });
  const id = options.firstId ?? 100;
  return {
    tag: options.tag ?? `v${version}`,
    ...(options.prerelease === undefined ? {} : { prerelease: options.prerelease }),
    ...(options.body === undefined ? {} : { body: options.body }),
    assets: [
      { id, name: `oculus-${version}.zip`, data: built.zip },
      { id: id + 1, name: `oculus-${version}.update.json`, data: built.manifest },
      { id: id + 2, name: `oculus-${version}.update.sig`, data: built.signature },
    ],
    ...built,
  };
}

/** A folder that looks like a running release of `version` with the given migrations. */
export async function runningRelease(
  root: string,
  version: string,
  migrations: readonly string[] = ["0001_start.sql"],
): Promise<string> {
  await mkdir(join(root, "packages", "db", "migrations"), { recursive: true });
  await writeFile(join(root, RELEASE_FILE), JSON.stringify({ version, builtAt: BUILT_AT }) + "\n");
  for (const m of migrations) {
    await writeFile(join(root, "packages", "db", "migrations", m), `-- ${m}\n`);
  }
  return root;
}
