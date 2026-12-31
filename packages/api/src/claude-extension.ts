/**
 * The Claude Desktop extension (S-3410, D-1507): `packages/api/claude-desktop/
 * server.mjs` packed as an MCP bundle (`.mcpb`, a zip with a manifest) that
 * the Claude app installs with a double-click. Made when asked for, with this
 * Oculus's own address in it, and offered by the desktop version only: a
 * server on the web is reached as an ordinary connector.
 */
import { readFile } from "node:fs/promises";
import { writeZip } from "./update-zip.js";

const HERE = new URL("../claude-desktop/server.mjs", import.meta.url);
/** The icon, in the Oculus folder the desktop version runs from. */
const ICON = new URL("../../../design/icon/icon-512.png", import.meta.url);

/** The bundle's manifest (MCPB 0.3), for an Oculus at `origin`. */
export function extensionManifest(origin: string, version: string, icon: boolean) {
  return {
    manifest_version: "0.3",
    name: "oculus",
    display_name: "Oculus",
    version,
    description: "Lets Claude work in the Oculus on this computer, and add photos and files to it.",
    long_description:
      "Joins Claude to the Oculus running on this computer. Claude finds, makes and changes records, and adds photos and files from the folders you choose. You decide on Oculus's own page what Claude may do, and Claude asks before it publishes or deletes. Oculus must be open.",
    author: { name: "Oculus", url: "https://github.com/hirejohndougan-art/Oculus" },
    license: "MIT",
    ...(icon ? { icon: "icon.png" } : {}),
    server: {
      type: "node",
      entry_point: "server/index.mjs",
      mcp_config: {
        command: "node",
        args: ["${__dirname}/server/index.mjs", "${user_config.folders}"],
        env: { OCULUS_ADDRESS: "${user_config.address}" },
      },
    },
    tools_generated: true,
    compatibility: { platforms: ["win32", "darwin"], runtimes: { node: ">=18.0.0" } },
    user_config: {
      folders: {
        type: "directory",
        title: "Folders with your photos and files",
        description: "Claude can add files to Oculus from these folders, and from nowhere else.",
        multiple: true,
        required: false,
        default: ["${HOME}/Pictures"],
      },
      address: {
        type: "string",
        title: "Oculus's address on this computer",
        description: "Leave this as it is, unless you changed the port Oculus uses.",
        required: false,
        default: origin,
      },
    },
  };
}

/** The bundle's bytes. */
export async function claudeExtension(origin: string, version: string): Promise<Buffer> {
  const icon = await readFile(ICON).catch(() => undefined);
  // An extension's version is numbers; a copy from GitHub may have none of its own.
  const own = /^\d+\.\d+\.\d+$/.test(version) ? version : "1.0.0";
  return writeZip([
    {
      name: "manifest.json",
      data: Buffer.from(
        `${JSON.stringify(extensionManifest(origin, own, icon !== undefined), null, 2)}\n`,
      ),
    },
    { name: "server/index.mjs", data: await readFile(HERE) },
    ...(icon === undefined ? [] : [{ name: "icon.png", data: icon }]),
  ]);
}
