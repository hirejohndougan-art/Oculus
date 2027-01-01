/**
 * Intake and object exit in the admin (T-168c, D-351, D-354): the list of
 * each, a form to enter or change one, "Accession this" on an open intake
 * (T-168d), and a printable receipt for the owner or the recipient.
 *
 * Intakes and exits are donor data: nothing is decided here. Every list,
 * save and step is the ordinary `/api/intakes` or `/api/exits` call, which
 * the server allows only to Donor relations of the site, with the version
 * the person opened sent as `If-Match`; a refusal is said in words. The
 * receipt is drawn from the same reply and printed from the browser:
 * Oculus keeps nothing of it.
 */
import { localToday } from "../localDay";
import { useMemo, useState } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, serverWords } from "../api";
import { dayText } from "../accessions/model";
import print from "../accessions/Printouts.module.css";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import type { FrameContext } from "../frame/Frame";
import { useMe } from "../frame/useMe";
import { siteToStart } from "../frame/workingSite";
import { t } from "../i18n";
import { AreaWizards, UseWizard } from "../wizard/AreaWizards";
import { Choice, TextInput } from "../records/controls";
import { RecordPicker } from "../records/RecordPicker";
import { useRecordTitles } from "../loans/queries";
import { ownPlaces, useStorage } from "../storage/queries";
import styles from "../records/Records.module.css";
import rows from "../records/Rows.module.css";
import { EntryTermsLazy, ReturnsDueLazy, SignaturePanelLazy } from "./lazy";
import { useSignatures } from "./useSignatures";

export type MovementKind = "intake" | "exit";

interface Party {
  recordId?: string;
  name?: string;
}
interface Thing {
  description: string;
  count?: number;
  recordId?: string;
  condition?: string;
}
/** An intake or an exit as the API shows it (their own keys, loosely). */
interface Movement {
  readonly id: string;
  readonly siteId: string;
  readonly number: string;
  readonly status: string;
  readonly reason: string;
  readonly method?: string;
  readonly objects: readonly Thing[];
  readonly returnBy?: string;
  readonly returnedOn?: string;
  readonly notes?: string;
  readonly accessionId?: string;
  readonly enteredOn?: string;
  readonly plannedOn?: string;
  readonly exitedOn?: string;
  readonly owner?: Party;
  readonly depositor?: Party;
  readonly recipient?: Party;
  readonly authorisedBy?: Party;
  readonly authorisedOn?: string;
  readonly receiptAcceptedOn?: string;
  readonly packingNote?: string;
  readonly [key: string]: unknown;
}
interface View {
  readonly movement: Movement;
  readonly version: number;
  readonly overdue: boolean;
}

const CONFIG = {
  intake: {
    base: "/api/intakes",
    route: "/intakes",
    list: "intakes",
    one: "intake",
    get title() {
      return t("admin.movements.movements.intake");
    },
    get lead() {
      return t("admin.movements.movements.things_that_arrive_before_they_are");
    },
    get statuses(): readonly (readonly [string, string])[] {
      return [
        ["open", t("admin.movements.movements.open")],
        ["returned", t("admin.movements.movements.returned_to_the_owner")],
        ["kept", t("admin.movements.movements.kept")],
        ["closed", t("admin.movements.movements.closed")],
      ];
    },
    get reasons(): readonly (readonly [string, string])[] {
      return [
        ["enquiry", t("admin.movements.movements.enquiry")],
        ["identification", t("admin.movements.movements.for_identification")],
        ["offered_as_gift", t("admin.movements.movements.offered_as_a_gift")],
        ["offered_for_sale", t("admin.movements.movements.offered_for_sale")],
        ["deposit", t("admin.movements.movements.deposit")],
        ["loan_in", t("admin.movements.movements.loan_in")],
        ["commission", t("admin.movements.movements.commission")],
        ["found_in_collection", t("admin.movements.movements.found_in_the_collection")],
        ["unsolicited", t("admin.movements.movements.unsolicited")],
        ["other", t("admin.movements.movements.other")],
      ];
    },
    get methods(): readonly (readonly [string, string])[] {
      return [
        ["in_person", t("admin.movements.movements.in_person")],
        ["post", t("admin.movements.movements.by_post")],
        ["courier", t("admin.movements.movements.by_courier")],
        ["collected", t("admin.movements.movements.collected_by_staff")],
        ["found", t("admin.movements.movements.found")],
        ["other", t("admin.movements.movements.other")],
      ];
    },
    first: "owner",
    get firstLabel() {
      return t("admin.movements.movements.owner");
    },
    second: "depositor",
    get secondLabel() {
      return t("admin.movements.movements.depositor_if_not_the_owner");
    },
    newStatus: "open",
  },
  exit: {
    base: "/api/exits",
    route: "/exits",
    list: "exits",
    one: "exit",
    get title() {
      return t("admin.movements.movements.object_exit");
    },
    get lead() {
      return t("admin.movements.movements.anything_that_leaves_for_any_reason");
    },
    get statuses(): readonly (readonly [string, string])[] {
      return [
        ["planned", t("admin.movements.movements.planned")],
        ["done", t("admin.movements.movements.done_it_has_left")],
        ["returned", t("admin.movements.movements.returned")],
        ["cancelled", t("admin.movements.movements.cancelled")],
      ];
    },
    get reasons(): readonly (readonly [string, string])[] {
      return [
        ["return_to_owner", t("admin.movements.movements.return_to_the_owner")],
        ["transfer", t("admin.movements.movements.transfer")],
        ["disposal", t("admin.movements.movements.disposal")],
        ["sale", t("admin.movements.movements.sale")],
        // Made only by a NAGPRA repatriation request (T-171e).
        ["repatriation", t("admin.movements.movements.repatriation_nagpra")],
        ["conservation", t("admin.movements.movements.conservation_off_site")],
        ["photography", t("admin.movements.movements.photography")],
        ["research", t("admin.movements.movements.research")],
        ["other", t("admin.movements.movements.other")],
      ];
    },
    get methods(): readonly (readonly [string, string])[] {
      return [
        ["in_person", t("admin.movements.movements.in_person")],
        ["post", t("admin.movements.movements.by_post")],
        ["courier", t("admin.movements.movements.by_courier")],
        ["collected", t("admin.movements.movements.collected")],
        ["other", t("admin.movements.movements.other")],
      ];
    },
    first: "recipient",
    get firstLabel() {
      return t("admin.movements.movements.recipient");
    },
    second: "authorisedBy",
    get secondLabel() {
      return t("admin.movements.movements.authorised_by");
    },
    newStatus: "planned",
  },
} as const;

/** The wizard for each (T-191), beside its form (S-931). */
const MOVEMENT_WIZARDS = { intake: "add-object-entry", exit: "add-object-exit" } as const;

/** The longest notes (core's `MAX_STORAGE_NOTE_LENGTH`). */
const MAX_NOTES = 2_000;

const enc = encodeURIComponent;
const listKey = (kind: MovementKind) => ["movements", kind] as const;
const oneKey = (kind: MovementKind, id: string) => ["movements", kind, id] as const;

/** The reply's own key (`intake` or `exit`) is the movement. */
function viewOf(kind: MovementKind, reply: Record<string, unknown>): View {
  return {
    movement: reply[CONFIG[kind].one] as Movement,
    version: Number(reply.version),
    overdue: reply.overdue === true,
  };
}

function failure(error: unknown) {
  const status = error instanceof ApiError ? error.status : undefined;
  return (
    <Note tone="amber" alert>
      {status === 403
        ? t("admin.movements.movements.you_may_not_see_this")
        : status === 412
          ? t("care.stale")
          : serverWords(error)}
    </Note>
  );
}

function Heading(props: { readonly kind: MovementKind; readonly title?: string }) {
  return (
    <div className={`${styles.header} ${print.screenOnly}`}>
      <div>
        <h1 className={frame.pageTitle}>{props.title ?? CONFIG[props.kind].title}</h1>
        <p className={frame.lead}>{CONFIG[props.kind].lead}</p>
      </div>
    </div>
  );
}

const label = (pairs: readonly (readonly [string, string])[], id: string | undefined) =>
  pairs.find(([k]) => k === id)?.[1] ?? id ?? "";

export function MovementList(props: { readonly kind: MovementKind }) {
  const { kind } = props;
  const c = CONFIG[kind];
  const list = useQuery({
    queryKey: listKey(kind),
    queryFn: async () =>
      (await api<Record<string, Record<string, unknown>[]>>(c.base))[c.list]?.map((v) =>
        viewOf(kind, v),
      ) ?? [],
  });
  return (
    <>
      <Heading kind={kind} />
      {list.error === null ? null : failure(list.error)}
      <AreaWizards
        home={kind === "intake" ? "intakes" : "exits"}
        main={{
          key: MOVEMENT_WIZARDS[kind],
          label: t("admin.movements.movements.new_title", { title: c.title.toLowerCase() }),
        }}
      />
      {/* What is due back (S-631), with its reminder. */}
      <ReturnsDueLazy kind={kind} />
      {list.data === undefined ? null : list.data.length === 0 ? (
        <p className={styles.meta}>{t(`movements.none_yet.${kind}`)}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.cardTable}`}>
            <thead>
              <tr>
                <th scope="col">{t("admin.movements.movements.number")}</th>
                <th scope="col">{t("admin.movements.movements.day")}</th>
                <th scope="col">{t("admin.movements.movements.reason")}</th>
                <th scope="col">{t("admin.movements.movements.status")}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map(({ movement: m, overdue }) => (
                <tr key={m.id}>
                  <td>
                    <TextLink href={`${c.route}/${m.id}`}>{m.number}</TextLink>
                  </td>
                  <td>{dayText(m.enteredOn ?? m.exitedOn ?? m.plannedOn)}</td>
                  <td>{label(c.reasons, m.reason)}</td>
                  <td>
                    {label(c.statuses, m.status)}
                    {overdue ? t("admin.movements.movements.overdue") : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {/* What people accept when they leave things (S-631). */}
      {kind === "intake" && list.data !== undefined ? <EntryTermsLazy /> : null}
    </>
  );
}

interface Draft {
  /** The linked agent records of the two parties (T-168c), when picked. */
  firstId: string;
  secondId: string;
  /** The intake an exit returns (T-168c). */
  intakeId: string;
  siteId: string;
  number: string;
  status: string;
  day: string;
  exitedOn: string;
  reason: string;
  method: string;
  first: string;
  second: string;
  returnBy: string;
  returnedOn: string;
  receiptAcceptedOn: string;
  authorisedOn: string;
  notes: string;
  objects: Thing[];
}

function draftOf(kind: MovementKind, m: Movement | undefined, site: string): Draft {
  const c = CONFIG[kind];
  const party = (key: string) => (m?.[key] as Party | undefined)?.name ?? "";
  const partyId = (key: string) => (m?.[key] as Party | undefined)?.recordId ?? "";
  return {
    firstId: partyId(c.first),
    secondId: partyId(c.second),
    intakeId: typeof m?.intakeId === "string" ? m.intakeId : "",
    siteId: m?.siteId ?? site,
    number: m?.number ?? "",
    status: m?.status ?? c.newStatus,
    day: (kind === "intake" ? m?.enteredOn : m?.plannedOn) ?? "",
    exitedOn: m?.exitedOn ?? "",
    reason: m?.reason ?? c.reasons[0]?.[0] ?? "",
    method: m?.method ?? "",
    first: party(c.first),
    second: party(c.second),
    returnBy: m?.returnBy ?? "",
    returnedOn: m?.returnedOn ?? "",
    receiptAcceptedOn: m?.receiptAcceptedOn ?? "",
    authorisedOn: m?.authorisedOn ?? "",
    notes: m?.notes ?? "",
    objects: m === undefined ? [{ description: "" }] : m.objects.map((o) => ({ ...o })),
  };
}

/** The whole record to save: what the stored one holds, with the form's changes on top. */
export function movementBody(
  kind: MovementKind,
  d: Draft,
  stored: Movement | undefined,
  today: string,
): Record<string, unknown> {
  const c = CONFIG[kind];
  // The service sets the ID, the organization and the accession.
  const out: Record<string, unknown> = Object.fromEntries(
    Object.entries(stored ?? {}).filter(
      ([k]) => k !== "id" && k !== "organizationId" && k !== "accessionId",
    ),
  );
  const set = (key: string, value: string) => {
    out[key] = value.trim() === "" ? undefined : value.trim();
  };
  const party = (key: string, name: string, recordId: string) => {
    const next: Party = { ...(recordId === "" ? {} : { recordId }) };
    if (name.trim() !== "") next.name = name.trim();
    out[key] = next.recordId === undefined && next.name === undefined ? undefined : next;
  };
  out.siteId = d.siteId;
  out.number = d.number.trim();
  out.status = d.status;
  out.reason = d.reason;
  set("method", d.method);
  party(c.first, d.first, d.firstId);
  party(c.second, d.second, d.secondId);
  set("returnBy", d.returnBy);
  set("notes", d.notes);
  if (kind === "intake") {
    out.enteredOn = d.day.trim() === "" ? today : d.day.trim();
    set("receiptAcceptedOn", d.receiptAcceptedOn);
    set("returnedOn", d.status === "returned" ? d.returnedOn : "");
  } else {
    set("plannedOn", d.day);
    const left = d.status === "done" || d.status === "returned";
    set("exitedOn", left ? d.exitedOn : "");
    set("returnedOn", d.status === "returned" ? d.returnedOn : "");
    set("authorisedOn", d.authorisedOn);
    set("intakeId", d.intakeId);
  }
  out.objects = d.objects
    .filter((o) => o.description.trim() !== "" || o.recordId !== undefined)
    .map((o) => {
      const { condition, ...rest } = o;
      return {
        ...rest,
        description: o.description.trim(),
        ...(condition === undefined || condition.trim() === ""
          ? {}
          : { condition: condition.trim() }),
      };
    });
  // JSON leaves out what is undefined.
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

export function MovementScreen(props: { readonly kind: MovementKind; readonly isNew?: boolean }) {
  const { kind } = props;
  const c = CONFIG[kind];
  const id = useParams().movementId ?? "";
  const navigate = useNavigate();
  const queries = useQueryClient();
  const me = useMe();
  const read = useQuery({
    queryKey: oneKey(kind, id),
    queryFn: async () => viewOf(kind, await api<Record<string, unknown>>(`${c.base}/${enc(id)}`)),
    enabled: props.isNew !== true,
  });
  // The site a new one starts on is read once, so it waits for the sites.
  if (props.isNew === true && me.data === undefined) {
    return (
      <>
        <Heading kind={kind} />
        {me.error === null ? (
          <p role="status">{t("admin.movements.movements.loading")}</p>
        ) : (
          failure(me.error)
        )}
      </>
    );
  }
  if (props.isNew !== true && read.data === undefined) {
    return (
      <>
        <Heading kind={kind} />
        {read.error === null ? (
          <p role="status">{t("admin.movements.movements.loading")}</p>
        ) : (
          failure(read.error)
        )}
      </>
    );
  }
  return (
    <>
      <BackLink href={c.route}>{t("common.back_to", { place: c.title })}</BackLink>
      <MovementForm
        key={`${id}-${String(read.data?.version)}`}
        kind={kind}
        stored={read.data}
        sites={me.data?.sites ?? []}
        site={siteToStart(me.data) ?? ""}
        onSaved={async (view) => {
          await queries.invalidateQueries({ queryKey: listKey(kind) });
          queries.setQueryData(oneKey(kind, view.movement.id), view);
          if (props.isNew === true) await navigate(`${c.route}/${view.movement.id}`);
        }}
      />
    </>
  );
}

/** What a linked record is called: its title, else what was typed for it, never its ID. */
function shownTitle(titles: ReadonlyMap<string, string | null>, id: string, typed: string): string {
  if (titles.get(id) != null) return titles.get(id) ?? "";
  return typed.trim() === "" ? t("admin.storage.container.a_record") : typed;
}

/** A party's link to a person, family or organization record, chosen by search (T-168c). */
function PartyLink(props: {
  readonly label: string;
  readonly siteId: string;
  readonly name: string;
  readonly recordId: string;
  readonly onChange: (recordId: string, name?: string) => void;
}) {
  // The record's own name, not the one typed above, which may be another's.
  const titles = useRecordTitles(props.recordId === "" ? [] : [props.recordId]);
  return (
    <RecordPicker
      label={t("movements.party_record", { label: props.label })}
      siteId={props.siteId}
      source="agents"
      value={
        props.recordId === ""
          ? undefined
          : { id: props.recordId, title: shownTitle(titles, props.recordId, props.name) }
      }
      onChange={(picked) => {
        props.onChange(
          picked?.id ?? "",
          picked !== undefined && props.name === "" ? picked.title : undefined,
        );
      }}
    />
  );
}

/** The intake an exit returns, chosen from the intakes the person may see (T-168c). */
function IntakeLink(props: { readonly value: string; readonly onChange: (id: string) => void }) {
  const list = useQuery({
    queryKey: listKey("intake"),
    queryFn: async () =>
      (await api<Record<string, Record<string, unknown>[]>>(CONFIG.intake.base))[
        CONFIG.intake.list
      ]?.map((v) => viewOf("intake", v)) ?? [],
  });
  const options = (list.data ?? []).map((v) => ({ id: v.movement.id, label: v.movement.number }));
  // A stored link to an intake the person can't list is kept, not dropped.
  if (props.value !== "" && !options.some((o) => o.id === props.value)) {
    options.push({ id: props.value, label: props.value });
  }
  return (
    <Choice
      label={t("movements.intake")}
      value={props.value}
      options={[{ id: "", label: t("movements.intake.none") }, ...options]}
      onChange={props.onChange}
    />
  );
}

/**
 * Each catalogued object of a done exit gets its move out in the storage log
 * (T-168b2's `POST /api/exits/:id/moves`): where it went, on the day it
 * left. The service checks who may, the object and the day; a refusal is said
 * in words. An object already moved says so.
 */
function MoveOut(props: { readonly stored: View; readonly unsaved: boolean }) {
  const { movement, version } = props.stored;
  const queries = useQueryClient();
  const storage = useStorage();
  const [where, setWhere] = useState<Record<string, string>>({});
  const [recorded, setRecorded] = useState(false);
  // The places outside first, then the others by path ("Shelf 1" alone may be any).
  const { places, only } = useMemo(() => {
    const outside = (storage.data?.locations ?? [])
      .map((l) => l.location)
      .filter((l) => l.kind === "external")
      .map((l) => ({ id: l.id, label: l.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return {
      places: [...outside, ...(storage.data === undefined ? [] : ownPlaces(storage.data))],
      // Filled in only when there is one place it can have gone (S-1984).
      only: outside.length === 1 ? (outside[0]?.id ?? "") : "",
    };
  }, [storage.data]);
  const moved = new Set(
    (Array.isArray(movement.moves) ? (movement.moves as { recordId: string }[]) : []).map(
      (m) => m.recordId,
    ),
  );
  const move = useMutation({
    mutationFn: (recordId: string) =>
      api(`/api/exits/${enc(movement.id)}/moves`, {
        body: { move: { recordId, locationId: where[recordId] ?? only } },
        ifMatch: version,
      }),
    onSuccess: async () => {
      setRecorded(true);
      await queries.invalidateQueries({ queryKey: ["movements"] });
    },
  });
  const linked = movement.objects.flatMap((o, i) =>
    o.recordId === undefined ? [] : [{ recordId: o.recordId, number: i + 1 }],
  );
  return (
    <section className={styles.panel} aria-labelledby="moveout-title">
      <h2 id="moveout-title" className={styles.sectionTitle}>
        {t("movements.moveout.heading")}
      </h2>
      <p className={styles.meta}>{t("movements.moveout.lead")}</p>
      {move.error === null ? null : failure(move.error)}
      {recorded && move.error === null ? (
        <Note tone="green">{t("movements.moveout.saved")}</Note>
      ) : null}
      {linked.length === 0 ? <p className={styles.meta}>{t("movements.moveout.none")}</p> : null}
      {linked.map((o) =>
        moved.has(o.recordId) ? (
          <p key={o.recordId}>{t("movements.moveout.done", { number: o.number })}</p>
        ) : (
          <div key={o.recordId} className={styles.actions}>
            <Choice
              label={t("movements.moveout.where", { number: o.number })}
              value={where[o.recordId] ?? only}
              options={places}
              onChange={(id) => {
                setWhere((w) => ({ ...w, [o.recordId]: id }));
              }}
            />
            <Button
              variant="secondary"
              isDisabled={move.isPending || props.unsaved || (where[o.recordId] ?? only) === ""}
              onPress={() => {
                move.mutate(o.recordId);
              }}
            >
              {t("movements.moveout.record")}
            </Button>
          </div>
        ),
      )}
    </section>
  );
}

function MovementForm(props: {
  readonly kind: MovementKind;
  readonly stored: View | undefined;
  readonly sites: readonly { readonly siteId: string; readonly siteName: string }[];
  /** The site a new one starts on. */
  readonly site: string;
  readonly onSaved: (view: View) => Promise<void>;
}) {
  const { kind, stored } = props;
  const c = CONFIG[kind];
  const today = localToday();
  const [kept] = useState(() => draftOf(kind, stored?.movement, props.site));
  const [draft, setDraft] = useState(kept);
  // What the panels below do reads it all again, which would lose these.
  const unsaved = stored !== undefined && JSON.stringify(draft) !== JSON.stringify(kept);
  const objectTitles = useRecordTitles(
    draft.objects.flatMap((o) => (o.recordId === undefined ? [] : [o.recordId])),
  );
  const set = (change: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...change }));
  };
  const [accessioning, setAccessioning] = useState(false);
  const [accessionNumber, setAccessionNumber] = useState("");
  const queries = useQueryClient();
  const save = useMutation({
    mutationFn: async () => {
      const body = { [c.one]: movementBody(kind, draft, stored?.movement, today) };
      const reply =
        stored === undefined
          ? await api<Record<string, unknown>>(c.base, { body })
          : await api<Record<string, unknown>>(`${c.base}/${enc(stored.movement.id)}`, {
              method: "PUT",
              body,
              ifMatch: stored.version,
            });
      return viewOf(kind, reply);
    },
    onSuccess: props.onSaved,
  });
  const accession = useMutation({
    mutationFn: () =>
      api<{ accession?: { id?: string } }>(
        `${c.base}/${enc(stored?.movement.id ?? "")}/accession`,
        {
          body: {
            accession: { number: { value: accessionNumber.trim() } },
            intakeVersion: stored?.version,
          },
        },
      ),
    onSuccess: async () => {
      setAccessioning(false);
      await queries.invalidateQueries({ queryKey: ["movements"] });
    },
  });
  const text = (key: Exclude<keyof Draft, "objects">, text: string, day = false) => (
    <TextInput
      day={day}
      label={text}
      value={draft[key]}
      maxLength={200}
      onChange={(v) => {
        set({ [key]: v });
      }}
    />
  );
  const accessioned = stored?.movement.status === "accessioned";
  const day = true;
  return (
    <>
      <Heading
        kind={kind}
        title={
          stored === undefined
            ? t("admin.movements.movements.new_title", { title: c.title.toLowerCase() })
            : `${c.title} ${stored.movement.number}`
        }
      />
      {stored === undefined ? <UseWizard job={MOVEMENT_WIZARDS[kind]} /> : null}
      <form
        className={styles.panel}
        aria-label={c.title}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        {save.error === null ? null : failure(save.error)}
        {stored === undefined ? (
          <Choice
            label={t("admin.movements.movements.site")}
            value={draft.siteId}
            options={props.sites.map((s) => ({ id: s.siteId, label: s.siteName }))}
            onChange={(siteId) => {
              set({ siteId });
            }}
            isRequired
          />
        ) : null}
        {text(
          "number",
          kind === "intake"
            ? t("admin.movements.movements.entry_number")
            : t("admin.movements.movements.exit_number"),
        )}
        {accessioned ? (
          <p className={styles.meta}>{t("admin.movements.movements.accessioned_it_stays_so")}</p>
        ) : (
          <Choice
            label={t("admin.movements.movements.status")}
            value={draft.status}
            options={c.statuses.map(([k, v]) => ({ id: k, label: v }))}
            onChange={(status) => {
              set({ status });
            }}
          />
        )}
        {text(
          "day",
          kind === "intake"
            ? t("admin.movements.movements.day_it_arrived")
            : t("admin.movements.movements.day_planned"),
          day,
        )}
        {/* Kept only for one that has left, so it isn't asked of a planned one (S-1984). */}
        {kind === "exit" && (draft.status === "done" || draft.status === "returned")
          ? text("exitedOn", t("admin.movements.movements.day_it_left"), day)
          : null}
        <Choice
          label={t("admin.movements.movements.reason")}
          value={draft.reason}
          options={c.reasons
            .filter(([k]) =>
              // A repatriation keeps its reason; nothing else is given it here.
              draft.reason === "repatriation" ? k === "repatriation" : k !== "repatriation",
            )
            .map(([k, v]) => ({ id: k, label: v }))}
          onChange={(reason) => {
            set({ reason });
          }}
        />
        <Choice
          label={t("admin.movements.movements.how")}
          value={draft.method}
          options={[
            { id: "", label: t("admin.movements.movements.not_recorded") },
            ...c.methods.map(([k, v]) => ({ id: k, label: v })),
          ]}
          onChange={(method) => {
            set({ method });
          }}
        />
        {text("first", c.firstLabel)}
        <PartyLink
          label={c.firstLabel}
          siteId={draft.siteId}
          name={draft.first}
          recordId={draft.firstId}
          onChange={(recordId, name) => {
            set({ firstId: recordId, ...(name === undefined ? {} : { first: name }) });
          }}
        />
        {text("second", c.secondLabel)}
        <PartyLink
          label={c.secondLabel}
          siteId={draft.siteId}
          name={draft.second}
          recordId={draft.secondId}
          onChange={(recordId, name) => {
            set({ secondId: recordId, ...(name === undefined ? {} : { second: name }) });
          }}
        />
        {kind === "exit" ? (
          <IntakeLink
            value={draft.intakeId}
            onChange={(intakeId) => {
              set({ intakeId });
            }}
          />
        ) : null}
        {kind === "exit"
          ? text("authorisedOn", t("admin.movements.movements.day_it_was_authorised"), day)
          : null}
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>
            {kind === "intake"
              ? t("admin.movements.movements.what_came_in")
              : t("admin.movements.movements.what_leaves")}
          </legend>
          {draft.objects.map((o, i) => (
            <div key={i} className={rows.thing}>
              <TextInput
                label={t("admin.movements.movements.object_value", { value: i + 1 })}
                value={o.description}
                maxLength={200}
                onChange={(v) => {
                  set({
                    objects: draft.objects.map((x, j) => (j === i ? { ...x, description: v } : x)),
                  });
                }}
              />
              <TextInput
                label={t("admin.movements.movements.condition_of_object_value", { value: i + 1 })}
                value={o.condition ?? ""}
                maxLength={200}
                onChange={(v) => {
                  set({
                    objects: draft.objects.map((x, j) => (j === i ? { ...x, condition: v } : x)),
                  });
                }}
              />
              <RecordPicker
                label={t("movements.object_record", { number: i + 1 })}
                siteId={draft.siteId}
                value={
                  o.recordId === undefined
                    ? undefined
                    : {
                        id: o.recordId,
                        title: shownTitle(objectTitles, o.recordId, o.description),
                      }
                }
                onChange={(picked) => {
                  set({
                    objects: draft.objects.map((x, j) => {
                      if (j !== i) return x;
                      const rest = Object.fromEntries(
                        Object.entries(x).filter(([k]) => k !== "recordId"),
                      ) as unknown as Thing;
                      return picked === undefined
                        ? rest
                        : {
                            ...rest,
                            recordId: picked.id,
                            description: x.description === "" ? picked.title : x.description,
                          };
                    }),
                  });
                }}
              />
              <Button
                variant="secondary"
                isDisabled={draft.objects.length === 1}
                aria-label={t("admin.movements.movements.remove_object_value", { value: i + 1 })}
                onPress={() => {
                  set({ objects: draft.objects.filter((_, j) => j !== i) });
                }}
              >
                {t("admin.movements.movements.remove")}
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            onPress={() => {
              set({ objects: [...draft.objects, { description: "" }] });
            }}
          >
            {t("admin.movements.movements.add_an_object")}
          </Button>
        </fieldset>
        {text(
          "returnBy",
          kind === "intake"
            ? t("admin.movements.movements.agreed_return_day")
            : t("admin.movements.movements.expected_back_by"),
          day,
        )}
        {kind === "intake"
          ? text(
              "receiptAcceptedOn",
              t("admin.movements.movements.day_the_owner_accepted_the_receipt"),
              day,
            )
          : null}
        {draft.status === "returned"
          ? text("returnedOn", t("admin.movements.movements.day_it_came_back"), day)
          : null}
        <TextInput
          label={t("admin.movements.movements.notes")}
          value={draft.notes}
          maxLength={MAX_NOTES}
          multiline
          help={t("admin.movements.movements.required_to_close_an_intake_or")}
          onChange={(notes) => {
            set({ notes });
          }}
        />
        <div className={styles.actions}>
          <Button
            type="submit"
            variant="primary"
            isDisabled={save.isPending || draft.number.trim() === ""}
          >
            {stored === undefined
              ? t("admin.movements.movements.enter_title", { title: c.title.toLowerCase() })
              : t("admin.movements.movements.save")}
          </Button>
          {stored === undefined ? null : (
            <TextLink href={`${c.route}/${stored.movement.id}/receipt`}>
              {t("admin.movements.movements.print_receipt")}
            </TextLink>
          )}
        </div>
      </form>
      {unsaved ? <p className={styles.meta}>{t("movements.save_first")}</p> : null}
      {/* The depositor's or the receiver's signature (S-631). */}
      {stored === undefined ? null : (
        <SignaturePanelLazy
          kind={kind}
          id={stored.movement.id}
          unsaved={unsaved}
          suggested={
            (kind === "intake"
              ? (stored.movement.depositor?.name ?? stored.movement.owner?.name)
              : stored.movement.recipient?.name) ?? ""
          }
        />
      )}
      {kind === "exit" && stored?.movement.status === "done" ? (
        <MoveOut stored={stored} unsaved={unsaved} />
      ) : null}
      {kind === "intake" && stored?.movement.status === "open" ? (
        <section className={styles.panel} aria-labelledby="accession-title">
          <h2 id="accession-title" className={styles.sectionTitle}>
            {t("admin.movements.movements.accession_this")}
          </h2>
          <p className={styles.meta}>
            {t("admin.movements.movements.makes_an_accession_from_this")}
          </p>
          {accession.error === null ? null : failure(accession.error)}
          <Button
            variant="secondary"
            expanded={accessioning}
            onPress={() => {
              setAccessioning((on) => !on);
            }}
          >
            {t("admin.movements.movements.accession_this")}
          </Button>
          {accessioning ? (
            <div className={styles.actions}>
              <TextInput
                label={t("admin.movements.movements.accession_number")}
                value={accessionNumber}
                maxLength={200}
                onChange={setAccessionNumber}
              />
              <Button
                variant="primary"
                isDisabled={accession.isPending || unsaved || accessionNumber.trim() === ""}
                onPress={() => {
                  accession.mutate();
                }}
              >
                {t("admin.movements.movements.make_the_accession")}
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
      {typeof stored?.movement.loanId !== "string" ? null : (
        <p>
          <TextLink href={`/loans/${stored.movement.loanId}`}>
            {t("admin.movements.movements.see_its_loan")}
          </TextLink>
        </p>
      )}
      {stored?.movement.accessionId === undefined ? null : (
        <p>
          <TextLink href={`/accessions/${stored.movement.accessionId}`}>
            {t("admin.movements.movements.see_its_accession")}
          </TextLink>
        </p>
      )}
    </>
  );
}

/** The receipt for the owner (intake) or the recipient (exit), to print. */
export function MovementReceipt(props: { readonly kind: MovementKind }) {
  const { kind } = props;
  const c = CONFIG[kind];
  const id = useParams().movementId ?? "";
  const { me } = useOutletContext<FrameContext>();
  const read = useQuery({
    queryKey: oneKey(kind, id),
    queryFn: async () => viewOf(kind, await api<Record<string, unknown>>(`${c.base}/${enc(id)}`)),
  });
  const signed = useSignatures(kind, id);
  const parties = ["owner", "depositor", "recipient", "authorisedBy"].flatMap((key) => {
    const party = read.data?.movement[key] as Party | undefined;
    return party?.recordId === undefined || party.name !== undefined ? [] : [party.recordId];
  });
  const titles = useRecordTitles(parties);
  const back = (
    <BackLink href={`${c.route}/${id}`}>{t("common.back_to", { place: c.title })}</BackLink>
  );
  if (read.data === undefined) {
    return (
      <>
        {back}
        {read.error === null ? (
          <p role="status">{t("admin.movements.movements.loading")}</p>
        ) : (
          failure(read.error)
        )}
      </>
    );
  }
  // Never offered to print before its terms and signature are there (S-1983).
  // Once a reading has failed the receipt stays up and says so: waiting again
  // would take the panel below away and bring it back, asking for ever.
  if (signed.isPending && signed.errorUpdateCount === 0)
    return <p role="status">{t("admin.movements.movements.loading")}</p>;
  const m = read.data.movement;
  const person = (key: string) => {
    const party = m[key] as Party | undefined;
    // Someone linked by their record alone is named by it.
    return party?.name ?? titles.get(party?.recordId ?? "") ?? "";
  };
  const rows: [string, string][] =
    kind === "intake"
      ? [
          [t("admin.movements.movements.entry_number"), m.number],
          [t("admin.movements.movements.day_received"), dayText(m.enteredOn)],
          [t("admin.movements.movements.reason"), label(c.reasons, m.reason)],
          [t("admin.movements.movements.owner"), person("owner")],
          [t("admin.movements.movements.depositor"), person("depositor")],
          [t("admin.movements.movements.agreed_return_day"), dayText(m.returnBy)],
        ]
      : [
          [t("admin.movements.movements.exit_number"), m.number],
          [t("admin.movements.movements.day_it_leaves"), dayText(m.exitedOn ?? m.plannedOn)],
          [t("admin.movements.movements.reason"), label(c.reasons, m.reason)],
          [t("admin.movements.movements.recipient"), person("recipient")],
          [t("admin.movements.movements.authorised_by"), person("authorisedBy")],
          [t("admin.movements.movements.expected_back_by"), dayText(m.returnBy)],
        ];
  return (
    <>
      {back}
      <div className={print.screenOnly}>
        <div className={styles.actions}>
          <Button
            variant="primary"
            onPress={() => {
              window.print();
            }}
          >
            {t("admin.movements.movements.print_the_receipt")}
          </Button>
        </div>
        {signed.data === undefined ? (
          <Note tone="amber" alert>
            {t("movements.signatures_unread")}
          </Note>
        ) : null}
      </div>
      <div className={print.sheet}>
        <h1 className={print.sheetTitle}>
          {kind === "intake"
            ? t("admin.movements.movements.receipt_for_objects_received")
            : t("admin.movements.movements.receipt_for_objects_released")}
        </h1>
        <p className={print.sheetMeta}>{me.organizationName}</p>
        <table className={print.register}>
          <tbody>
            {rows
              .filter(([, v]) => v !== "")
              .map(([k, v]) => (
                <tr key={k}>
                  <th scope="row">{k}</th>
                  <td>{v}</td>
                </tr>
              ))}
          </tbody>
        </table>
        <table className={print.register} aria-label={t("admin.movements.movements.objects")}>
          <thead>
            <tr>
              <th scope="col">{t("admin.movements.movements.object")}</th>
              <th scope="col">{t("admin.movements.movements.number")}</th>
              <th scope="col">{t("admin.movements.movements.condition")}</th>
            </tr>
          </thead>
          <tbody>
            {m.objects.map((o, i) => (
              <tr key={i}>
                <td>{o.description}</td>
                <td>{o.count ?? 1}</td>
                <td>{o.condition ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {/* The terms, and the signature when it is still for this (S-631). */}
        <SignaturePanelLazy kind={kind} id={m.id} receipt />
        <p className={print.signature}>
          {kind === "intake"
            ? t("admin.movements.movements.signed_for_the_owner_date")
            : t("admin.movements.movements.signed_by_the_recipient_date")}
        </p>
        <p className={print.signature}>
          {t("admin.movements.movements.signed_for_organization_name_date", {
            organizationName: me.organizationName,
          })}
        </p>
      </div>
    </>
  );
}
