// Shared test fixture (not exported from the package): a template registry
// from templates known to be valid, for tests that used to pass a lookup
// function (removed by T-012b, D-029).
import { indexTemplates, type FieldTemplate, type TemplateRegistry } from "./index.js";

/** The registry of `templates`; throws if `indexTemplates` refuses them. */
export function registryOf(...templates: readonly FieldTemplate[]): TemplateRegistry {
  const made = indexTemplates(templates);
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  return made.value;
}
