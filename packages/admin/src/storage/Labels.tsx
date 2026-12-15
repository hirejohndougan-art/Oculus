/**
 * Print labels (T-133d, D-383): a label sheet for chosen boxes, folders and
 * records, on Avery 5160, 5163 or 5164 stock, starting at any label on the
 * first sheet so a part-used sheet isn't wasted. The server draws the PDF
 * (POST /api/storage/labels); the browser only saves it. Staff-only.
 */
import { useState } from "react";
import { apiFile, problemText } from "../api";
import { Button, Note } from "../components/ui";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { t } from "../i18n";

/** The stocks the server offers (label-pdf.ts's LABEL_STOCKS), with labels a sheet. */
export const LABEL_STOCKS: readonly {
  readonly id: string;
  readonly label: string;
  readonly perSheet: number;
}[] = [
  { id: "avery-5160", label: 'Avery 5160: 30 a sheet, 1" x 2⅝"', perSheet: 30 },
  { id: "avery-5163", label: 'Avery 5163: 10 a sheet, 2" x 4"', perSheet: 10 },
  { id: "avery-5164", label: 'Avery 5164: 6 a sheet, 3⅓" x 4"', perSheet: 6 },
];

/** The most labels one sheet request takes (label-pdf.ts's MAX_LABELS). */
export const MAX_LABELS = 600;

export function LabelPrinter(props: {
  /** The legend: "Print labels for this box". */
  readonly title: string;
  readonly locationIds: readonly string[];
  readonly recordIds: readonly string[];
  /** What a label shows, in a sentence. */
  readonly help?: string;
  /** The saved file's name, without ".pdf". */
  readonly fileName?: string;
  /** Offer books' spine and pocket labels for the records (T-149d). */
  readonly books?: boolean;
}) {
  const [stock, setStock] = useState("avery-5160");
  const [start, setStart] = useState("1");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(false);
  const [kind, setKind] = useState<"" | "spine" | "pocket">("");
  const [layout, setLayout] = useState("item");
  const [credit, setCredit] = useState(false);
  const count = props.locationIds.length + props.recordIds.length;
  const perSheet = LABEL_STOCKS.find((s) => s.id === stock)?.perSheet ?? 30;

  async function print() {
    setProblem(null);
    const first = Number(start.trim());
    if (!Number.isInteger(first) || first < 1 || first > perSheet) {
      setProblem(`Start at a label from 1 to ${String(perSheet)}.`);
      return;
    }
    if (count === 0) {
      setProblem("Choose something to label first.");
      return;
    }
    if (count > MAX_LABELS) {
      setProblem(`At most ${String(MAX_LABELS)} labels at once. Choose fewer.`);
      return;
    }
    setBusy(true);
    try {
      const blob = await apiFile("/api/storage/labels", {
        type: "application/pdf",
        body: {
          labels: {
            stock,
            start: first,
            locationIds: props.locationIds,
            recordIds: props.recordIds,
            ...(qr && props.recordIds.length > 0 && kind === "" ? { qr: true } : {}),
            ...(kind === "" || props.recordIds.length === 0 ? {} : { book: kind }),
            ...(kind === "" && layout !== "item" && props.recordIds.length > 0 ? { layout } : {}),
            ...(kind === "" && layout === "exhibit" && credit && props.recordIds.length > 0
              ? { creditLine: true }
              : {}),
          },
        },
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      // Letters, digits, spaces and . _ - only, so any system saves it as named.
      const name = (props.fileName ?? "")
        .replace(/[^\p{L}\p{N} ._-]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80);
      link.download = `${name === "" ? "labels" : name}.pdf`;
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
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{props.title}</legend>
      {props.help === undefined ? null : <p>{props.help}</p>}
      <Choice
        label={t("admin.storage.labels.label_stock")}
        value={stock}
        options={LABEL_STOCKS}
        onChange={setStock}
      />
      <TextInput
        label={t("admin.storage.labels.start_at_label")}
        value={start}
        onChange={setStart}
        maxLength={2}
        help={`1 is the top left, counting across then down (1 to ${String(perSheet)}), so a part-used sheet can be finished.`}
      />
      {props.books === true && props.recordIds.length > 0 ? (
        <Choice
          label={t("labels.kind")}
          value={kind}
          options={[
            { id: "", label: t("labels.kind_usual") },
            { id: "spine", label: t("labels.kind_spine") },
            { id: "pocket", label: t("labels.kind_pocket") },
          ]}
          onChange={(v) => {
            setKind(v === "spine" || v === "pocket" ? v : "");
          }}
        />
      ) : null}
      {props.recordIds.length === 0 || kind !== "" ? null : (
        <Choice
          label={t("labels.layout")}
          value={layout}
          options={[
            { id: "item", label: t("labels.layout_item") },
            { id: "exhibit", label: t("labels.layout_exhibit") },
            { id: "tag", label: t("labels.layout_tag") },
          ]}
          onChange={setLayout}
        />
      )}
      {props.recordIds.length === 0 || kind !== "" || layout !== "exhibit" ? null : (
        <p>
          <label>
            <input
              type="checkbox"
              checked={credit}
              onChange={(e) => {
                setCredit(e.currentTarget.checked);
              }}
            />{" "}
            {t("labels.credit")}
          </label>
          <br />
          <span className={styles.meta}>{t("labels.credit_help")}</span>
        </p>
      )}
      {props.recordIds.length === 0 || kind !== "" ? null : (
        <p>
          <label>
            <input
              type="checkbox"
              checked={qr}
              onChange={(e) => {
                setQr(e.currentTarget.checked);
              }}
            />{" "}
            {t("labels.qr")}
          </label>
          <br />
          <span className={styles.meta}>{t("labels.qr_help")}</span>
        </p>
      )}
      <div className={styles.actions}>
        <Button variant="primary" onPress={() => void print()} isDisabled={busy || count === 0}>
          {count === 1
            ? t("admin.storage.labels.download_the_label_pdf")
            : `Download ${String(count)} labels (PDF)`}
        </Button>
      </div>
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </fieldset>
  );
}
