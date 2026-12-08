/**
 * A donor's giving on their page (T-142f1, D-338): memberships, gifts,
 * pledges and volunteering, each listed as the server gives it, with a short
 * form to add one. Amounts (gifts, pledges' totals and standing) show only
 * when the server sends them: it leaves them out for anyone without the
 * Finances permission, and this screen never guesses them. A section the
 * person may not read (403) says so; one with nothing yet says that.
 *
 * STAFF ONLY: donors and volunteers are real people (D-001).
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { dayText } from "./model";

interface Money {
  readonly amount: string;
  readonly currency: string;
}

interface MembershipView {
  readonly membership: {
    readonly id: string;
    readonly levelKey: string;
    readonly joinedOn: string;
    readonly renewedOn?: string;
    readonly expiresOn?: string;
    readonly status: string;
  };
  readonly version: number;
}

interface LevelView {
  readonly level: { readonly key: string; readonly label: string; readonly retired?: true };
}

interface DesignationView {
  readonly designation: { readonly key: string; readonly label: string; readonly retired?: true };
}

interface GiftView {
  readonly gift: {
    readonly id: string;
    readonly receivedOn: string;
    readonly amount?: Money;
    readonly method: string;
    readonly fundKey?: string;
    readonly campaignKey?: string;
    readonly acknowledgedOn?: string;
    readonly voided?: true;
    readonly anonymous?: true;
  };
}

interface PledgeView {
  readonly pledge: {
    readonly id: string;
    readonly pledgedOn: string;
    readonly total?: Money;
    readonly schedule: string;
    readonly installments: number;
    readonly status: string;
  };
  readonly standing?: {
    readonly paid: Money;
    readonly remaining: Money;
    readonly overdue: Money;
    readonly nextDueOn?: string;
  };
}

interface VolunteerPage {
  readonly profile?: {
    readonly volunteer: { readonly skills: readonly string[]; readonly status: string };
  };
  readonly hours: readonly {
    readonly entry: {
      readonly id: string;
      readonly workedOn: string;
      readonly hours: number;
      readonly task: string;
      readonly voided?: true;
    };
  }[];
  readonly totalHours: number;
}

const METHOD_WORDS: Readonly<Record<string, string>> = {
  cash: "Cash",
  cheque: "Cheque",
  card: "Card",
  bank_transfer: "Bank transfer",
  online: "Online",
  in_kind: "In kind",
  other: "Other",
};

/** An amount as words: "250.00 USD". */
export function moneyText(money: Money | undefined): string {
  return money === undefined ? "—" : `${money.amount} ${money.currency}`;
}

const enc = encodeURIComponent;

/** A read that answers `null` for 403 (the section isn't theirs) instead of failing. */
async function readOrNull<T>(path: string): Promise<T | null> {
  try {
    return await api<T>(path);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
    throw error;
  }
}

function Section(props: {
  readonly id: string;
  readonly title: string;
  readonly children: React.ReactNode;
}) {
  return (
    <section className={styles.panel} aria-labelledby={props.id}>
      <h2 id={props.id} className={styles.sectionTitle}>
        {props.title}
      </h2>
      {props.children}
    </section>
  );
}

/** What saving said, shown under a form. */
function Outcome(props: { readonly outcome: { ok: boolean; text: string } | undefined }) {
  if (props.outcome === undefined) return null;
  return (
    <div role="status">
      <Note tone={props.outcome.ok ? "green" : "amber"}>{props.outcome.text}</Note>
    </div>
  );
}

function failure(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) {
    return "Not saved: your role doesn't include this (Donor relations, and Finances for amounts).";
  }
  if (error instanceof ApiError) {
    const issues = (error.body as { issues?: { message?: unknown }[] }).issues;
    const messages = (issues ?? [])
      .map((i) => (typeof i.message === "string" ? i.message : ""))
      .filter((m) => m !== "");
    if (messages.length > 0) return `Not saved: ${messages.join(" ")}`;
  }
  return `Not saved. ${problemText(error)}`;
}

export function Giving(props: { readonly agentId: string }) {
  const { agentId } = props;
  const queries = useQueryClient();
  const key = ["giving", agentId] as const;
  const memberships = useQuery({
    queryKey: [...key, "memberships"],
    queryFn: () =>
      readOrNull<{ memberships: MembershipView[] }>(`/api/records/${enc(agentId)}/memberships`),
  });
  const levels = useQuery({
    queryKey: ["membership-levels"],
    queryFn: () => readOrNull<{ levels: LevelView[] }>("/api/membership-levels"),
  });
  const gifts = useQuery({
    queryKey: [...key, "gifts"],
    queryFn: () => readOrNull<{ gifts: GiftView[] }>(`/api/records/${enc(agentId)}/gifts`),
  });
  const funds = useQuery({
    queryKey: ["gift-funds"],
    queryFn: () => readOrNull<{ funds: DesignationView[] }>("/api/gift-funds"),
  });
  const pledges = useQuery({
    queryKey: [...key, "pledges"],
    queryFn: () => readOrNull<{ pledges: PledgeView[] }>(`/api/records/${enc(agentId)}/pledges`),
  });
  const volunteer = useQuery({
    queryKey: [...key, "volunteer"],
    queryFn: () => readOrNull<VolunteerPage>(`/api/records/${enc(agentId)}/volunteer`),
  });
  const refresh = () => {
    void queries.invalidateQueries({ queryKey: key });
  };
  const levelLabel = (k: string) =>
    levels.data?.levels.find((l) => l.level.key === k)?.level.label ?? k;
  const fundLabel = (k: string | undefined) =>
    k === undefined
      ? ""
      : (funds.data?.funds.find((f) => f.designation.key === k)?.designation.label ?? k);

  return (
    <>
      <Section id="giving-memberships" title="Memberships">
        {memberships.data === undefined ? (
          <p role="status">
            {memberships.isError ? "This couldn't be loaded. Try again later." : "Loading…"}
          </p>
        ) : memberships.data === null ? (
          <p className={styles.meta}>Memberships aren&apos;t yours to see here.</p>
        ) : memberships.data.memberships.length === 0 ? (
          <p className={styles.meta}>No memberships yet.</p>
        ) : (
          <ul>
            {memberships.data.memberships.map(({ membership: m }) => (
              <li key={m.id}>
                {levelLabel(m.levelKey)} · joined {dayText(m.joinedOn)}
                {m.expiresOn === undefined
                  ? " · never expires"
                  : ` · expires ${dayText(m.expiresOn)}`}{" "}
                · {m.status}
              </li>
            ))}
          </ul>
        )}
        {memberships.data === null ? null : (
          <AddMembership
            agentId={agentId}
            levels={(levels.data?.levels ?? []).filter((l) => l.level.retired !== true)}
            onSaved={refresh}
          />
        )}
      </Section>

      <Section id="giving-gifts" title="Gifts">
        {gifts.data === undefined ? (
          <p role="status">
            {gifts.isError ? "This couldn't be loaded. Try again later." : "Loading…"}
          </p>
        ) : gifts.data === null ? (
          <p className={styles.meta}>Gifts aren&apos;t yours to see here.</p>
        ) : gifts.data.gifts.length === 0 ? (
          <p className={styles.meta}>No gifts recorded yet.</p>
        ) : (
          <ul>
            {gifts.data.gifts.map(({ gift: g }) => (
              <li key={g.id}>
                {dayText(g.receivedOn)} ·{" "}
                {g.amount === undefined ? "Amount hidden" : moneyText(g.amount)} ·{" "}
                {METHOD_WORDS[g.method] ?? g.method}
                {g.fundKey === undefined ? "" : ` · ${fundLabel(g.fundKey)}`}
                {g.acknowledgedOn === undefined
                  ? " · not yet thanked"
                  : ` · thanked ${dayText(g.acknowledgedOn)}`}
                {g.anonymous === true ? " · anonymous" : ""}
                {g.voided === true ? " · voided" : ""}
                {g.voided === true ? null : (
                  <>
                    {" · "}
                    <TextLink href={`/donors/${agentId}/gifts/${g.id}/letter`}>
                      {`Letter for the gift of ${dayText(g.receivedOn)}`}
                    </TextLink>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {gifts.data === null ? null : (
          <AddGift
            agentId={agentId}
            funds={(funds.data?.funds ?? []).filter((f) => f.designation.retired !== true)}
            onSaved={refresh}
          />
        )}
      </Section>

      <Section id="giving-pledges" title="Pledges">
        {pledges.data === undefined ? (
          <p role="status">
            {pledges.isError ? "This couldn't be loaded. Try again later." : "Loading…"}
          </p>
        ) : pledges.data === null ? (
          <p className={styles.meta}>Pledges aren&apos;t yours to see here.</p>
        ) : pledges.data.pledges.length === 0 ? (
          <p className={styles.meta}>No pledges.</p>
        ) : (
          <ul>
            {pledges.data.pledges.map(({ pledge: p, standing }) => (
              <li key={p.id}>
                {dayText(p.pledgedOn)} ·{" "}
                {p.total === undefined ? "Amount hidden" : moneyText(p.total)} ·{" "}
                {p.installments === 1
                  ? "at once"
                  : `${String(p.installments)} payments, ${p.schedule}`}{" "}
                · {p.status}
                {standing === undefined
                  ? ""
                  : ` · paid ${moneyText(standing.paid)}, ${moneyText(standing.remaining)} to go${
                      standing.overdue.amount === "0.00"
                        ? ""
                        : `, ${moneyText(standing.overdue)} overdue`
                    }${standing.nextDueOn === undefined ? "" : `, next ${dayText(standing.nextDueOn)}`}`}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="giving-volunteer" title="Volunteering">
        {volunteer.data === undefined ? (
          <p role="status">
            {volunteer.isError ? "This couldn't be loaded. Try again later." : "Loading…"}
          </p>
        ) : volunteer.data === null ? (
          <p className={styles.meta}>Volunteering isn&apos;t yours to see here.</p>
        ) : (
          <>
            <p>
              {volunteer.data.profile === undefined
                ? "Not recorded as a volunteer."
                : `${volunteer.data.profile.volunteer.status === "active" ? "Active" : "Inactive"} volunteer${
                    volunteer.data.profile.volunteer.skills.length === 0
                      ? ""
                      : `: ${volunteer.data.profile.volunteer.skills.join(", ")}`
                  }.`}{" "}
              {`${String(volunteer.data.totalHours)} hours in all.`}
            </p>
            {volunteer.data.hours.length === 0 ? null : (
              <ul>
                {volunteer.data.hours.slice(0, 20).map(({ entry: e }) => (
                  <li key={e.id}>
                    {dayText(e.workedOn)} · {String(e.hours)} h · {e.task}
                    {e.voided === true ? " · voided" : ""}
                  </li>
                ))}
              </ul>
            )}
            <AddHours agentId={agentId} onSaved={refresh} />
          </>
        )}
      </Section>
    </>
  );
}

function AddMembership(props: {
  readonly agentId: string;
  readonly levels: readonly LevelView[];
  readonly onSaved: () => void;
}) {
  const [levelKey, setLevelKey] = useState("");
  const [joinedOn, setJoinedOn] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string }>();
  if (props.levels.length === 0) {
    return <p className={styles.meta}>No membership levels are set up yet (System settings).</p>;
  }
  return (
    <form
      aria-label="Add a membership"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setOutcome(undefined);
        const membership = {
          agentId: props.agentId,
          levelKey,
          joinedOn: joinedOn.trim(),
          ...(expiresOn.trim() === "" ? {} : { expiresOn: expiresOn.trim() }),
          status: "active",
        };
        api("/api/memberships", { method: "POST", body: { membership } })
          .then(() => {
            setOutcome({ ok: true, text: "The membership is saved." });
            setJoinedOn("");
            setExpiresOn("");
            props.onSaved();
          })
          .catch((error: unknown) => {
            setOutcome({ ok: false, text: failure(error) });
          })
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      <div className={styles.grid}>
        <Choice
          label="Level"
          value={levelKey}
          onChange={setLevelKey}
          options={[
            { id: "", label: "Choose…" },
            ...props.levels.map((l) => ({ id: l.level.key, label: l.level.label })),
          ]}
        />
        <TextInput label="Joined (YYYY-MM-DD)" value={joinedOn} onChange={setJoinedOn} />
        <TextInput
          label="Expires (YYYY-MM-DD, optional)"
          value={expiresOn}
          onChange={setExpiresOn}
        />
      </div>
      <div className={styles.actions}>
        <Button type="submit" variant="secondary" isDisabled={busy || levelKey === ""}>
          Add membership
        </Button>
      </div>
      <Outcome outcome={outcome} />
    </form>
  );
}

function AddGift(props: {
  readonly agentId: string;
  readonly funds: readonly DesignationView[];
  readonly onSaved: () => void;
}) {
  const [receivedOn, setReceivedOn] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [method, setMethod] = useState("cheque");
  const [fundKey, setFundKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string }>();
  return (
    <form
      aria-label="Record a gift"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setOutcome(undefined);
        const gift = {
          agentId: props.agentId,
          receivedOn: receivedOn.trim(),
          amount: { amount: amount.trim(), currency: currency.trim().toUpperCase() },
          method,
          ...(fundKey === "" ? {} : { fundKey }),
        };
        api("/api/gifts", { method: "POST", body: { gift } })
          .then(() => {
            setOutcome({ ok: true, text: "The gift is recorded." });
            setAmount("");
            props.onSaved();
          })
          .catch((error: unknown) => {
            setOutcome({ ok: false, text: failure(error) });
          })
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      <p className={styles.meta}>
        Never type a card or account number: Oculus records payments, it takes none.
      </p>
      <div className={styles.grid}>
        <TextInput label="Received (YYYY-MM-DD)" value={receivedOn} onChange={setReceivedOn} />
        <TextInput label="Amount" value={amount} onChange={setAmount} />
        <TextInput label="Currency" value={currency} onChange={setCurrency} maxLength={3} />
        <Choice
          label="How it was paid"
          value={method}
          onChange={setMethod}
          options={Object.entries(METHOD_WORDS).map(([id, label]) => ({ id, label }))}
        />
        <Choice
          label="Fund"
          value={fundKey}
          onChange={setFundKey}
          options={[
            { id: "", label: "None" },
            ...props.funds.map((f) => ({ id: f.designation.key, label: f.designation.label })),
          ]}
        />
      </div>
      <div className={styles.actions}>
        <Button type="submit" variant="secondary" isDisabled={busy}>
          Record gift
        </Button>
      </div>
      <Outcome outcome={outcome} />
    </form>
  );
}

function AddHours(props: { readonly agentId: string; readonly onSaved: () => void }) {
  const [workedOn, setWorkedOn] = useState("");
  const [hours, setHours] = useState("");
  const [task, setTask] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string }>();
  return (
    <form
      aria-label="Log volunteer hours"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setOutcome(undefined);
        const entry = {
          agentId: props.agentId,
          workedOn: workedOn.trim(),
          hours: Number(hours),
          task: task.trim(),
        };
        api("/api/volunteer-hours", { method: "POST", body: { entry } })
          .then(() => {
            setOutcome({ ok: true, text: "The hours are logged." });
            setHours("");
            setTask("");
            props.onSaved();
          })
          .catch((error: unknown) => {
            setOutcome({ ok: false, text: failure(error) });
          })
          .finally(() => {
            setBusy(false);
          });
      }}
    >
      <div className={styles.grid}>
        <TextInput label="Day (YYYY-MM-DD)" value={workedOn} onChange={setWorkedOn} />
        <TextInput label="Hours" value={hours} onChange={setHours} />
        <TextInput label="Task" value={task} onChange={setTask} />
      </div>
      <div className={styles.actions}>
        <Button type="submit" variant="secondary" isDisabled={busy}>
          Log hours
        </Button>
      </div>
      <Outcome outcome={outcome} />
    </form>
  );
}
