/**
 * The reading room's Copies made and Statistics screens (T-198e, D-362,
 * D-364), in a chunk of their own loaded when one is opened.
 *
 * Copies: the photos, scans and photocopies researchers took or ordered,
 * newest first, and a form to note more against a record picked by search.
 * Statistics: visits and items out month by month, the records asked for most
 * and the topics, without names. Both are the ordinary `/api/copies`,
 * `/api/researchers/:id/copies` and `/api/reading-room/statistics` calls,
 * which the server allows only to those with the researcher permissions; a
 * refusal is shown as such. Nothing is kept in the browser beyond the query
 * cache in memory.
 */
import { localToday } from "../localDay";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { dayText } from "../accessions/model";
import { Button, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { useRecordTitles } from "../loans/queries";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { Heading, Tabs, failure } from "./ReadingRoom";

const enc = encodeURIComponent;
const METHODS = ["photo", "scan", "photocopy", "other"] as const;
const MAKERS = ["researcher", "staff"] as const;
const USES = ["private_study", "publication", "exhibition", "broadcast", "other"] as const;

interface CopyRow {
  readonly copy: {
    readonly id: string;
    readonly researcherId: string;
    readonly siteId: string;
    readonly recordId: string | null;
    readonly madeOn: string;
    readonly method: string;
    readonly madeBy: string;
    readonly count: number;
    readonly use?: string;
    readonly feeAmount?: string;
    readonly feeCurrency?: string;
    readonly note?: string;
  };
  readonly recordHidden: boolean;
  readonly researcherName?: string;
}

interface ResearcherRow {
  readonly researcher: { readonly id: string; readonly name: string; readonly siteId: string };
}

function CopyForm(props: { readonly onSaved: () => void }) {
  const researchers = useQuery({
    queryKey: ["researchers"],
    queryFn: () => api<{ researchers: ResearcherRow[] }>("/api/researchers"),
  });
  const [researcherId, setResearcherId] = useState("");
  const [picked, setPicked] = useState<Picked>();
  const [method, setMethod] = useState("photo");
  const [madeBy, setMadeBy] = useState("researcher");
  const [count, setCount] = useState("1");
  const [day, setDay] = useState(() => localToday());
  const [use, setUse] = useState("");
  const [fee, setFee] = useState("");
  const [currency, setCurrency] = useState("");
  const [note, setNote] = useState("");
  const all = researchers.data?.researchers ?? [];
  const chosen = all.find((r) => r.researcher.id === researcherId) ?? all[0];
  const save = useMutation({
    mutationFn: () =>
      api(`/api/researchers/${enc(chosen?.researcher.id ?? "")}/copies`, {
        body: {
          copy: {
            recordId: picked?.id ?? "",
            method,
            madeBy,
            count: Number(count),
            madeOn: day,
            ...(use === "" ? {} : { use }),
            ...(fee.trim() === ""
              ? {}
              : { feeAmount: fee.trim(), feeCurrency: currency.trim().toUpperCase() }),
            ...(note.trim() === "" ? {} : { note: note.trim() }),
          },
        },
      }),
    onSuccess: () => {
      setPicked(undefined);
      setNote("");
      setFee("");
      props.onSaved();
    },
  });
  return (
    <form
      aria-label={t("readingroom.copies.add")}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      {save.error === null ? null : failure(save.error)}
      <Choice
        label={t("readingroom.copies.researcher")}
        value={chosen?.researcher.id ?? ""}
        options={all.map((r) => ({ id: r.researcher.id, label: r.researcher.name }))}
        onChange={(v) => {
          setResearcherId(v);
          setPicked(undefined);
        }}
      />
      {chosen === undefined ? null : (
        <RecordPicker
          key={chosen.researcher.id}
          label={t("readingroom.copies.record")}
          siteId={chosen.researcher.siteId}
          value={picked}
          onChange={setPicked}
        />
      )}
      <Choice
        label={t("readingroom.copies.method")}
        value={method}
        options={METHODS.map((m) => ({ id: m, label: t(`readingroom.copies.method.${m}`) }))}
        onChange={setMethod}
      />
      <Choice
        label={t("readingroom.copies.by")}
        value={madeBy}
        options={MAKERS.map((m) => ({ id: m, label: t(`readingroom.copies.by.${m}`) }))}
        onChange={setMadeBy}
      />
      <TextInput
        label={t("readingroom.copies.count")}
        value={count}
        maxLength={5}
        onChange={setCount}
      />
      <TextInput
        day
        label={t("readingroom.copies.day")}
        value={day}
        maxLength={10}
        onChange={setDay}
      />
      <Choice
        label={t("readingroom.copies.use")}
        value={use}
        options={[
          { id: "", label: t("readingroom.copies.use.none") },
          ...USES.map((u) => ({ id: u, label: t(`readingroom.copies.use.${u}`) })),
        ]}
        onChange={setUse}
      />
      <TextInput label={t("readingroom.copies.fee")} value={fee} maxLength={10} onChange={setFee} />
      <TextInput
        label={t("readingroom.copies.currency")}
        value={currency}
        maxLength={3}
        onChange={setCurrency}
      />
      <TextInput
        label={t("readingroom.copies.note")}
        value={note}
        maxLength={2000}
        onChange={setNote}
      />
      <Button
        type="submit"
        variant="primary"
        isDisabled={save.isPending || picked === undefined || chosen === undefined}
      >
        {t("readingroom.copies.save")}
      </Button>
    </form>
  );
}

export function Copies() {
  const queries = useQueryClient();
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: ["copies"],
    queryFn: () => api<{ copies: CopyRow[]; more: boolean }>("/api/copies"),
  });
  const rows = list.data?.copies ?? [];
  return (
    <>
      <Heading title={t("readingroom.copies")} lead={t("readingroom.copies.lead")} />
      <Tabs />
      {list.error === null ? null : failure(list.error)}
      <div className={styles.actions}>
        <Button
          variant="primary"
          expanded={adding}
          onPress={() => {
            setAdding((on) => !on);
          }}
        >
          {t("readingroom.copies.add")}
        </Button>
      </div>
      {adding ? (
        <CopyForm
          onSaved={() => {
            void queries.invalidateQueries({ queryKey: ["copies"] });
          }}
        />
      ) : null}
      {list.data === undefined ? null : rows.length === 0 ? (
        <p className={styles.meta}>{t("readingroom.copies.empty")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t("readingroom.copies.col.when")}</th>
                <th scope="col">{t("readingroom.copies.researcher")}</th>
                <th scope="col">{t("readingroom.copies.record")}</th>
                <th scope="col">{t("readingroom.copies.col.how")}</th>
                <th scope="col">{t("readingroom.copies.use")}</th>
                <th scope="col">{t("readingroom.copies.col.fee")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <CopyLine key={r.copy.id} row={r} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data?.more === true ? (
        <p className={styles.meta}>{t("readingroom.copies.more")}</p>
      ) : null}
    </>
  );
}

function CopyLine(props: { readonly row: CopyRow }) {
  const { copy } = props.row;
  const titles = useRecordTitles(copy.recordId === null ? [] : [copy.recordId]);
  const href =
    copy.recordId === null || props.row.recordHidden
      ? undefined
      : recordPath(copy.siteId, copy.recordId);
  return (
    <tr>
      <td>{dayText(copy.madeOn)}</td>
      <td>
        <TextLink href={`/researchers/${copy.researcherId}`}>
          {props.row.researcherName ?? "—"}
        </TextLink>
      </td>
      <td>
        {href === undefined ? (
          t("readingroom.copies.hidden")
        ) : (
          <TextLink href={href}>{titles.get(copy.recordId ?? "") ?? copy.recordId}</TextLink>
        )}
      </td>
      <td>
        {t("readingroom.copies.how", {
          method: t(`readingroom.copies.method.${copy.method}`),
          count: copy.count,
          by: t(`readingroom.copies.by.${copy.madeBy}`).toLowerCase(),
        })}
      </td>
      <td>{copy.use === undefined ? "" : t(`readingroom.copies.use.${copy.use}`)}</td>
      <td>
        {copy.feeAmount === undefined ? "" : `${copy.feeAmount} ${copy.feeCurrency ?? ""}`.trim()}
      </td>
    </tr>
  );
}

interface Statistics {
  readonly months: readonly {
    readonly month: string;
    readonly visits: number;
    readonly itemsOut: number;
  }[];
  readonly visits: number;
  readonly itemsOut: number;
  readonly records: readonly {
    readonly recordId: string | null;
    readonly title: string | null;
    readonly times: number;
  }[];
  readonly topics: readonly { readonly topic: string; readonly researchers: number }[];
}

/** `YYYY-MM` of `date` moved `back` months earlier. */
function monthBefore(date: Date, back: number): string {
  // This month here, not in London (S-1967).
  return localToday(new Date(date.getFullYear(), date.getMonth() - back, 1)).slice(0, 7);
}

export function ReadingRoomStatistics() {
  const me = useMe();
  const sites = me.data?.sites ?? [];
  const [siteChoice, setSiteChoice] = useState("");
  const [from, setFrom] = useState(() => monthBefore(new Date(), 11));
  const [to, setTo] = useState(() => monthBefore(new Date(), 0));
  const [asked, setAsked] = useState<string>();
  const siteId = siteChoice !== "" ? siteChoice : (sites[0]?.siteId ?? "");
  const stats = useQuery({
    queryKey: ["reading-room-statistics", asked],
    enabled: asked !== undefined,
    queryFn: () => api<Statistics>(`/api/reading-room/statistics?${asked ?? ""}`),
  });
  const data = stats.data;
  return (
    <>
      <Heading title={t("readingroom.statistics")} lead={t("readingroom.stats.lead")} />
      <Tabs />
      <form
        className={styles.filters}
        aria-label={t("readingroom.statistics")}
        onSubmit={(event) => {
          event.preventDefault();
          setAsked(`siteId=${enc(siteId)}&from=${enc(from)}&to=${enc(to)}`);
        }}
      >
        <Choice
          label={t("readingroom.stats.site")}
          value={siteId}
          options={sites.map((s) => ({ id: s.siteId, label: s.siteName }))}
          onChange={setSiteChoice}
        />
        <TextInput
          label={t("readingroom.stats.from")}
          value={from}
          maxLength={7}
          onChange={setFrom}
        />
        <TextInput label={t("readingroom.stats.to")} value={to} maxLength={7} onChange={setTo} />
        <div className={styles.actions}>
          <Button type="submit" variant="primary" isDisabled={siteId === ""}>
            {t("readingroom.stats.show")}
          </Button>
        </div>
      </form>
      {stats.error === null ? null : failure(stats.error)}
      {data === undefined ? null : (
        <div role="status">
          <p>{t("readingroom.stats.totals", { visits: data.visits, out: data.itemsOut })}</p>
          {data.months.length === 0 ? (
            <p className={styles.meta}>{t("readingroom.stats.none")}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{t("readingroom.stats.month")}</th>
                    <th scope="col">{t("readingroom.stats.visits")}</th>
                    <th scope="col">{t("readingroom.stats.out")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.months.map((m) => (
                    <tr key={m.month}>
                      <td>{m.month}</td>
                      <td>{m.visits}</td>
                      <td>{m.itemsOut}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.records.length === 0 ? null : (
            <>
              <h2 className={styles.sectionTitle}>{t("readingroom.stats.records")}</h2>
              <ol aria-label={t("readingroom.stats.records")}>
                {data.records.map((r, i) => (
                  <li key={r.recordId ?? i}>
                    {r.recordId === null || r.title === null ? (
                      t("readingroom.stats.hidden")
                    ) : (
                      <TextLink href={recordPath(siteId, r.recordId) ?? ""}>{r.title}</TextLink>
                    )}{" "}
                    ({t("readingroom.stats.times")}: {r.times})
                  </li>
                ))}
              </ol>
            </>
          )}
          {data.topics.length === 0 ? null : (
            <>
              <h2 className={styles.sectionTitle}>{t("readingroom.stats.topics")}</h2>
              <ul aria-label={t("readingroom.stats.topics")}>
                {data.topics.map((x) => (
                  <li key={x.topic}>
                    {x.topic} ({t("readingroom.stats.researchers")}: {x.researchers})
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </>
  );
}
