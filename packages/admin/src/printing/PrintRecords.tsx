/**
 * Print a record or a saved set (S-557): a full sheet, a 3 x 5 inch card or
 * a summary list, as a PDF the server draws (POST /api/record-sheets) and
 * the browser only saves. The server prints only what the person may see.
 * Loaded when shown (lazy.tsx). Staff only.
 */
import { useState } from "react";
import { apiFile, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { Choice } from "../records/controls";

/** The most records one PDF prints (record-sheet-pdf.ts's MAX_SHEET_RECORDS). */
export const MAX_PRINT = 100;

export type PrintTarget =
  { readonly recordId: string } | { readonly setId: string; readonly size: number };

/** Letters, digits, spaces and . _ - only, so any system saves it as named. */
export function printFileName(name: string): string {
  const safe = name
    .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${safe === "" ? "records" : safe}.pdf`;
}

export default function PrintRecords(props: {
  readonly target: PrintTarget;
  /** The record's title or the set's name. */
  readonly name: string;
  readonly siteId: string;
  /** Only its button until it is opened, for a row of buttons (S-930). */
  readonly bare?: boolean;
  /** Opened from a menu (T-204e): open from the start, and Close takes it away. */
  readonly onClose?: () => void;
}) {
  const { target } = props;
  const set = "setId" in target;
  const { onClose } = props;
  const [open, setOpen] = useState(onClose !== undefined);
  const [layout, setLayout] = useState(set ? "list" : "sheet");
  const [staff, setStaff] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  async function print() {
    setBusy(true);
    setProblem(undefined);
    try {
      const blob = await apiFile("/api/record-sheets", {
        type: "application/pdf",
        site: props.siteId,
        body: {
          layout,
          ...("setId" in target ? { setId: target.setId } : { recordIds: [target.recordId] }),
          staffDetails: staff,
        },
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = printFileName(props.name);
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 0);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      {...(props.bare === true && !open ? {} : { className: styles.panel })}
      aria-label={t("printing.title")}
    >
      <div className={styles.actions}>
        <Button
          variant="secondary"
          expanded={open}
          onPress={
            onClose ??
            (() => {
              setOpen(!open);
            })
          }
        >
          {onClose !== undefined
            ? t("printing.close")
            : set
              ? t("printing.open_set")
              : t("printing.open")}
        </Button>
      </div>
      {!open ? null : (
        <>
          <Choice
            label={t("printing.layout")}
            value={layout}
            options={["sheet", "card", "list"].map((l) => ({
              id: l,
              label: t(`printing.layout.${l}`),
            }))}
            onChange={setLayout}
          />
          <p>
            <label>
              <input
                type="checkbox"
                checked={staff}
                onChange={(e) => {
                  setStaff(e.currentTarget.checked);
                }}
              />{" "}
              {t("printing.staff")}
            </label>
            <br />
            <span className={styles.meta}>{t("printing.staff_help")}</span>
          </p>
          {"setId" in target && target.size > MAX_PRINT ? (
            <Note tone="blue">{t("printing.too_many", { most: MAX_PRINT })}</Note>
          ) : null}
          <Button isDisabled={busy} onPress={() => void print()}>
            {busy ? t("printing.making") : t("printing.download")}
          </Button>
          <div aria-live="polite">
            {problem === undefined ? null : (
              <Note tone="amber" alert>
                {problem}
              </Note>
            )}
          </div>
        </>
      )}
    </section>
  );
}
