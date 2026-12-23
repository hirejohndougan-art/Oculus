// Volunteer translations (T-139d, first part): a file to translate and a check
// of the file that comes back. Needs the core build (`npm run build -w @oculus/core`).
//
//   node scripts/translations.mjs export es > es.json   (English with Spanish so far)
//   node scripts/translations.mjs check es.json         (what passes, what is refused)
//   node scripts/translations.mjs diff es.json          (what the file would add or change)
//
// Nothing is installed: a reviewer reads what passes, and only a change in
// the repository (packages/core/src/catalogs/) ships it.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const core = (name) => new globalThis.URL(`../packages/core/dist/${name}.js`, import.meta.url).href;
const { exportTranslations, importTranslations, translationChanges } = await import(core("i18n"));
const { ALL_ENGLISH: EN, loadWholeCatalog: loadCatalog } = await import(core("all-words"));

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
} else if (command === "diff" && argument !== undefined) {
  const result = importTranslations(readFileSync(argument, "utf8"), EN);
  if (!result.ok) {
    for (const problem of result.problems) console.error(problem);
    process.exit(1);
  }
  const changes = translationChanges(
    EN,
    (await loadCatalog(result.language)) ?? {},
    result.catalog,
  );
  for (const c of changes) {
    console.log(
      `${c.key}\n  English: ${c.english}\n  Now:     ${c.before ?? "(none)"}\n  Proposed: ${c.after}\n`,
    );
  }
  console.log(
    `${result.language}: ${String(changes.length)} messages would change; ${String(result.problems.length)} refused.`,
  );
} else {
  console.error(
    `Usage: node ${fileURLToPath(import.meta.url)} export <language> | check <file> | diff <file>`,
  );
  process.exit(2);
}
