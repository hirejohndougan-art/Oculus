/**
 * Many containers at once (T-133f2, on T-133f1's routes): every box with
 * its place, type, indicator, barcode and profile; pick some and give them
 * one profile, one place or one type in a single save (all or none);
 * merge one box into another; download the list as CSV; print labels for
 * the picked ones (T-133d). Staff-only.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import styles from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { Choice, TextInput } from "../records/controls";
import { containerPath } from "./Container";
import { errorText } from "./Storage";
import { boxCsv, boxRows, pathOf, type BoxRow } from "./boxList";
import { LabelPrinter } from "./Labels";
import {
  STORAGE_KEY,
  STORAGE_NOT_PERMITTED,
  mergeContainers,
  saveLocations,
  sizeText,
  useStorage,
  type LocationFields,
  type StorageView,
} from "./queries";

/** Hands the text to the browser as a file to save. */
function download(text: string, name: string) {
  // The byte order mark lets spreadsheet programs read the file as UTF-8.
  const blob = new Blob(["﻿", text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <CheckboxField isSelected={props.isSelected} onChange={props.onChange}>
      <CheckboxButton className={settings.check}>
        <span className={settings.box} aria-hidden="true" />
        <span className="visually-hidden">{props.label}</span>
      </CheckboxButton>
    </CheckboxField>
  );
}

/** The location as the API takes it again: everything but its ID and organization. */
function fieldsOf(row: BoxRow): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row.location).filter(([key]) => key !== "id" && key !== "organizationId"),
  );
}

type Change = "profile" | "place" | "type";

export function BoxesScreen() {
  const storage = useStorage();
  const view = storage.data;
  return (
    <>
      <p>
        <TextLink href="/storage">Back to storage</TextLink>
      </p>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>All containers</h1>
          <p className={frame.lead}>
            Change many boxes at once, merge one box into another, or download the list.
          </p>
        </div>
      </div>
      {storage.error === null ? null : (
        <Note tone="amber" alert>
          {storage.error instanceof ApiError && storage.error.status === 403
            ? STORAGE_NOT_PERMITTED
            : problemText(storage.error)}
        </Note>
      )}
      {view === undefined ? (
        storage.error === null ? (
          <p role="status">Loading…</p>
        ) : null
      ) : (
        <Boxes view={view} />
      )}
    </>
  );
}

function Boxes(props: { readonly view: StorageView }) {
  const { view } = props;
  const queries = useQueryClient();
  const rows = boxRows(view);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [change, setChange] = useState<Change>("profile");
  const [profileId, setProfileId] = useState("");
  const [placeId, setPlaceId] = useState("");
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [into, setInto] = useState("");
  const [movedOn, setMovedOn] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const places = view.locations
    .map((l) => l.location)
    .filter((l) => l.kind !== "external" && l.container !== true);

  function toggle(id: string, on: boolean) {
    const next = new Set(picked);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  }

  async function apply() {
    setProblem(null);
    setDone(null);
    const chosen = rows.filter((r) => picked.has(r.location.id));
    if (chosen.length === 0) {
      setProblem("Pick the containers to change first.");
      return;
    }
    const place = places.find((p) => p.id === placeId);
    if (change === "place" && place === undefined) {
      setProblem("Choose where they go.");
      return;
    }
    setBusy(true);
    try {
      const changes = chosen.map((r) => {
        const fields = fieldsOf(r);
        if (change === "profile") {
          delete fields.profileId;
          if (profileId !== "") fields.profileId = profileId;
        } else if (change === "type") {
          delete fields.containerType;
          if (type.trim() !== "") fields.containerType = type.trim();
        } else if (place !== undefined) {
          fields.parentId = place.id;
          // One level below the new place, as on the Storage screen.
          if (place.level !== undefined) fields.level = place.level + 1;
        }
        return {
          locationId: r.location.id,
          expectedVersion: r.version,
          location: fields as unknown as LocationFields,
        };
      });
      await saveLocations(changes);
      await queries.invalidateQueries({ queryKey: STORAGE_KEY });
      setPicked(new Set());
      setDone(`Changed ${String(changes.length)} container${changes.length === 1 ? "" : "s"}.`);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function merge() {
    setProblem(null);
    setDone(null);
    if (from === "" || into === "" || movedOn.trim() === "") {
      setProblem("Choose both containers and the day of the merge (YYYY-MM-DD).");
      return;
    }
    setBusy(true);
    try {
      const result = await mergeContainers({ from, into, movedOn: movedOn.trim() });
      await queries.invalidateQueries({ queryKey: STORAGE_KEY });
      setDone(
        `Moved ${String(result.moved)} record${result.moved === 1 ? "" : "s"} and ${String(result.rehoused)} folder${result.rehoused === 1 ? "" : "s"}.`,
      );
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const options = rows.map((r) => ({ id: r.location.id, label: r.path }));
  return (
    <>
      {rows.length === 0 ? (
        <p className={styles.empty}>No containers yet. Add them on the Storage screen.</p>
      ) : (
        <>
          <div className={styles.actions}>
            <Button
              variant="secondary"
              onPress={() => {
                download(boxCsv(rows), "containers.csv");
              }}
            >
              Download the list (CSV)
            </Button>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className="visually-hidden">All containers</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Pick</span>
                  </th>
                  <th scope="col">Container</th>
                  <th scope="col">Type</th>
                  <th scope="col">Indicator</th>
                  <th scope="col">Barcode</th>
                  <th scope="col">Profile</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.location.id}>
                    <td>
                      <Check
                        label={`Pick ${r.path}`}
                        isSelected={picked.has(r.location.id)}
                        onChange={(on) => {
                          toggle(r.location.id, on);
                        }}
                      />
                    </td>
                    <td>
                      <TextLink href={containerPath(r.location.id)}>{r.path}</TextLink>
                    </td>
                    <td>{r.location.containerType ?? ""}</td>
                    <td>{r.location.indicator ?? ""}</td>
                    <td>{r.location.barcode ?? ""}</td>
                    <td>{r.profile}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>
              Change the {picked.size} picked container{picked.size === 1 ? "" : "s"}
            </legend>
            <Choice
              label="What to change"
              value={change}
              options={[
                { id: "profile", label: "Their container profile" },
                { id: "place", label: "Where they are" },
                { id: "type", label: "Their container type" },
              ]}
              onChange={(v) => {
                setChange(v === "place" ? "place" : v === "type" ? "type" : "profile");
              }}
            />
            {change === "profile" ? (
              <Choice
                label="Container profile"
                value={profileId}
                options={[
                  { id: "", label: "None" },
                  ...view.profiles.map((p) => ({
                    id: p.profile.id,
                    label: `${p.profile.name} (${sizeText(p.profile)})`,
                  })),
                ]}
                onChange={setProfileId}
              />
            ) : change === "place" ? (
              <Choice
                label="Move them to"
                value={placeId}
                options={places.map((p) => ({ id: p.id, label: pathOf(view, p.id) }))}
                onChange={setPlaceId}
                help="Everything in them moves with them."
              />
            ) : (
              <TextInput label="Container type" value={type} onChange={setType} maxLength={60} />
            )}
            <div className={styles.actions}>
              <Button variant="primary" onPress={() => void apply()} isDisabled={busy}>
                Change them
              </Button>
            </div>
          </fieldset>
          <LabelPrinter
            title={`Print labels for the ${String(picked.size)} picked container${picked.size === 1 ? "" : "s"}`}
            help="Each one's name, where it is, its container profile and its barcode."
            locationIds={rows.filter((r) => picked.has(r.location.id)).map((r) => r.location.id)}
            recordIds={[]}
            fileName="container labels"
          />
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>Merge one container into another</legend>
            <Choice label="Empty this one" value={from} options={options} onChange={setFrom} />
            <Choice label="Into this one" value={into} options={options} onChange={setInto} />
            <TextInput
              label="Day of the merge"
              value={movedOn}
              onChange={setMovedOn}
              maxLength={10}
              help="YYYY-MM-DD. Its records keep their folders; the emptied box stays, so their history stays complete."
            />
            <div className={styles.actions}>
              <Button variant="primary" onPress={() => void merge()} isDisabled={busy}>
                Merge
              </Button>
            </div>
          </fieldset>
        </>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {done === null ? null : <Note tone="green">{done}</Note>}
    </>
  );
}
