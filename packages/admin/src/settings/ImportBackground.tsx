/**
 * What is said of an import the web host's background job does (S-1468):
 * where Oculus runs once for each request, nothing else can go on for long.
 */
import { Note } from "../components/ui";
import { t } from "../i18n";

/** How often a running import is asked about: less often when it moves only every few minutes. */
export const importEvery = (job: { readonly background?: boolean } | null | undefined): number =>
  job?.background === true ? 15_000 : 2000;

export function ImportBackground(props: { readonly job: { readonly background?: boolean } }) {
  return props.job.background === true ? <Note tone="blue">{t("import.background")}</Note> : null;
}
