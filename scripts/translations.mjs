// Volunteer translations (T-139d, first part): a file to translate and a check
// of the file that comes back. Needs the core build (`npm run build -w @oculus/core`).
//
//   node scripts/translations.mjs export es > es.json   (English with Spanish so far)
//   node scripts/translations.mjs check es.json         (what passes, what is refused)
//
// Nothing is installed: a reviewer reads what passes, and only a change in
// the repository (packages/core/src/catalogs/) ships it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const core = new globalThis.URL("../packages/core/dist/i18n.js", import.meta.url);
const { EN, exportTranslations, importTranslations, loadCatalog } = await import(core.href);

const [command, argument] = process.argv.slice(2);
if (command === "export" && argument !== undefined) {
  process.stdout.write(exportTranslations(argument, EN, (await loadCatalog(argument)) ?? {}));
} else if (command === "check" && argument !== undefined) {
  const result = importTranslations(readFileSync(argument, "utf8"), EN);
  for (const problem of result.problems) console.error(problem);
  if (result.ok) {
    console.log(
      `${result.language}: ${String(Object.keys(result.catalog).length)} messages pass, ${String(result.untranslated)} not translated yet, ${String(result.problems.length)} refused.`,
    );
  }
  process.exit(result.ok && result.problems.length === 0 ? 0 : 1);
} else {
  console.error(`Usage: node ${fileURLToPath(import.meta.url)} export <language> | check <file>`);
  process.exit(2);
}
