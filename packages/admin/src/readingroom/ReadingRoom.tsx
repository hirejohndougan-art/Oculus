/**
 * The Researchers and Checkouts screens (T-198e, D-344, D-352): the reading
 * room's register of researchers, their visits, the boxes, folders and items
 * they ask for, and the closing-time list of what hasn't come back.
 *
 * Researchers are private data about real people. Nothing is decided here:
 * every list and change is the ordinary `/api/researchers` and
 * `/api/checkouts` call, which the server allows only to those with
 * researcher permissions on the reading room's site; a refusal is shown as
 * "you may not see researchers". Nothing is kept in the browser beyond the
 * query cache in memory, and no ID number is ever asked for.
 */
import { localDayOf, localToday } from "../localDay";
import { useState } from "react";
import { NavLink, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { dayText } from "../accessions/model";
import { BookedNoteLazy } from "../bookings/lazy";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { useRecordTitles } from "../loans/queries";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { RESEARCHERS } from "./ReadingRoomNav";

export const NOT_PERMITTED = () =>
  t("admin.readingroom.reading_room.you_may_not_see_researchers_here");

interface Researcher {
  readonly id: string;
  readonly siteId: string;
  readonly name: string;
  readonly email?: string;
  readonly phone?: string;
  readonly affiliation?: string;
  readonly topic?: string;
  readonly rulesAgreedOn?: string;
  readonly rulesAgreedBy?: string;
  readonly idChecked?: boolean;
  readonly idCheckNote?: string;
  readonly note?: string;
}
interface ResearcherView {
  readonly researcher: Researcher;
  readonly version: number;
}
interface Visit {
  readonly visit: { readonly id: string; readonly on: string; readonly note?: string };
}
export interface CheckoutRow {
  readonly checkout: {
    readonly id: string;
    readonly researcherId: string;
    readonly siteId: string;
    readonly recordId: string | null;
    readonly requestedOn: string;
    readonly note?: string;
  };
  readonly recordHidden: boolean;
  readonly status: "requested" | "out" | "returned" | "cancelled";
  readonly outAt: string | null;
  readonly returnedAt: string | null;
  readonly researcherName?: string;
}

const enc = encodeURIComponent;
const checkoutsKey = (query: string) => ["checkouts", query] as const;

export function failure(error: unknown) {
  return (
    <Note tone="amber" alert>
      {error instanceof ApiError && error.status === 403 ? NOT_PERMITTED() : problemText(error)}
    </Note>
  );
}

export function Heading(props: { readonly title: string; readonly lead: string }) {
  return (
    <div className={styles.header}>
      <div>
        <h1 className={frame.pageTitle}>{props.title}</h1>
        <p className={frame.lead}>{props.lead}</p>
      </div>
    </div>
  );
}

export function Tabs() {
  return (
    <nav
      aria-label={t("admin.readingroom.reading_room.reading_room_screens")}
      className={styles.actions}
    >
      <NavLink className={styles.pageTab} to="/researchers" end>
        {t("admin.readingroom.reading_room.researchers")}
      </NavLink>
      <NavLink className={styles.pageTab} to="/checkouts" end>
        {t("admin.readingroom.reading_room.checkouts")}
      </NavLink>
      <NavLink className={styles.pageTab} to="/copies" end>
        {t("readingroom.copies")}
      </NavLink>
      <NavLink className={styles.pageTab} to="/reading-room/statistics" end>
        {t("readingroom.statistics")}
      </NavLink>
    </nav>
  );
}

interface Draft {
  siteId: string;
  name: string;
  email: string;
  phone: string;
  affiliation: string;
  topic: string;
  rulesAgreedOn: string;
  rulesAgreedBy: string;
  idChecked: boolean;
  note: string;
}

const draftOf = (r: Researcher | undefined, siteId: string): Draft => ({
  siteId: r?.siteId ?? siteId,
  name: r?.name ?? "",
  email: r?.email ?? "",
  phone: r?.phone ?? "",
  affiliation: r?.affiliation ?? "",
  topic: r?.topic ?? "",
  rulesAgreedOn: r?.rulesAgreedOn ?? "",
  rulesAgreedBy: r?.rulesAgreedBy ?? "",
  idChecked: r?.idChecked ?? false,
  note: r?.note ?? "",
});

/**
 * The researcher as the server takes it: only what is filled in, and the
 * note on the ID seen, which this form doesn't show, as it was stored: the
 * whole researcher is saved again, so leaving it out would erase it (S-1963).
 */
export function researcherBody(d: Draft, stored?: Researcher): Record<string, unknown> {
  const out: Record<string, unknown> = { siteId: d.siteId, name: d.name.trim() };
  for (const key of ["email", "phone", "affiliation", "topic", "note"] as const) {
    if (d[key].trim() !== "") out[key] = d[key].trim();
  }
  if (d.rulesAgreedOn.trim() !== "") {
    out.rulesAgreedOn = d.rulesAgreedOn.trim();
    if (d.rulesAgreedBy !== "") out.rulesAgreedBy = d.rulesAgreedBy;
  }
  if (d.idChecked) {
    out.idChecked = true;
    if (stored?.idCheckNote !== undefined) out.idCheckNote = stored.idCheckNote;
  }
  return out;
}

function ResearcherForm(props: {
  readonly stored?: ResearcherView;
  readonly onSaved: (view: ResearcherView) => void;
}) {
  const me = useMe();
  const sites = me.data?.sites ?? [];
  const [draft, setDraft] = useState<Draft>(() =>
    draftOf(props.stored?.researcher, sites[0]?.siteId ?? ""),
  );
  const set = (change: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...change }));
  };
  const save = useMutation({
    mutationFn: () =>
      props.stored === undefined
        ? api<ResearcherView>("/api/researchers", { body: { researcher: researcherBody(draft) } })
        : api<ResearcherView>(`/api/researchers/${enc(props.stored.researcher.id)}`, {
            method: "PUT",
            body: { researcher: researcherBody(draft, props.stored.researcher) },
            ifMatch: props.stored.version,
          }),
    onSuccess: props.onSaved,
  });
  const text = (key: keyof Draft, label: string, help?: string, max = 200) => (
    <TextInput
      label={label}
      value={String(draft[key])}
      maxLength={max}
      help={help}
      onChange={(v) => {
        set({ [key]: v });
      }}
    />
  );
  return (
    <form
      className={styles.panel}
      aria-label={t("admin.readingroom.reading_room.researcher")}
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      {save.error === null ? null : failure(save.error)}
      {props.stored === undefined ? (
        <Choice
          label={t("admin.readingroom.reading_room.reading_room")}
          value={draft.siteId}
          options={sites.map((s) => ({ id: s.siteId, label: s.siteName }))}
          onChange={(siteId) => {
            set({ siteId });
          }}
          isRequired
        />
      ) : null}
      {text("name", t("admin.readingroom.reading_room.name"))}
      {text("email", t("admin.readingroom.reading_room.email"))}
      {text("phone", t("admin.readingroom.reading_room.phone"))}
      {text("affiliation", t("admin.readingroom.reading_room.affiliation"))}
      {text("topic", t("admin.readingroom.reading_room.topic_of_research"))}
      {text(
        "rulesAgreedOn",
        t("admin.readingroom.reading_room.reading_room_rules_agreed_on"),
        t("admin.readingroom.reading_room.a_day_such_as_2026_12"),
      )}
      <Choice
        label={t("admin.readingroom.reading_room.rules_agreed_by")}
        value={draft.rulesAgreedBy}
        options={[
          { id: "", label: t("admin.readingroom.reading_room.not_recorded") },
          { id: "signed", label: t("admin.readingroom.reading_room.signed") },
          { id: "ticked", label: t("admin.readingroom.reading_room.ticked_on_a_form") },
        ]}
        onChange={(rulesAgreedBy) => {
          set({ rulesAgreedBy });
        }}
      />
      <label className={styles.meta}>
        <input
          type="checkbox"
          checked={draft.idChecked}
          onChange={(event) => {
            set({ idChecked: event.target.checked });
          }}
        />{" "}
        {t("admin.readingroom.reading_room.photo_id_was_checked_never_write")}
      </label>
      {text("note", t("admin.readingroom.reading_room.note"), undefined, 2000)}
      <div className={styles.actions}>
        <Button type="submit" variant="primary" isDisabled={save.isPending || draft.name === ""}>
          {props.stored === undefined
            ? t("admin.readingroom.reading_room.add_researcher")
            : t("admin.readingroom.reading_room.save_researcher")}
        </Button>
      </div>
    </form>
  );
}

export function Researchers() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: RESEARCHERS,
    queryFn: () => api<{ researchers: ResearcherView[]; more: boolean }>("/api/researchers"),
  });
  const all = list.data?.researchers ?? [];
  return (
    <>
      <Heading
        title={t("admin.readingroom.reading_room.researchers")}
        lead={t("admin.readingroom.reading_room.people_who_visit_the_reading")}
      />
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
          {t("admin.readingroom.reading_room.add_a_researcher")}
        </Button>
      </div>
      {adding ? (
        <ResearcherForm
          onSaved={(view) => {
            void queries.invalidateQueries({ queryKey: RESEARCHERS });
            void navigate(`/researchers/${view.researcher.id}`);
          }}
        />
      ) : null}
      {list.data === undefined ? null : all.length === 0 ? (
        <p className={styles.meta}>{t("admin.readingroom.reading_room.no_researchers_yet")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.cardTable}`}>
            <thead>
              <tr>
                <th scope="col">{t("admin.readingroom.reading_room.name")}</th>
                <th scope="col">{t("admin.readingroom.reading_room.affiliation")}</th>
                <th scope="col">{t("admin.readingroom.reading_room.topic")}</th>
                <th scope="col">{t("admin.readingroom.reading_room.rules_agreed")}</th>
              </tr>
            </thead>
            <tbody>
              {all.map(({ researcher: r }) => (
                <tr key={r.id}>
                  <td>
                    <TextLink href={`/researchers/${r.id}`}>{r.name}</TextLink>
                  </td>
                  <td>{r.affiliation ?? ""}</td>
                  <td>{r.topic ?? ""}</td>
                  <td>
                    {r.rulesAgreedOn === undefined
                      ? t("admin.readingroom.reading_room.no")
                      : dayText(r.rulesAgreedOn)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data?.more === true ? (
        <Note tone="blue">
          {t("admin.readingroom.reading_room.only_the_first_researchers_are")}
        </Note>
      ) : null}
    </>
  );
}

export function ResearcherScreen() {
  const id = useParams().researcherId ?? "";
  // One researcher's form is never another's: kept on screen from the last
  // one, it was saved over this one's details (S-1963).
  return <OneResearcher key={id} id={id} />;
}

function OneResearcher(props: { readonly id: string }) {
  const { id } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [picked, setPicked] = useState<Picked>();
  const [note, setNote] = useState("");
  const [day, setDay] = useState(() => localToday());
  const detail = useQuery({
    queryKey: ["researcher", id],
    queryFn: () =>
      api<{ researcher: ResearcherView; visits: Visit[] }>(`/api/researchers/${enc(id)}`),
  });
  const mine = useQuery({
    queryKey: checkoutsKey(`researcher=${id}`),
    queryFn: () =>
      api<{ checkouts: CheckoutRow[]; more?: boolean }>(`/api/checkouts?researcherId=${enc(id)}`),
  });
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: ["researcher", id] }),
      queries.invalidateQueries({ queryKey: ["checkouts"] }),
      queries.invalidateQueries({ queryKey: RESEARCHERS }),
    ]);
  const visit = useMutation({
    mutationFn: () =>
      api(`/api/researchers/${enc(id)}/visits`, {
        body: { visit: { siteId: detail.data?.researcher.researcher.siteId, on: day } },
      }),
    onSuccess: refresh,
  });
  const request = useMutation({
    mutationFn: () =>
      api(`/api/researchers/${enc(id)}/requests`, {
        body: {
          request: {
            recordId: picked?.id ?? "",
            ...(note.trim() === "" ? {} : { note: note.trim() }),
          },
        },
      }),
    onSuccess: async () => {
      setPicked(undefined);
      setNote("");
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/api/researchers/${enc(id)}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: RESEARCHERS });
      await navigate("/researchers");
      // Nothing of theirs stays behind in this tab (they asked to be deleted).
      queries.removeQueries({ queryKey: ["researcher", id] });
    },
  });
  const view = detail.data?.researcher;
  return (
    <>
      <Heading
        title={view?.researcher.name ?? t("admin.readingroom.reading_room.researcher")}
        lead={t("admin.readingroom.reading_room.a_researcher_of_the_reading")}
      />
      <Tabs />
      {detail.error === null ? null : failure(detail.error)}
      {view === undefined ? null : (
        <>
          <ResearcherForm
            key={view.version}
            stored={view}
            onSaved={() => {
              void refresh();
            }}
          />
          <section className={styles.panel} aria-labelledby="visits-title">
            <h2 id="visits-title" className={styles.sectionTitle}>
              {t("admin.readingroom.reading_room.visits")}
            </h2>
            {visit.error === null ? null : failure(visit.error)}
            <div className={styles.actions}>
              <TextInput
                day
                label={t("admin.readingroom.reading_room.day_of_the_visit")}
                value={day}
                maxLength={10}
                onChange={setDay}
              />
              <Button
                variant="secondary"
                isDisabled={visit.isPending}
                onPress={() => {
                  visit.mutate();
                }}
              >
                {t("admin.readingroom.reading_room.record_a_visit")}
              </Button>
            </div>
            {(detail.data?.visits ?? []).length === 0 ? (
              <p className={styles.meta}>
                {t("admin.readingroom.reading_room.no_visits_recorded")}
              </p>
            ) : (
              <ul>
                {(detail.data?.visits ?? []).map((v) => (
                  <li key={v.visit.id}>{dayText(v.visit.on)}</li>
                ))}
              </ul>
            )}
          </section>
          <section className={styles.panel} aria-labelledby="asked-title">
            <h2 id="asked-title" className={styles.sectionTitle}>
              {t("admin.readingroom.reading_room.requests_and_checkouts")}
            </h2>
            {request.error === null ? null : failure(request.error)}
            <div className={styles.actions}>
              <Button
                variant="secondary"
                expanded={asking}
                onPress={() => {
                  setAsking((on) => !on);
                }}
              >
                {t("admin.readingroom.reading_room.enter_a_request")}
              </Button>
            </div>
            {asking ? (
              <form
                aria-label={t("admin.readingroom.reading_room.request")}
                onSubmit={(event) => {
                  event.preventDefault();
                  request.mutate();
                }}
              >
                <RecordPicker
                  label={t("admin.readingroom.reading_room.box_folder_or_item")}
                  siteId={view.researcher.siteId}
                  value={picked}
                  onChange={setPicked}
                />
                <BookedNoteLazy
                  recordIds={picked === undefined ? [] : [picked.id]}
                  from={localToday()}
                  to={localToday()}
                  nameOf={() => picked?.title ?? ""}
                />
                <TextInput
                  label={t("admin.readingroom.reading_room.note")}
                  value={note}
                  maxLength={2000}
                  onChange={setNote}
                />
                <Button
                  type="submit"
                  variant="primary"
                  isDisabled={request.isPending || picked === undefined}
                >
                  {t("admin.readingroom.reading_room.add_the_request")}
                </Button>
              </form>
            ) : null}
            {mine.error === null ? null : failure(mine.error)}
            {mine.data === undefined ? null : (
              <CheckoutTable rows={mine.data.checkouts} hideResearcher />
            )}
            {mine.data?.more === true ? <MoreCheckouts /> : null}
          </section>
          <section className={styles.panel}>
            <h2 className={styles.sectionTitle}>
              {t("admin.readingroom.reading_room.delete_this_researcher")}
            </h2>
            <p className={styles.meta}>
              {t("admin.readingroom.reading_room.on_the_researcher_s_request")}
            </p>
            {remove.error === null ? null : failure(remove.error)}
            <DeleteResearcher
              onConfirm={() => {
                remove.mutate();
              }}
              busy={remove.isPending}
            />
          </section>
        </>
      )}
    </>
  );
}

function DeleteResearcher(props: { readonly onConfirm: () => void; readonly busy: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        onPress={() => {
          setOpen(true);
        }}
      >
        {t("admin.readingroom.reading_room.delete_this_researcher")}
      </Button>
      <ConfirmPanel
        isOpen={open}
        title={t("admin.readingroom.reading_room.delete_this_researcher_2")}
        confirmLabel={t("admin.readingroom.reading_room.delete")}
        danger
        busy={props.busy}
        onConfirm={props.onConfirm}
        onCancel={() => {
          setOpen(false);
        }}
      >
        {t("admin.readingroom.reading_room.their_record_and_visits_are")}
      </ConfirmPanel>
    </>
  );
}

/** Said where the server left some out, so a full list is never taken for all of it (S-1963). */
function MoreCheckouts() {
  return (
    <Note tone="amber">{t("admin.readingroom.reading_room.only_the_first_checkouts_are")}</Note>
  );
}

const STATUS_LABELS: Readonly<Record<string, string>> = {
  get requested() {
    return t("admin.readingroom.reading_room.requested");
  },
  get out() {
    return t("admin.readingroom.reading_room.out");
  },
  get returned() {
    return t("admin.readingroom.reading_room.returned");
  },
  get cancelled() {
    return t("admin.readingroom.reading_room.cancelled");
  },
};

function CheckoutTable(props: {
  readonly rows: readonly CheckoutRow[];
  readonly hideResearcher?: boolean;
}) {
  const queries = useQueryClient();
  const titles = useRecordTitles(
    props.rows.flatMap((r) => (r.checkout.recordId === null ? [] : [r.checkout.recordId])),
  );
  const step = useMutation({
    mutationFn: (what: { readonly id: string; readonly verb: "out" | "in" | "cancel" }) =>
      api(`/api/checkouts/${enc(what.id)}/${what.verb}`, { body: {} }),
    onSuccess: () => queries.invalidateQueries({ queryKey: ["checkouts"] }),
  });
  if (props.rows.length === 0)
    return <p className={styles.meta}>{t("admin.readingroom.reading_room.nothing_here")}</p>;
  return (
    <>
      {step.error === null ? null : failure(step.error)}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              {props.hideResearcher === true ? null : (
                <th scope="col">{t("admin.readingroom.reading_room.researcher")}</th>
              )}
              <th scope="col">{t("admin.readingroom.reading_room.asked_for")}</th>
              <th scope="col">{t("admin.readingroom.reading_room.where_it_stands")}</th>
              <th scope="col">{t("admin.readingroom.reading_room.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {props.rows.map((row) => {
              const c = row.checkout;
              const href = c.recordId === null ? undefined : recordPath(c.siteId, c.recordId);
              const title = c.recordId === null ? undefined : titles.get(c.recordId);
              const act = (verb: "out" | "in" | "cancel", label: string) => (
                <Button
                  variant="secondary"
                  isDisabled={step.isPending}
                  aria-label={`${label}: ${title ?? t("admin.readingroom.reading_room.this_request")}`}
                  onPress={() => {
                    step.mutate({ id: c.id, verb });
                  }}
                >
                  {label}
                </Button>
              );
              return (
                <tr key={c.id}>
                  {props.hideResearcher === true ? null : (
                    <td>
                      <TextLink href={`/researchers/${c.researcherId}`}>
                        {row.researcherName ?? t("admin.readingroom.reading_room.researcher")}
                      </TextLink>
                    </td>
                  )}
                  <td>
                    {row.recordHidden || href === undefined ? (
                      t("admin.readingroom.reading_room.a_record_you_can_t")
                    ) : (
                      <TextLink href={href}>{title ?? c.recordId ?? ""}</TextLink>
                    )}
                    <div className={styles.meta}>
                      {t("admin.readingroom.reading_room.asked_requested_on", {
                        requestedOn: dayText(c.requestedOn),
                      })}
                    </div>
                  </td>
                  <td>
                    {STATUS_LABELS[row.status] ?? row.status}
                    {row.outAt === null ? null : (
                      <div className={styles.meta}>
                        {t("admin.readingroom.reading_room.out_out_at", {
                          outAt: dayText(localDayOf(row.outAt)),
                        })}
                      </div>
                    )}
                  </td>
                  <td>
                    <div className={styles.actions}>
                      {row.status === "requested"
                        ? act("out", t("admin.readingroom.reading_room.check_out"))
                        : null}
                      {row.status === "out"
                        ? act("in", t("admin.readingroom.reading_room.check_in"))
                        : null}
                      {row.status === "requested"
                        ? act("cancel", t("admin.readingroom.reading_room.cancel"))
                        : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function Checkouts() {
  const [status, setStatus] = useState("out");
  const query = status === "" ? "" : `?status=${enc(status)}`;
  const list = useQuery({
    queryKey: checkoutsKey(query),
    queryFn: () => api<{ checkouts: CheckoutRow[]; more: boolean }>(`/api/checkouts${query}`),
  });
  return (
    <>
      <Heading
        title={t("admin.readingroom.reading_room.checkouts")}
        lead={t("admin.readingroom.reading_room.what_researchers_asked_for_and")}
      />
      <Tabs />
      {list.error === null ? null : failure(list.error)}
      <Choice
        label={t("admin.readingroom.reading_room.show")}
        value={status}
        options={[
          { id: "out", label: t("admin.readingroom.reading_room.out_now_closing_time_list") },
          { id: "requested", label: t("admin.readingroom.reading_room.requested_not_yet_out") },
          { id: "returned", label: t("admin.readingroom.reading_room.returned") },
          { id: "", label: t("admin.readingroom.reading_room.everything") },
        ]}
        onChange={setStatus}
      />
      {list.data?.more === true ? <MoreCheckouts /> : null}
      {list.data === undefined ? null : <CheckoutTable rows={list.data.checkouts} />}
    </>
  );
}
