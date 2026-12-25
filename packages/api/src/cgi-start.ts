/**
 * What a one-request host starts (S-997, D-990): the build writes this file
 * as `cgi.bundle.js`, which index.php runs. Node keeps compiled code only for
 * files loaded after the cache is turned on, so this small file turns it on
 * and then loads the server, `cgi.app.bundle.js` beside it.
 */
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { useCompileCache } from "./compile-cache.js";

if (
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const server = new URL("./cgi.app.bundle.js", import.meta.url);
  useCompileCache(process.env);
  // The server answers only when it is the script that was run.
  process.argv[1] = fileURLToPath(server);
  await import(server.href);
}
