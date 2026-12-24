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
import { CarePanelLazy } from "../care/lazy";
import { SalvagePanelLazy } from "../emergency/lazy";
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
import { ReportSharesLazy } from "../reportshares/lazy";
import { TargetAssessments } from "../assessments/Assessments";
import { t } from "../i18n";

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
          ? t("admin.storage.container.no_container_has_the_barcode_code", { code: code.trim() })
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
      aria-label={t("admin.storage.container.find_a_container")}
    >
      <div className={styles.search}>
        <TextInput
          className={styles.searchField}
          label={t("admin.storage.container.find_a_container_by_barcode")}
          help={t("admin.storage.container.scan_the_label_or_type")}
          value={code}
          onChange={setCode}
          maxLength={64}
          name="barcode"
        />
        <Button variant="dark" type="submit" isDisabled={busy}>
          {t("admin.storage.container.find")}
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
        <TextLink href="/storage">{t("admin.storage.container.back_to_storage")}</TextLink>
      </p>
      {contents.error === null ? null : (
        <Note tone="amber" alert>
          {contents.error instanceof ApiError && contents.error.status === 403
            ? STORAGE_NOT_PERMITTED()
            : contents.error instanceof ApiError && contents.error.status === 404
              ? t("admin.storage.container.there_is_no_such_place")
              : problemText(contents.error)}
        </Note>
      )}
      {data === undefined ? (
        contents.error === null ? (
          <p role="status">{t("admin.storage.container.loading")}</p>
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
              [t("admin.storage.container.container_type"), data.location.containerType],
              [t("admin.storage.container.indicator"), data.location.indicator],
              [t("admin.storage.container.barcode"), data.location.barcode],
              [
                t("admin.storage.container.container_profile"),
                data.profile === null
                  ? undefined
                  : `${data.profile.name} (${sizeText(data.profile)})`,
              ],
              [t("admin.storage.container.environment"), data.location.environment],
              [t("admin.storage.container.security"), data.location.security],
              [t("admin.storage.container.staff_note"), data.location.note],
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
              <h2 className={styles.sectionTitle}>{t("admin.storage.container.inside_it")}</h2>
              <ul className={styles.parts}>
                {data.inside.map((i) => (
                  <li key={i.location.id}>
                    <TextLink href={containerPath(i.location.id)}>{i.location.name}</TextLink>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h2 className={styles.sectionTitle}>{t("admin.storage.container.records_in_it")}</h2>
          {data.inside.length === 0 ? null : (
            <Choice
              label={t("admin.storage.container.show")}
              value={within ? "within" : "here"}
              options={[
                { id: "here", label: t("admin.storage.container.only_what_sits_directly_in_it") },
                { id: "within", label: t("admin.storage.container.also_what_is_in_the_places") },
              ]}
              onChange={(v) => {
                setWithin(v === "within");
              }}
            />
          )}
          {data.records.length === 0 ? (
            <p className={styles.empty}>{t("admin.storage.container.no_records_you_can_see")}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={`${styles.table} ${styles.cardTable}`}>
                <caption className="visually-hidden">
                  {t("admin.storage.container.records_in_location", {
                    location: data.location.name,
                  })}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{t("admin.storage.container.record")}</th>
                    <th scope="col">{t("admin.storage.container.folder_or_position")}</th>
                    {within ? <th scope="col">{t("admin.storage.container.where")}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.records.map((r) => {
                    const head = heads.get(r.recordId);
                    const href =
                      head?.siteId === null || head === undefined || head === null
                        ? undefined
                        : recordPath(head.siteId, r.recordId);
                    const title =
                      head === undefined
                        ? t("admin.storage.container.loading")
                        : (head?.title ?? t("admin.storage.container.a_record"));
                    return (
                      <tr key={r.recordId}>
                        <td>
                          {href === undefined ? title : <TextLink href={href}>{title}</TextLink>}
                        </td>
                        <td data-label={t("admin.storage.container.folder_or_position")}>
                          {r.position ?? "—"}
                        </td>
                        {within ? <td>{names.get(r.locationId) ?? ""}</td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {/* The care it is given again and again (S-555). */}
          <CarePanelLazy key={data.location.id} locationId={data.location.id} />
          {/* How soon what is in it is saved in an emergency (S-627). */}
          <SalvagePanelLazy key={`salvage-${data.location.id}`} locationId={data.location.id} />
          {/* Its assessments (T-134, D-405); the server refuses an add the person may not make. */}
          {data.location.container === true ? (
            <TargetAssessments target={{ containerId: data.location.id }} canAdd />
          ) : null}
          {/* Its assessments shared with people without an account (T-176b2, D-681). */}
          {data.location.container === true ? (
            <ReportSharesLazy target={{ locationId: data.location.id }} />
          ) : null}
          <LabelPrinter
            title={t("admin.storage.container.print_a_label_for_this")}
            help={t("admin.storage.container.its_name_where_it_is")}
            locationIds={[data.location.id]}
            recordIds={[]}
            fileName={t("admin.storage.container.label_location", { location: data.location.name })}
          />
          {data.records.length === 0 ? null : (
            <LabelPrinter
              title={t("admin.storage.container.print_labels_for_the_records")}
              help={t("admin.storage.container.each_record_s_id_number")}
              locationIds={[]}
              recordIds={data.records.map((r) => r.recordId)}
              fileName={t("admin.storage.container.labels_location", {
                location: data.location.name,
              })}
            />
          )}
        </>
      )}
    </>
  );
}
