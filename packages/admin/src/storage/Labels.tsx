/**
 * Print labels (T-133d, D-383): a label sheet for chosen boxes, folders and
 * records, on Avery 5160, 5163 or 5164 stock, starting at any label on the
 * first sheet so a part-used sheet isn't wasted. The server draws the PDF
 * (POST /api/storage/labels); the browser only saves it. Staff-only.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, apiFile, problemText } from "../api";
import { useMe } from "../frame/useMe";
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
  {
    id: "avery-5160",
    get label() {
      return t("admin.storage.labels.avery_5160_30_a_sheet_1");
    },
    perSheet: 30,
  },
  {
    id: "avery-5163",
    get label() {
      return t("admin.storage.labels.avery_5163_10_a_sheet_2");
    },
    perSheet: 10,
  },
  {
    id: "avery-5164",
    get label() {
      return t("admin.storage.labels.avery_5164_6_a_sheet_3");
    },
    perSheet: 6,
  },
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
  /** A saved set whose records the server adds, those the person may see (T-166). */
  readonly setId?: string;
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
  // A set's records are counted by the server, which reads the set as the person may see it.
  const fromSet = props.setId !== undefined && props.setId !== "";
  const withRecords = props.recordIds.length > 0 || fromSet;
  const perSheet = LABEL_STOCKS.find((s) => s.id === stock)?.perSheet ?? 30;

  async function print() {
    setProblem(null);
    const first = Number(start.trim());
    if (!Number.isInteger(first) || first < 1 || first > perSheet) {
      setProblem(t("admin.storage.labels.start_at_a_label_from_1", { perSheet }));
      return;
    }
    if (count === 0 && !fromSet) {
      setProblem(t("admin.storage.labels.choose_something_to_label_first"));
      return;
    }
    if (count > MAX_LABELS) {
      setProblem(t("admin.storage.labels.at_most_max_labels_labels_at", { MAX_LABELS }));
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
            ...(fromSet ? { setId: props.setId } : {}),
            ...(qr && withRecords && kind === "" ? { qr: true } : {}),
            ...(kind === "" || props.recordIds.length === 0 ? {} : { book: kind }),
            ...(kind === "" && layout !== "item" && withRecords ? { layout } : {}),
            ...(kind === "" && layout === "exhibit" && credit && withRecords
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
        help={t("admin.storage.labels.1_is_the_top_left_counting", { perSheet })}
      />
      {props.books === true && withRecords ? (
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
      {!withRecords || kind !== "" ? null : (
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
      {!withRecords || kind !== "" || layout !== "exhibit" ? null : (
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
      {!withRecords || kind !== "" ? null : (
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
        <Button
          variant="primary"
          onPress={() => void print()}
          isDisabled={busy || (count === 0 && !fromSet)}
        >
          {fromSet
            ? t("labels.set_download")
            : t("admin.storage.labels.download_n_labels_pdf", { count })}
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

/**
 * Labels for a saved set (T-166, T-147): pick the site, then one of the sets
 * the person may use there (their own, or one shared with the site); the
 * server adds the set's records they may see. Fetched only when shown.
 */
export function SetLabels() {
  const me = useMe();
  const sites = me.data?.sites ?? [];
  const [siteId, setSiteId] = useState("");
  const [setId, setSetId] = useState("");
  const site = siteId !== "" ? siteId : (sites[0]?.siteId ?? "");
  const sets = useQuery({
    queryKey: ["record-sets", site],
    enabled: site !== "",
    queryFn: async () =>
      (await api<{ sets: { id: string; name: string }[] }>("/api/sets", { site })).sets,
  });
  // The storage screen doesn't depend on sets: no panel when they can't be listed.
  if (sites.length === 0 || sets.isError) return null;
  const chosen = (sets.data ?? []).find((s) => s.id === setId);
  return (
    <section className={styles.panel} aria-labelledby="set-labels-title">
      <h2 id="set-labels-title" className={styles.sectionTitle}>
        {t("labels.from_set_title")}
      </h2>
      {sites.length > 1 ? (
        <Choice
          label={t("labels.from_set_site")}
          value={site}
          options={sites.map((s) => ({ id: s.siteId, label: s.siteName }))}
          onChange={(v) => {
            setSiteId(v);
            setSetId("");
          }}
        />
      ) : null}
      {sets.data?.length === 0 ? (
        <p className={styles.meta}>{t("labels.from_set_none")}</p>
      ) : (
        <Choice
          label={t("labels.from_set_choose")}
          value={setId}
          options={(sets.data ?? []).map((s) => ({ id: s.id, label: s.name }))}
          onChange={setSetId}
        />
      )}
      {chosen === undefined ? null : (
        <LabelPrinter
          title={t("labels.set_title")}
          locationIds={[]}
          recordIds={[]}
          setId={chosen.id}
          fileName={chosen.name}
        />
      )}
    </section>
  );
}
