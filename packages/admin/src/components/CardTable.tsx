/**
 * A table that turns into one card a row on a phone (S-3650): the first cell
 * is the card's title, and every other cell says its column's name before it,
 * read from the table's own head, so no row has to repeat the names.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import styles from "./CardTable.module.css";

/** Gives each cell its column's name; a column whose head is only for screen readers has none to show. */
export function nameCells(table: HTMLTableElement) {
  const heads = [...(table.tHead?.rows[0]?.cells ?? [])].map((h) =>
    h.querySelector(".visually-hidden") === null ? (h.textContent ?? "").trim() : "",
  );
  for (const body of table.tBodies) {
    for (const row of body.rows) {
      let at = 0;
      for (const cell of row.cells) {
        const name = cell.colSpan > 1 ? "" : (heads[at] ?? "");
        if (name === "") delete cell.dataset.column;
        else if (cell.dataset.column !== name) cell.dataset.column = name;
        at += cell.colSpan;
      }
    }
  }
}

export function CardTable(props: {
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const table = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => {
    if (table.current !== null) nameCells(table.current);
  });
  return (
    <table ref={table} className={`${props.className ?? ""} ${styles.cards}`.trim()}>
      {props.children}
    </table>
  );
}
