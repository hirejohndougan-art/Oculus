// The admin's build (D-073, D-227): React with Babel (@vitejs/plugin-react) on the
// pinned Vite 7; SWC needs /proc, which shared hosts hide, so the admin
// couldn't be built there. In
// development the Vite server forwards /api to Fastify on 127.0.0.1 with
// changeOrigin off, so the browser sees one origin and the Origin, Host,
// cookie and CSRF checks run unchanged (list http://localhost:5173 in
// OCULUS_ORIGINS and OCULUS_ADMIN_ORIGIN).
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { wordsByScreen } from "./words-plugin";

/**
 * The Oculus icon (T-109, D-219): copied from design/icon/ into the build,
 * with the app manifest, and served the same way by the dev server.
 */
function oculusIcons(): Plugin {
  const root = new URL("../../", import.meta.url);
  const list = JSON.parse(readFileSync(new URL("scripts/icons.json", root), "utf8")) as {
    readonly adminIcons: readonly string[];
    readonly adminManifest: unknown;
  };
  const files = (): [string, Uint8Array | string][] => [
    ...list.adminIcons.map((n): [string, Uint8Array] => [
      n,
      readFileSync(new URL(`design/icon/${n}`, root)),
    ]),
    ["manifest.webmanifest", JSON.stringify(list.adminManifest, null, 2) + "\n"],
  ];
  return {
    name: "oculus-icons",
    generateBundle() {
      for (const [fileName, source] of files()) {
        this.emitFile({ type: "asset", fileName, source });
      }
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const found = files().find(([name]) => request.url === `/${name}`);
        if (found === undefined) {
          next();
          return;
        }
        response.setHeader(
          "content-type",
          found[0].endsWith(".svg")
            ? "image/svg+xml"
            : found[0].endsWith(".ico")
              ? "image/x-icon"
              : found[0].endsWith(".webmanifest")
                ? "application/manifest+json"
                : "image/png",
        );
        response.end(found[1]);
      });
    },
  };
}

/**
 * React Aria's stylesheet (public/react-aria.css) linked at its content's
 * version (S-186a, D-254): its name never changes, so on shared hosting,
 * where the web server serves it with a year's caching (D-228), a browser
 * would otherwise keep an old copy after an update. A new version is a new
 * address.
 */
function versionedPublicStyles(): Plugin {
  return {
    name: "oculus-versioned-public-styles",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const css = readFileSync(new URL("public/react-aria.css", import.meta.url));
        const version = createHash("sha256").update(css).digest("hex").slice(0, 16);
        const link = 'href="/react-aria.css"';
        if (!html.includes(link)) throw new Error("index.html no longer links /react-aria.css");
        return html.replace(link, `href="/react-aria.css?v=${version}"`);
      },
    },
  };
}

export default defineConfig({
  plugins: [
    // Each screen's words come with it (S-553); before React's, which compiles the files.
    wordsByScreen({
      src: fileURLToPath(new URL("src", import.meta.url)),
      catalogs: async () => {
        const { EN_BASE, TRANSLATED_LANGUAGES } = await import("@oculus/core/i18n");
        const { loadEnglishAdmin, loadWholeCatalog } = await import("@oculus/core/all-words");
        const others = await Promise.all(
          TRANSLATED_LANGUAGES.map(
            async (tag) => [tag, (await loadWholeCatalog(tag)) ?? {}] as const,
          ),
        );
        return {
          english: { ...(await loadEnglishAdmin()), ...EN_BASE },
          others: Object.fromEntries(others),
        };
      },
    }),
    react(),
    oculusIcons(),
    versionedPublicStyles(),
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // No inline scripts or styles anywhere: the admin's CSP allows 'self' only.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    sourcemap: false,
    // React, the router, Query and React Aria come to about 190 KB gzipped (D-073).
    chunkSizeWarningLimit: 700,
  },
  server: {
    host: "localhost",
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:3000", changeOrigin: false },
    },
  },
});
