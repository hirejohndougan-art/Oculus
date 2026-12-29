/**
 * Saved columns (T-116, D-646): choose a mapping saved here before, or save
 * the one on the screen under a name (again under the same name replaces
 * it), or delete one. They belong to the site; the server checks each change.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { sheetProblem, type Mapping, type Mode } from "./sheetApi";

export interface SavedMapping {
  readonly id: string;
  readonly name: string;
  readonly templateKey: string;
  readonly version: number;
  readonly mapping: {
    readonly mode: Mode;
    readonly kind: string;
    readonly level?: string;
    readonly columns: Mapping;
  };
}

const PATH = "/api/spreadsheet-imports/mappings";

/** The saved headings a sheet has, capitals and spaces aside, and the ones it hasn't. */
export function fitColumns(
  columns: Mapping,
  header: readonly string[],
  targets: ReadonlySet<string>,
): { readonly mapping: Record<string, string>; readonly missing: readonly string[] } {
  const key = (h: string) => h.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  const byKey = new Map(header.map((h) => [key(h), h]));
  const mapping: Record<string, string> = {};
  const missing: string[] = [];
  for (const [saved, target] of Object.entries(columns)) {
    const heading = byKey.get(key(saved));
    if (heading === undefined || !targets.has(target)) missing.push(saved);
    else mapping[heading] = target;
  }
  return { mapping, missing };
}

export function SavedColumns(props: {
  readonly siteId: string;
  readonly templateKey: string;
  readonly mode: Mode;
  readonly kind: string;
  readonly level?: string | undefined;
  readonly mapping: Mapping;
  /** True while the file is being checked or saved with the columns as they are. */
  readonly isDisabled?: boolean;
  /** Uses a saved mapping on the sheet; returns the headings it couldn't use. */
  readonly onUse: (saved: SavedMapping) => readonly string[];
}) {
  const { siteId, templateKey, mode, kind, level, mapping } = props;
  const queries = useQueryClient();
  const queryKey = ["sheet-mappings", siteId];
  const list = useQuery({
    queryKey,
    queryFn: async () => (await api<{ mappings: SavedMapping[] }>(PATH, { site: siteId })).mappings,
  });
  const [chosenId, setChosenId] = useState("");
  const [name, setName] = useState("");
  const [note, setNote] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  const mine = (list.data ?? []).filter(
    (m) => m.templateKey === templateKey && m.mapping.mode === mode && m.mapping.kind === kind,
  );
  const chosen = mine.find((m) => m.id === chosenId);

  async function attempt(work: () => Promise<string>) {
    setBusy(true);
    setNote(undefined);
    try {
      setNote({ tone: "green", text: await work() });
    } catch (error) {
      setNote({ tone: "amber", text: sheetProblem(error) });
    } finally {
      // After a refusal too: someone else may have changed them (S-1842).
      await queries.invalidateQueries({ queryKey });
      setBusy(false);
    }
  }

  const save = () =>
    attempt(async () => {
      const wanted = name.trim();
      // Only ones shown here are replaced: the server refuses a name that columns
      // for another template or kind of import have, which would be lost (S-1842).
      const same = mine.find((m) => m.name.toLowerCase() === wanted.toLowerCase());
      const id = same?.id ?? crypto.randomUUID();
      await api(`${PATH}/${id}`, {
        method: "PUT",
        site: siteId,
        body: {
          name: wanted,
          templateKey,
          mapping: { mode, kind, ...(level === undefined ? {} : { level }), columns: mapping },
          expectedVersion: same?.version ?? 0,
        },
      });
      setChosenId(id);
      return t("admin.sheets.saved.done", { name: wanted });
    });

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("admin.sheets.saved.title")}</legend>
      {mine.length === 0 ? null : (
        <>
          <Choice
            label={t("admin.sheets.saved.use")}
            value={chosenId}
            isDisabled={busy || props.isDisabled === true}
            options={[
              { id: "", label: t("admin.sheets.saved.none") },
              ...mine.map((m) => ({ id: m.id, label: m.name })),
            ]}
            onChange={(id) => {
              setChosenId(id);
              setNote(undefined);
              const saved = mine.find((m) => m.id === id);
              if (saved === undefined) return;
              setName(saved.name);
              const missing = props.onUse(saved);
              if (missing.length > 0) {
                setNote({
                  tone: "amber",
                  text: t("admin.sheets.saved.missing", { columns: missing.join(", ") }),
                });
              }
            }}
          />
          {chosen === undefined ? null : (
            <Button
              variant="link"
              isDisabled={busy}
              onPress={() => {
                void attempt(async () => {
                  await api(`${PATH}/${chosen.id}?version=${String(chosen.version)}`, {
                    method: "DELETE",
                    site: siteId,
                  });
                  setChosenId("");
                  return t("admin.sheets.saved.deleted", { name: chosen.name });
                });
              }}
            >
              {t("admin.sheets.saved.delete", { name: chosen.name })}
            </Button>
          )}
        </>
      )}
      <TextInput
        label={t("admin.sheets.saved.name")}
        value={name}
        onChange={setName}
        maxLength={100}
        help={t("admin.sheets.saved.help")}
      />
      <Button
        variant="secondary"
        isDisabled={busy || name.trim() === "" || Object.keys(mapping).length === 0}
        onPress={() => {
          void save();
        }}
      >
        {t("admin.sheets.saved.save")}
      </Button>
      {note === undefined ? null : (
        <Note tone={note.tone} alert={note.tone === "amber"}>
          {note.text}
        </Note>
      )}
    </fieldset>
  );
}
