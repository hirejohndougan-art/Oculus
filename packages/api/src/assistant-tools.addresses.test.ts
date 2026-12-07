// The connector's create_site, set_site_public_path and list_sites say each
// site's public address, or that it has none and what to do (S-198).
import { describe, expect, it } from "vitest";
import type { RecordService, ServiceContext } from "@oculus/service";
import { TOOLS_BY_NAME, addressFor, type ToolSetting } from "./assistant-tools.js";

const ORG = "00000000-0000-4000-8000-00000000000a";
const SITE = "0b8c1a52-4c1e-4f6a-9d4e-1f2a3b4c5d6e";
const OTHER = "5f0e7d6c-1b2a-4c3d-8e9f-0a1b2c3d4e5f";
const PATHS: ToolSetting = {
  pathSites: { base: "https://oculus.example.org/", fixed: [] },
  publicOrigin: (_org, site) => (site === SITE ? "https://oculus.example.org/archives" : null),
};
const HOSTS: ToolSetting = {
  publicOrigin: (_org, site) => (site === SITE ? "https://archives.example.org" : null),
};
const context = { organizationId: ORG, actor: "user:x" } as ServiceContext;

function tool(name: string) {
  const found = TOOLS_BY_NAME.get(name);
  if (found === undefined) throw new Error(name);
  return found;
}

describe("a site's public address for Claude (S-198)", () => {
  it("gives the address a site has, from a name kept in Oculus or the server's own", () => {
    expect(addressFor(PATHS, ORG, OTHER, "library")).toEqual({
      publicAddress: "https://oculus.example.org/library/",
    });
    expect(addressFor(PATHS, ORG, SITE)).toEqual({
      publicAddress: "https://oculus.example.org/archives/",
    });
    expect(addressFor(HOSTS, ORG, SITE)).toEqual({
      publicAddress: "https://archives.example.org/",
    });
  });

  it("says a site has none, and what to do on this kind of install", () => {
    expect(addressFor(PATHS, ORG, OTHER).noAddress).toMatch(/set_site_public_path/);
    expect(addressFor(HOSTS, ORG, OTHER).noAddress).toMatch(/OCULUS_PUBLIC_SITES/);
    expect(addressFor(undefined, ORG, OTHER)).toMatchObject({ publicAddress: null });
    // Taken away just now: none, whatever the server was built with.
    expect(addressFor(PATHS, ORG, SITE, null).publicAddress).toBe(null);
  });

  it("list_sites and create_site carry it", async () => {
    const service = {
      listMySites: () =>
        Promise.resolve({
          ok: true,
          value: [
            { organizationId: ORG, organizationName: "O", siteId: SITE, siteName: "A" },
            { organizationId: ORG, organizationName: "O", siteId: OTHER, siteName: "B" },
          ],
        }),
      createSite: (_c: unknown, request: { name: string }, options: { suggest?: boolean }) =>
        Promise.resolve({
          ok: true,
          value: {
            id: OTHER,
            organizationId: ORG,
            name: request.name,
            publicPath: options.suggest === true ? "invented-library" : null,
          },
        }),
    } as unknown as RecordService;
    const listed = await tool("list_sites").run(service, context, {}, PATHS);
    expect(listed).toMatchObject({
      ok: true,
      value: [
        { siteId: SITE, publicAddress: "https://oculus.example.org/archives/" },
        { siteId: OTHER, publicAddress: null },
      ],
    });
    const made = await tool("create_site").run(
      service,
      context,
      { name: "Invented Library" },
      PATHS,
    );
    expect(made).toMatchObject({
      ok: true,
      value: {
        publicPath: "invented-library",
        publicAddress: "https://oculus.example.org/invented-library/",
      },
    });
    const elsewhere = await tool("create_site").run(
      service,
      context,
      { name: "Invented Library" },
      HOSTS,
    );
    expect(elsewhere).toMatchObject({ ok: true, value: { publicPath: null, publicAddress: null } });
    if (elsewhere.ok) {
      expect((elsewhere.value as { noAddress: string }).noAddress).toMatch(/host of its own/);
    }
  });
});
