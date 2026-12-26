/**
 * Choosing one of a site's pages, exhibits or global blocks by typing a few
 * letters of its name or address (T-208c): the first matches are listed and
 * the server finds the rest, so it works the same with ten and with ten
 * thousand. A labelled combo box (React Aria), by keyboard and screen reader
 * as the other pick lists.
 */
import { useEffect, useRef, useState } from "react";
import {
  Button as AriaButton,
  ComboBox,
  FieldError,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
  Text,
} from "react-aria-components";
import { ChooseMark } from "../components/ui";
import ui from "../components/ui.module.css";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import styles from "./SiteDesign.module.css";
import { usePartList, usePartNames, useSettled, type PartKind } from "./pageLists";

/** How many are offered at a time; typing narrows them. */
const OFFERED = 20;
/** With some of them left out, more are read at once, and more again while fewer than this are left to offer. */
const READ_WITH_SOME_OUT = 100;
const ENOUGH = 5;

/** One made on this screen and not saved yet, which the server doesn't know. */
export interface FreshPart {
  readonly id: string;
  readonly name: string;
  readonly address?: string;
}

const labelOf = (p: FreshPart): string =>
  p.address === undefined ? p.name : `${p.name} (${p.address})`;

export function PartPicker(props: {
  readonly siteId: string;
  readonly kind: PartKind;
  readonly label: string;
  readonly help?: string;
  /** The chosen one's ID, or "". */
  readonly value: string;
  readonly fresh?: readonly FreshPart[];
  /** Not offered: already used, or being taken off. */
  readonly without?: readonly string[];
  readonly errors?: readonly string[];
  /** Words to put in when the chosen one is gone. */
  readonly gone?: string;
  readonly onChange: (id: string, part: FreshPart | undefined) => void;
}) {
  const { siteId, value, fresh = [], without = [] } = props;
  const [typed, setTyped] = useState<string>();
  const [open, setOpen] = useState(false);
  /** The one chosen here last, so the field says its name at once, without asking for it. */
  const [picked, setPicked] = useState<FreshPart>();
  /** Its words, which the combo box then puts in the field itself: not typed by anyone. */
  const put = useRef<string>(undefined);
  const here = [...fresh, ...(picked === undefined ? [] : [picked])].find((p) => p.id === value);
  const known = usePartNames(siteId, here === undefined ? [value] : []);
  const chosen = here ?? known.names.get(value);
  const words = (typed ?? "").trim();
  const settled = useSettled(words);
  const list = usePartList(
    siteId,
    { kind: props.kind, ...(settled === "" ? {} : { find: settled }) },
    {
      enabled: open || typed !== undefined,
      limit: without.length === 0 ? OFFERED : READ_WITH_SOME_OUT,
    },
  );
  const has = (p: FreshPart) => labelOf(p).toLowerCase().includes(words.toLowerCase());
  const offered: readonly FreshPart[] = [
    ...fresh.filter(has),
    // The last answer stays while the next is on its way: what no longer matches isn't offered,
    // so a quick Enter never chooses it.
    ...list.parts.filter((p) => has(p) && !fresh.some((f) => f.id === p.id)),
  ].filter((p) => !without.includes(p.id));
  // An exhibit can have hundreds of pages, none of them offered again: the ones after them are (T-208d).
  const { more, loadingMore, showMore, parts } = list;
  const short = open && more && !loadingMore && offered.length < ENOUGH;
  const next = useRef(showMore);
  useEffect(() => {
    next.current = showMore;
  });
  useEffect(() => {
    if (short) next.current();
  }, [short, parts.length]);
  const shown =
    chosen !== undefined
      ? labelOf(chosen)
      : value !== "" && known.loaded
        ? (props.gone ?? t("part_picker.gone"))
        : "";
  const invalid = props.errors !== undefined && props.errors.length > 0;
  const left = list.total - list.parts.length;
  return (
    <ComboBox
      className={`${records.select} ${styles.picker}`}
      items={offered}
      inputValue={typed ?? shown}
      value={value === "" ? null : value}
      allowsEmptyCollection
      menuTrigger="focus"
      isInvalid={invalid}
      validationBehavior="aria"
      onOpenChange={setOpen}
      onInputChange={(next) => {
        if (next === put.current) {
          put.current = undefined;
          setTyped(undefined);
        } else if (next !== shown) setTyped(next);
      }}
      onChange={(key) => {
        if (key === null) return;
        const part = offered.find((p) => p.id === key);
        setPicked(part);
        put.current = part === undefined ? undefined : labelOf(part);
        setTyped(undefined);
        props.onChange(String(key), part);
      }}
      onBlur={() => {
        // Words that chose nothing go: the field says what is chosen.
        setTyped(undefined);
      }}
    >
      <Label className={ui.label}>{props.label}</Label>
      <div className={styles.pickerField}>
        <Input className={ui.input} placeholder={t("part_picker.type")} spellCheck={false} />
        <AriaButton className={styles.pickerButton}>
          <ChooseMark />
        </AriaButton>
      </div>
      {props.help === undefined ? null : (
        <Text slot="description" className={ui.help}>
          {props.help}
        </Text>
      )}
      <FieldError className={ui.error}>{invalid ? props.errors.join(" ") : null}</FieldError>
      <Popover className={records.popover}>
        <ListBox<FreshPart>
          className={records.listbox}
          renderEmptyState={() => (
            <p className={styles.pickerNote}>
              {list.loaded && !more && settled === words
                ? t("part_picker.none")
                : t("common.loading")}
            </p>
          )}
        >
          {(p) => (
            <ListBoxItem id={p.id} textValue={labelOf(p)} className={records.option}>
              {labelOf(p)}
            </ListBoxItem>
          )}
        </ListBox>
        {left > 0 ? (
          <p className={styles.pickerNote}>{t("part_picker.more", { count: left })}</p>
        ) : null}
      </Popover>
    </ComboBox>
  );
}
