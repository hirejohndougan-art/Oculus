/**
 * Inventory checks (T-148a, D-501): the working site's inventories, records
 * flagged missing (with the way to print them, S-3220), and a form to start
 * one: of the whole site, of a place (a room, shelf or box, with everything
 * in it) or of a saved set. Nothing here has rights of its own: the server
 * decides who may start one and what it lists, and its words are shown as
 * given.
 *
 * STAFF ONLY. Every name and title is shown as text.
 */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { ownPlaces, useStorage } from "../storage/queries";
import { inventoriesKey, startInventory, useInventories, useMissing, type Scope } from "./queries";

type What = "site" | "location" | "set";

export function InventoryList(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const inventories = useInventories(siteId);
  const missing = useMissing(siteId);
  const flagged = missing.data?.filter((m) => m.siteId === siteId);
  const storage = useStorage();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [name, setName] = useState("");
  const [what, setWhat] = useState<What>("location");
  const [place, setPlace] = useState("");
  const [setId, setSetId] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const sets = useQuery({
    queryKey: ["record-sets", siteId],
    enabled: what === "set",
    queryFn: async () =>
      (await api<{ sets: { id: string; name: string }[] }>("/api/sets", { site: siteId })).sets,
  });

  const places = useMemo(
    () => (storage.data === undefined ? [] : ownPlaces(storage.data)),
    [storage.data],
  );

  const scope = (): Scope | undefined => {
    if (what === "site") return { kind: "site" };
    if (what === "location")
      return place === "" ? undefined : { kind: "location", locationId: place };
    return setId === "" ? undefined : { kind: "set", setId };
  };
  const chosen = scope();

  const start = async () => {
    if (chosen === undefined) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const made = await startInventory(siteId, { name, scope: chosen });
      await queries.invalidateQueries({ queryKey: inventoriesKey(siteId) });
      void navigate(`/sites/${siteId}/inventories/${made.id}`);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("inventory.title")}</h1>
          <p className={styles.lead}>{t("inventory.lead", { site: props.siteName })}</p>
        </div>
      </div>
      <section className={styles.panel} aria-labelledby="inventory-start">
        <h2 id="inventory-start" className={styles.sectionTitle}>
          {t("inventory.start")}
        </h2>
        <TextInput
          label={t("inventory.name")}
          value={name}
          onChange={setName}
          maxLength={200}
          name="name"
        />
        <Choice
          label={t("inventory.what")}
          value={what}
          onChange={(v) => {
            setWhat(v as What);
          }}
          options={[
            { id: "location", label: t("inventory.what_place") },
            { id: "site", label: t("inventory.what_site") },
            { id: "set", label: t("inventory.what_set") },
          ]}
        />
        {what === "location" ? (
          <Choice
            label={t("inventory.which_place")}
            value={place}
            onChange={setPlace}
            options={places.map((p) => ({ id: p.id, label: p.label }))}
          />
        ) : null}
        {what === "set" ? (
          <Choice
            label={t("inventory.which_set")}
            value={setId}
            onChange={setSetId}
            options={(sets.data ?? []).map((s) => ({ id: s.id, label: s.name }))}
          />
        ) : null}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        <div className={styles.actions}>
          <Button
            variant="primary"
            onPress={() => void start()}
            isDisabled={busy || name.trim() === "" || chosen === undefined}
          >
            {t("inventory.start_button")}
          </Button>
        </div>
      </section>
      <section className={styles.panel} aria-labelledby="inventory-list">
        <h2 id="inventory-list" className={styles.sectionTitle}>
          {t("inventory.past")}
        </h2>
        {inventories.data === undefined ? (
          inventories.error === null ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            <Note tone="amber">{problemText(inventories.error)}</Note>
          )
        ) : inventories.data.filter((i) => i.siteId === siteId).length === 0 ? (
          <p>{t("inventory.none")}</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>{t("inventory.title")}</caption>
              <thead>
                <tr>
                  <th scope="col">{t("inventory.col_name")}</th>
                  <th scope="col">{t("inventory.col_state")}</th>
                  <th scope="col">{t("inventory.col_found")}</th>
                  <th scope="col">{t("inventory.col_elsewhere")}</th>
                  <th scope="col">{t("inventory.col_missing")}</th>
                  <th scope="col">{t("inventory.col_waiting")}</th>
                </tr>
              </thead>
              <tbody>
                {inventories.data
                  .filter((i) => i.siteId === siteId)
                  .map((i) => (
                    <tr key={i.id}>
                      <th scope="row">
                        <TextLink href={`/sites/${siteId}/inventories/${i.id}`}>{i.name}</TextLink>
                      </th>
                      <td>
                        {t(
                          i.state === "open" ? "inventory.state_open" : "inventory.state_finished",
                        )}
                      </td>
                      <td>{i.counts.in_place}</td>
                      <td>{i.counts.elsewhere}</td>
                      <td>{i.counts.missing}</td>
                      <td>{i.counts.pending}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className={styles.panel} aria-labelledby="inventory-missing">
        <h2 id="inventory-missing" className={styles.sectionTitle}>
          {t("inventory.flagged")}
        </h2>
        {flagged === undefined ? (
          missing.error === null ? (
            <p role="status">{t("common.loading")}</p>
          ) : (
            <Note tone="amber">{problemText(missing.error)}</Note>
          )
        ) : flagged.length === 0 ? (
          <p>{t("inventory.flagged_none")}</p>
        ) : (
          <>
            <TextLink href={`/sites/${siteId}/inventories/missing`}>
              {t("inventory.print_missing")}
            </TextLink>
            <ul>
              {flagged.map((m) => (
                <li key={m.recordId}>
                  <TextLink href={`/sites/${siteId}/records/${m.recordId}`}>
                    {m.title ?? t("inventory.deleted_record")}
                  </TextLink>
                  {" — "}
                  {m.inventoryName === null
                    ? `${t(
                        typeof m.incidentId === "string"
                          ? "inventory.flagged_incident"
                          : "inventory.flagged_marked",
                        { day: localDayOf(m.since) },
                      )}; ${
                        m.expectedLabel === null
                          ? t("inventory.no_place")
                          : t("inventory.line_expected", { expected: m.expectedLabel })
                      }`
                    : t("inventory.flagged_line", {
                        inventory: m.inventoryName,
                        day: localDayOf(m.since),
                        place: m.expectedLabel ?? t("inventory.no_place"),
                      })}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}

export default InventoryList;
