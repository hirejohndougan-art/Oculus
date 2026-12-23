/**
 * A sentence with a link, a value in bold or a mark inside it (S-465): `tx`
 * gives the message of `t()` with an element where the message names it, so a
 * translator can put the element anywhere in the sentence.
 *
 *   tx("sites.none", { link: <TextLink href="/sites">{t("sites.link")}</TextLink> })
 *   // "sites.none": "There is no such site. {link} first."
 */
import { Fragment, isValidElement, type ReactNode } from "react";
import type { MessageValue } from "@oculus/core/i18n";
import { t } from "./i18n";

// Private-use characters no message has, around an element's place in the text.
const OPEN = "\uE000";
const CLOSE = "\uE001";
const PLACES = /\uE000(\d+)\uE001/;

export function tx(
  key: string,
  values: Readonly<Record<string, ReactNode | MessageValue>>,
): ReactNode {
  const nodes: ReactNode[] = [];
  const words = Object.fromEntries(
    Object.entries(values).map(([name, value]): [string, MessageValue] => {
      if (typeof value === "string" || typeof value === "number" || value instanceof Date) {
        return [name, value];
      }
      if (value === undefined || value === null || typeof value === "boolean") return [name, ""];
      nodes.push(value);
      return [name, `${OPEN}${String(nodes.length - 1)}${CLOSE}`];
    }),
  );
  // Split by a pattern with one group: words and places take turns.
  return t(key, words)
    .split(PLACES)
    .map((piece, i) => {
      const shown = i % 2 === 0 ? piece : nodes[Number(piece)];
      return isValidElement(shown) ? <Fragment key={i}>{shown}</Fragment> : shown;
    });
}
