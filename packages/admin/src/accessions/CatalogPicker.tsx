/**
 * Find a record in the catalog for an accession (T-073c1): the donor (an
 * agent) or a record cataloged from it. Searches the items list's route
 * (`GET /api/records?q=`, every whole site the person sees, no working
 * site named) when the person asks, never while they type, and lists what
 * it found to choose from. Enter in the search box searches; it never
 * saves the accession form around it. The server still checks every
 * record an accession names (D-114): the picker only fills in the ID and
 * the name.
 */
import { useId, useState } from "react";
import { problemText } from "../api";
import { Button } from "../components/ui";
import ui from "../components/ui.module.css";
import styles from "../records/Records.module.css";
import { searchCatalog, type CatalogHit } from "./queries";
import { t } from "../i18n";

/** The most results shown for one search. */
export const PICKER_LIMIT = 10;

const RECORDS = ["object", "archival_unit", "digital_asset", "place", "event"] as const;

export function CatalogPicker(props: {
  /** The search box's label, e.g. "Find the donor in the catalog". */
  readonly label: string;
  /** Agents only (a donor), or everything but agents (records cataloged from it). */
  readonly want: "agent" | "record";
  /** These kinds of record only, instead of `want`'s (T-186). */
  readonly kinds?: readonly string[] | undefined;
  /** What the search box holds at first. */
  readonly start?: string;
  /** Where to open a result in a new tab, to tell two of the same name apart. */
  readonly openAt?: (hit: CatalogHit) => string | undefined;
  readonly onChoose: (hit: CatalogHit) => void;
  /** The verb on each result's button, e.g. "Choose" or "Add". */
  readonly verb: string;
}) {
  const id = useId();
  const [text, setText] = useState(props.start ?? "");
  const [hits, setHits] = useState<readonly CatalogHit[] | undefined>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function search() {
    const q = text.trim();
    if (q === "" || busy) {
      if (q === "") setMessage(t("admin.accessions.catalog_picker.type_a_name_or_title_to"));
      return;
    }
    setBusy(true);
    setMessage(t("admin.accessions.catalog_picker.searching"));
    try {
      const wanted = props.kinds ?? [];
      const kinds = wanted.length > 0 ? wanted : props.want === "agent" ? ["agent"] : RECORDS;
      const found = (await searchCatalog(q, kinds)).filter((hit) => kinds.includes(hit.kind));
      const shown = found.slice(0, PICKER_LIMIT);
      setHits(shown);
      setMessage(
        shown.length === 0
          ? t("admin.accessions.catalog_picker.nothing_found_for_value", { value: q })
          : t("admin.accessions.catalog_picker.shown_number_found_for_value", {
              shown: shown.length,
              value: q,
            }),
      );
    } catch (error) {
      setHits(undefined);
      setMessage(
        t("admin.accessions.catalog_picker.the_search_didn_t_work_problem", {
          problem: problemText(error),
        }),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`${ui.field} ${styles.wide}`}>
      <label htmlFor={id} className={ui.label}>
        {props.label}
      </label>
      <div className={styles.actions}>
        <input
          id={id}
          type="search"
          className={ui.input}
          value={text}
          spellCheck={false}
          maxLength={200}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            // Search, never submit the accession form around it.
            if (event.key === "Enter") {
              event.preventDefault();
              void search();
            }
          }}
        />
        <Button variant="secondary" isDisabled={busy} onPress={() => void search()}>
          {t("admin.accessions.catalog_picker.search")}
        </Button>
      </div>
      <p role="status" className={styles.meta}>
        {message}
      </p>
      {hits === undefined || hits.length === 0 ? null : (
        <ul
          className={styles.meta}
          aria-label={t("admin.accessions.catalog_picker.results_props", { props: props.label })}
        >
          {hits.map((hit) => (
            <li key={hit.recordId}>
              <Button
                variant="link"
                onPress={() => {
                  props.onChoose(hit);
                  setHits(undefined);
                  setMessage(
                    t("admin.accessions.catalog_picker.chose_title", { title: hit.title }),
                  );
                }}
              >
                {props.verb} {hit.title}
              </Button>
              {props.openAt?.(hit) === undefined ? null : (
                <>
                  {" "}
                  <a href={props.openAt(hit)} target="_blank" rel="noreferrer">
                    {t("admin.accessions.catalog_picker.open", { title: hit.title })}
                  </a>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
