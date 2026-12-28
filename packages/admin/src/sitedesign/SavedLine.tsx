/** "Saved by itself, 8:02 PM" (S-2950), beside what saves so. */
import { t } from "../i18n";
import records from "../records/Records.module.css";
import type { SavesItself } from "./useSavesItself";

const timeOf = (iso: string): string =>
  new Date(iso).toLocaleTimeString(document.documentElement.lang || "en", { timeStyle: "short" });

export function SavedLine(props: { readonly saves: SavesItself }) {
  const { savedAt, saving, waiting, error, ready } = props.saves;
  const words = saving
    ? t("saves_itself.saving")
    : waiting && error !== null
      ? t("saves_itself.not_saved")
      : waiting
        ? t(ready ? "saves_itself.soon" : "saves_itself.needs")
        : savedAt === undefined
          ? t("saves_itself.will")
          : t("saves_itself.saved", { time: timeOf(savedAt) });
  return (
    <p role="status" className={records.meta}>
      {words}
    </p>
  );
}
