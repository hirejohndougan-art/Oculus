/**
 * A finished inventory as a report to keep or print (S-501): a CSV of every
 * item with what was found, and the file's name. A cell a spreadsheet would
 * read as a formula is made text (`csvCell`, OWASP "CSV Injection"), so a
 * title or note can't run as one when the file is opened.
 */
import { csvCell } from "../accessions/printoutData";
import { localDayOf } from "../localDay";
import type { InventoryEntry, InventoryView } from "./queries";

/** The outcomes in the report's order: the ones to act on first. */
const ORDER: readonly InventoryEntry["outcome"][] = ["missing", "elsewhere", "pending", "in_place"];

export interface ReportWords {
  readonly columns: readonly string[];
  readonly outcome: Readonly<Record<InventoryEntry["outcome"], string>>;
  readonly deleted: string;
  readonly yes: string;
  /** Whose an item is when it isn't ours, or "". */
  readonly owner: (entry: InventoryEntry) => string;
}

/** The inventory as CSV: a header row, then one row per item, CRLF line ends. */
export function inventoryCsv(view: InventoryView, words: ReportWords): string {
  const rows = [...view.entries].sort(
    (a, b) => ORDER.indexOf(a.outcome) - ORDER.indexOf(b.outcome),
  );
  const lines = [
    [...words.columns],
    ...rows.map((e) => [
      e.title ?? words.deleted,
      e.recordId,
      words.outcome[e.outcome],
      e.expectedLabel ?? "",
      e.foundLabel ?? "",
      e.note ?? "",
      e.applied ? words.yes : "",
      words.owner(e),
    ]),
  ];
  return lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** The CSV's file name: the inventory's name made safe, and its day. */
export function inventoryFileName(view: InventoryView): string {
  const slug = view.name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .toLowerCase();
  const day = localDayOf(view.finishedAt ?? view.startedAt);
  return `inventory-${slug === "" ? "check" : slug}-${day}.csv`;
}

/** Hands the text to the browser as a file to save. */
export function downloadCsv(text: string, name: string): void {
  // The byte order mark lets spreadsheet programs read the file as UTF-8.
  const blob = new Blob(["﻿", text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}
