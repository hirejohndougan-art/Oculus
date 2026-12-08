/**
 * A container's page (T-133c2, D-290): "what's in this box?" Its path,
 * type, indicator, barcode and profile, the places inside it (folders in a
 * box), and the records in it with the folder or position each sits in,
 * optionally with everything in the places inside it too. Only records the
 * person may see are listed (the server decides). Also the barcode finder:
 * a scanner types the code and Enter, and the container's page opens.
 * Label sheets for the container and the records in it (T-133d).
 * Staff-only.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { LabelPrinter } from "./Labels";
import {
  STORAGE_NOT_PERMITTED,
  findBarcode,
  sizeText,
  useContents,
  useRecordHeads,
} from "./queries";
import { TargetAssessments } from "../assessments/Assessments";

export const containerPath = (id: string): string => `/storage/locations/${encodeURIComponent(id)}`;

/** A barcode box: a scanner types into it and presses Enter. */
export function BarcodeFinder() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function find(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (code.trim() === "") return;
    setBusy(true);
    setProblem(null);
    try {
      const found = await findBarcode(code);
      void navigate(containerPath(found.location.id));
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status === 404
          ? `No container has the barcode ${code.trim()}.`
          : problemText(error),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={styles.filters}
      onSubmit={(e) => void find(e)}
      role="search"
      aria-label="Find a container"
    >
      <div className={styles.search}>
        <TextInput
          className={styles.searchField}
          label="Find a container by barcode"
          help="Scan the label, or type the code and press Enter."
          value={code}
          onChange={setCode}
          maxLength={64}
          name="barcode"
        />
        <Button variant="dark" type="submit" isDisabled={busy}>
          Find
        </Button>
      </div>
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </form>
  );
}

export function ContainerScreen() {
  const id = useParams().locationId ?? "";
  const [within, setWithin] = useState(false);
  const contents = useContents(id, within);
  const data = contents.data;
  const heads = useRecordHeads(data?.records.map((r) => r.recordId) ?? []);
  const names = new Map<string, string>();
  if (data !== undefined) {
    names.set(data.location.id, data.location.name);
    for (const i of data.inside) names.set(i.location.id, i.location.name);
  }
  return (
    <>
      <p>
        <TextLink href="/storage">Back to storage</TextLink>
      </p>
      {contents.error === null ? null : (
        <Note tone="amber" alert>
          {contents.error instanceof ApiError && contents.error.status === 403
            ? STORAGE_NOT_PERMITTED
            : contents.error instanceof ApiError && contents.error.status === 404
              ? "There is no such place."
              : problemText(contents.error)}
        </Note>
      )}
      {data === undefined ? (
        contents.error === null ? (
          <p role="status">Loading…</p>
        ) : null
      ) : (
        <>
          <div className={styles.header}>
            <div>
              <h1 className={frame.pageTitle}>{data.location.name}</h1>
              <p className={frame.lead}>{data.label}</p>
            </div>
          </div>
          <dl className={styles.meta}>
            {[
              ["Container type", data.location.containerType],
              ["Indicator", data.location.indicator],
              ["Barcode", data.location.barcode],
              [
                "Container profile",
                data.profile === null
                  ? undefined
                  : `${data.profile.name} (${sizeText(data.profile)})`,
              ],
              ["Staff note", data.location.note],
            ]
              .filter((pair): pair is [string, string] => pair[1] !== undefined)
              .map(([term, value]) => (
                <div key={term} className={styles.pair}>
                  <dt>{term}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          {data.inside.length === 0 ? null : (
            <>
              <h2 className={styles.sectionTitle}>Inside it</h2>
              <ul className={styles.parts}>
                {data.inside.map((i) => (
                  <li key={i.location.id}>
                    <TextLink href={containerPath(i.location.id)}>{i.location.name}</TextLink>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h2 className={styles.sectionTitle}>Records in it</h2>
          {data.inside.length === 0 ? null : (
            <Choice
              label="Show"
              value={within ? "within" : "here"}
              options={[
                { id: "here", label: "Only what sits directly in it" },
                { id: "within", label: "Also what is in the places inside it" },
              ]}
              onChange={(v) => {
                setWithin(v === "within");
              }}
            />
          )}
          {data.records.length === 0 ? (
            <p className={styles.empty}>No records you can see are here.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <caption className="visually-hidden">Records in {data.location.name}</caption>
                <thead>
                  <tr>
                    <th scope="col">Record</th>
                    <th scope="col">Folder or position</th>
                    {within ? <th scope="col">Where</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.records.map((r) => {
                    const head = heads.get(r.recordId);
                    const href =
                      head?.siteId === null || head === undefined || head === null
                        ? undefined
                        : recordPath(head.siteId, r.recordId);
                    const title = head === undefined ? "Loading…" : (head?.title ?? "A record");
                    return (
                      <tr key={r.recordId}>
                        <td>
                          {href === undefined ? title : <TextLink href={href}>{title}</TextLink>}
                        </td>
                        <td>{r.position ?? "—"}</td>
                        {within ? <td>{names.get(r.locationId) ?? ""}</td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {/* Its assessments (T-134, D-405); the server refuses an add the person may not make. */}
          {data.location.container === true ? (
            <TargetAssessments target={{ containerId: data.location.id }} canAdd />
          ) : null}
          <LabelPrinter
            title="Print a label for this place"
            help="Its name, where it is, its container profile and its barcode."
            locationIds={[data.location.id]}
            recordIds={[]}
            fileName={`label ${data.location.name}`}
          />
          {data.records.length === 0 ? null : (
            <LabelPrinter
              title="Print labels for the records listed above"
              help="Each record's ID number (also as a barcode), its title and where it belongs."
              locationIds={[]}
              recordIds={data.records.map((r) => r.recordId)}
              fileName={`labels ${data.location.name}`}
            />
          )}
        </>
      )}
    </>
  );
}
