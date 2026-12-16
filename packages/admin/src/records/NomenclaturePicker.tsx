/**
 * The Object name field's Nomenclature picker (S-558b, D-588): search the
 * Nomenclature 4.0 terms the install has loaded (`GET /api/nomenclature`),
 * pick one to put its label and URI in the field and its category, class
 * and sub-class in the template's fields for them (where it has them). A
 * name not in the list is simply typed in the field and kept as a local
 * term. When no terms are loaded it says how to load them. The attribution
 * CC BY 4.0 asks for is shown beside it.
 *
 * Loaded only when an Object name field is shown (its own chunk); the terms
 * come from the server per search, never with the admin.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button } from "../components/ui";
import { TextInput } from "./controls";
import styles from "./Records.module.css";
import { t } from "../i18n";

export interface NomenclatureMatch {
  readonly id: number;
  readonly uri: string;
  readonly label: string;
  readonly level: string;
  readonly category: string | null;
  readonly className: string | null;
  readonly subClass: string | null;
}

interface Search {
  readonly termCount: number;
  readonly loadedAt: string | null;
  readonly matches: readonly NomenclatureMatch[];
}

/** The hierarchy above a term, as words: "Category › Class › Sub-class". */
export function hierarchyOf(m: NomenclatureMatch): string {
  return [m.category, m.className, m.subClass]
    .filter((p): p is string => p !== null && p !== "")
    .join(" › ");
}

export function NomenclaturePicker(props: {
  readonly fieldLabel: string;
  /** What the field holds now, to search for at first. */
  readonly words: string;
  readonly isReadOnly: boolean;
  readonly onPick: (match: NomenclatureMatch) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(props.words);
  const [asked, setAsked] = useState<string | undefined>();
  // What the field already holds is matched as an older name might be
  // (S-558c: "Jar, Water" to the 4.0 terms it most likely is); words typed
  // in the box are searched.
  const [likely, setLikely] = useState(false);
  const search = useQuery({
    queryKey: ["nomenclature", likely ? "match" : "search", asked],
    enabled: asked !== undefined,
    queryFn: async (): Promise<Search> => {
      if (!likely) {
        return api<Search>(
          `/api/nomenclature?${new URLSearchParams({ q: asked ?? "" }).toString()}`,
        );
      }
      const matched = await api<{
        termCount: number;
        names: { matches: NomenclatureMatch[] }[];
      }>("/api/nomenclature/match", { method: "POST", body: { names: [asked ?? ""] } });
      return {
        termCount: matched.termCount,
        loadedAt: null,
        matches: matched.names[0]?.matches ?? [],
      };
    },
  });
  if (props.isReadOnly) return null;
  if (!open) {
    return (
      <div>
        <Button
          variant="link"
          onPress={() => {
            setOpen(true);
            setTyped(props.words);
            if (props.words.trim() !== "") {
              setLikely(true);
              setAsked(props.words.trim());
            }
          }}
        >
          {t("nomenclature.open", { field: props.fieldLabel })}
        </Button>
      </div>
    );
  }
  const data = search.data;
  return (
    <div
      className={styles.panel}
      role="group"
      aria-label={t("nomenclature.group", { field: props.fieldLabel })}
    >
      {/* Inside the record's own form: no form of its own; Enter searches, never saves. */}
      <div
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
            event.preventDefault();
            setLikely(false);
            setAsked(typed.trim());
          }
        }}
      >
        <TextInput
          label={t("nomenclature.search_label")}
          value={typed}
          onChange={setTyped}
          help={t("nomenclature.search_help")}
        />
        <Button
          variant="secondary"
          onPress={() => {
            setLikely(false);
            setAsked(typed.trim());
          }}
        >
          {t("nomenclature.search")}
        </Button>{" "}
        <Button
          variant="link"
          onPress={() => {
            setOpen(false);
          }}
        >
          {t("nomenclature.close")}
        </Button>
      </div>
      {search.error === null ? null : <p role="alert">{problemText(search.error)}</p>}
      {asked !== undefined && data === undefined && search.error === null ? (
        <p role="status">{t("common.loading")}</p>
      ) : null}
      {data === undefined ? null : data.termCount === 0 ? (
        <p className={styles.meta}>{t("nomenclature.none_loaded")}</p>
      ) : data.matches.length === 0 ? (
        <p className={styles.meta}>
          {likely ? t("nomenclature.no_likely") : t("nomenclature.no_match")}
        </p>
      ) : (
        <ul aria-label={likely ? t("nomenclature.likely") : t("nomenclature.results")}>
          {data.matches.map((m) => (
            <li key={m.id}>
              <Button
                variant="link"
                aria-label={t("nomenclature.pick", { label: m.label })}
                onPress={() => {
                  props.onPick(m);
                  setOpen(false);
                }}
              >
                {m.label}
              </Button>{" "}
              <span className={styles.meta}>{hierarchyOf(m)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.meta}>{t("nomenclature.attribution")}</p>
    </div>
  );
}
