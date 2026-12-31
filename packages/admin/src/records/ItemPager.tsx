/**
 * Under the Items list (S-3500; John, 2026-12-30: "pagination at the bottom
 * doesn't show how many pages or let me skip to a page by entering a
 * number"): First, Previous, the page's number to type, how many there are,
 * Next, Last, and how many records a page holds.
 */
import { useState } from "react";
import { Input, Label, TextField } from "react-aria-components";
import { Button } from "../components/ui";
import ui from "../components/ui.module.css";
import { t } from "../i18n";
import { Choice } from "./controls";
import { PAGE_SIZES } from "./itemPages";
import styles from "./ItemPager.module.css";

export default function ItemPager(props: {
  readonly page: number;
  readonly pages: number;
  readonly size: number;
  readonly onPage: (page: number) => void;
  readonly onSize: (size: number) => void;
}) {
  const { page, pages, onPage } = props;
  // What is typed counts only on the page it was typed on; another page says its own number.
  const [entry, setEntry] = useState({ on: page, text: String(page) });
  const typed = entry.on === page ? entry.text : String(page);
  const setTyped = (text: string) => {
    setEntry({ on: page, text });
  };
  const go = () => {
    const wanted = Number(typed.trim());
    // Not a number: back to where the list is. Past either end: that end.
    if (!/^[0-9]{1,9}$/.test(typed.trim())) {
      setTyped(String(page));
      return;
    }
    const to = Math.min(pages, Math.max(1, wanted));
    setTyped(String(to));
    if (to !== page) onPage(to);
  };
  const step = (words: string, to: number) => (
    <Button
      variant="secondary"
      isDisabled={to < 1 || to > pages || to === page}
      onPress={() => {
        onPage(to);
      }}
    >
      {words}
    </Button>
  );
  return (
    <nav className={styles.pager} aria-label={t("admin.records.item_list.pages")}>
      {step(t("items.pager.first"), 1)}
      {step(t("admin.records.item_list.previous_page"), page - 1)}
      <form
        className={styles.goto}
        onSubmit={(event) => {
          event.preventDefault();
          go();
        }}
      >
        <TextField className={styles.number} value={typed} onChange={setTyped} onBlur={go}>
          <Label>{t("items.pager.page")}</Label>
          <Input className={ui.input} inputMode="numeric" autoComplete="off" maxLength={9} />
        </TextField>
        <span>{t("items.pager.of", { pages })}</span>
        <Button type="submit" variant="secondary">
          {t("items.pager.go")}
        </Button>
      </form>
      {step(t("admin.records.item_list.next_page"), page + 1)}
      {step(t("items.pager.last"), pages)}
      <Choice
        className={styles.size}
        label={t("items.pager.size")}
        value={String(props.size)}
        onChange={(size) => {
          props.onSize(Number(size));
        }}
        options={PAGE_SIZES.map((n) => ({ id: String(n), label: String(n) }))}
      />
    </nav>
  );
}
