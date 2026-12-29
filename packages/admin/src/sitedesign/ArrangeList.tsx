/**
 * A short list of elements put in order (T-206a, T-205e): dragged by the
 * six dots with a mouse, pen or finger; moved with the arrow keys while the
 * dots have the focus; or moved with the up and down buttons. A locked one
 * has a button that says why it can't be taken out, and no Remove.
 */
import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Button } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import styles from "./ArrangeList.module.css";

export interface Arranged {
  readonly id: string;
  readonly name: string;
  /** Why it can't be taken out; one with none can be. */
  readonly locked?: string;
  /** More about it, under its name. */
  readonly more?: ReactNode;
  /** Another button of its own, beside those that move it (S-3180). */
  readonly beside?: ReactNode;
  /** Under the whole row: the question asked before it is taken out. */
  readonly below?: ReactNode;
}

/** Drawn, not a character: the buttons' names say what they do. */
function Arrow(props: { readonly d: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d={props.d} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function ArrangeList(props: {
  readonly label: string;
  readonly items: readonly Arranged[];
  readonly onMove: (from: number, to: number) => void;
  /** Left out where nothing can be taken out. */
  readonly onRemove?: (id: string) => void;
  /** `onRemove` only asks: nothing is said to be out yet (S-3180). */
  readonly asksFirst?: boolean;
}) {
  const { items, onMove, onRemove, asksFirst = false } = props;
  const idBase = useId();
  const [said, setSaid] = useState("");
  const move = (from: number, to: number) => {
    onMove(from, to);
    const name = items[from]?.name ?? "";
    setSaid(t("admin.sitedesign.arrange.moved", { name, place: to + 1, count: items.length }));
  };
  const list = useRef<HTMLOListElement>(null);
  /** The one being dragged and where it would go, by place. */
  const [drag, setDrag] = useState<{ readonly from: number; readonly to: number }>();
  /** The place in the list at this height: that of the row whose middle it hasn't passed. */
  const placeAt = (y: number, from: number): number => {
    const rows = [...(list.current?.children ?? [])];
    const passed = rows.filter((row, index) => {
      const box = row.getBoundingClientRect();
      return index !== from && y > box.top + box.height / 2;
    });
    return passed.length;
  };
  const grip = (from: number) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ from, to: from });
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      if (drag !== undefined) setDrag({ from, to: placeAt(event.clientY, from) });
    },
    onPointerUp: () => {
      if (drag !== undefined && drag.to !== drag.from) move(drag.from, drag.to);
      setDrag(undefined);
    },
    onPointerCancel: () => {
      setDrag(undefined);
    },
    onKeyDown: (event: KeyboardEvent) => {
      const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
      if (by === 0) return;
      event.preventDefault();
      if (from + by >= 0 && from + by < items.length) move(from, from + by);
    },
  });
  /** The line that shows where a dragged one would go. */
  const lineAt = (index: number): string | undefined => {
    if (drag === undefined || drag.to === drag.from || index !== drag.to) return undefined;
    return drag.to < drag.from ? "before" : "after";
  };
  return (
    <>
      <ol ref={list} aria-label={props.label} className={styles.list}>
        {items.map((item, index) => (
          <li
            key={item.id}
            className={styles.row}
            data-dragging={drag?.from === index ? "" : undefined}
            data-drop={lineAt(index)}
          >
            <button
              type="button"
              className={styles.grip}
              aria-label={t("admin.sitedesign.arrange.drag", { name: item.name })}
              aria-describedby={`${idBase}-help`}
              {...grip(index)}
            >
              <svg width="12" height="18" viewBox="0 0 12 18" aria-hidden="true">
                {[3, 9, 15].flatMap((y) =>
                  [3, 9].map((x) => (
                    <circle key={`${String(x)}-${String(y)}`} cx={x} cy={y} r="1.6" />
                  )),
                )}
              </svg>
            </button>
            <div className={styles.name}>
              <strong>{item.name}</strong>
              {item.more}
            </div>
            <div className={styles.buttons}>
              {item.locked === undefined ? null : (
                <Button
                  variant="secondary"
                  aria-label={t("admin.sitedesign.arrange.why_locked", { name: item.name })}
                  onPress={() => {
                    setSaid(item.locked ?? "");
                  }}
                >
                  {t("admin.sitedesign.arrange.locked")}
                </Button>
              )}
              <Button
                variant="secondary"
                aria-label={t("admin.sitedesign.arrange.up", { name: item.name })}
                isDisabled={index === 0}
                onPress={() => {
                  move(index, index - 1);
                }}
              >
                <Arrow d="M6 11V1M2 5l4-4 4 4" />
              </Button>
              <Button
                variant="secondary"
                aria-label={t("admin.sitedesign.arrange.down", { name: item.name })}
                isDisabled={index === items.length - 1}
                onPress={() => {
                  move(index, index + 1);
                }}
              >
                <Arrow d="M6 1v10M2 7l4 4 4-4" />
              </Button>
              {item.beside}
              {item.locked !== undefined || onRemove === undefined ? null : (
                <Button
                  variant="secondary"
                  aria-label={t("admin.sitedesign.arrange.remove_label", { name: item.name })}
                  onPress={() => {
                    onRemove(item.id);
                    setSaid(
                      asksFirst ? "" : t("admin.sitedesign.arrange.removed", { name: item.name }),
                    );
                  }}
                >
                  {t("admin.sitedesign.arrange.remove")}
                </Button>
              )}
            </div>
            {item.below === undefined ? null : <div className={styles.below}>{item.below}</div>}
          </li>
        ))}
      </ol>
      <p className={records.meta} id={`${idBase}-help`}>
        {t("admin.sitedesign.arrange.help")}
      </p>
      <p className={records.meta} role="status">
        {said}
      </p>
    </>
  );
}
