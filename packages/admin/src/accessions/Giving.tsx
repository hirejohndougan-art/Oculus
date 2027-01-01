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
import { t } from "../i18n";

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
  get cash() {
    return t("admin.accessions.giving.cash");
  },
  get cheque() {
    return t("admin.accessions.giving.cheque");
  },
  get card() {
    return t("admin.accessions.giving.card");
  },
  get bank_transfer() {
    return t("admin.accessions.giving.bank_transfer");
  },
  get online() {
    return t("admin.accessions.giving.online");
  },
  get in_kind() {
    return t("admin.accessions.giving.in_kind");
  },
  get other() {
    return t("admin.accessions.giving.other");
  },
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
    return t("admin.accessions.giving.not_saved_your_role_doesn_t");
  }
  if (error instanceof ApiError) {
    const issues = (error.body as { issues?: { message?: unknown }[] }).issues;
    const messages = (issues ?? [])
      .map((i) => (typeof i.message === "string" ? i.message : ""))
      .filter((m) => m !== "");
    if (messages.length > 0)
      return t("admin.accessions.giving.not_saved_messages", { messages: messages.join(" ") });
  }
  return t("admin.accessions.giving.not_saved_problem", { problem: problemText(error) });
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
      <Section id="giving-memberships" title={t("admin.accessions.giving.memberships")}>
        {memberships.data === undefined ? (
          <p role="status">
            {memberships.isError
              ? t("admin.accessions.giving.this_couldn_t_be_loaded")
              : t("admin.accessions.giving.loading")}
          </p>
        ) : memberships.data === null ? (
          <p className={styles.meta}>{t("admin.accessions.giving.memberships_aren_t_yours_to")}</p>
        ) : memberships.data.memberships.length === 0 ? (
          <p className={styles.meta}>{t("admin.accessions.giving.no_memberships_yet")}</p>
        ) : (
          <ul>
            {memberships.data.memberships.map(({ membership: m }) => (
              <li key={m.id}>
                {t("admin.accessions.giving.level_key_joined_joined_on_what", {
                  levelKey: levelLabel(m.levelKey),
                  joinedOn: dayText(m.joinedOn),
                  what:
                    m.expiresOn === undefined
                      ? t("admin.accessions.giving.never_expires")
                      : ` · ${t("admin.accessions.giving.expires_expires_on", { expiresOn: dayText(m.expiresOn) })}`,
                  status: m.status,
                })}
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

      <Section id="giving-gifts" title={t("admin.accessions.giving.gifts")}>
        {gifts.data === undefined ? (
          <p role="status">
            {gifts.isError
              ? t("admin.accessions.giving.this_couldn_t_be_loaded")
              : t("admin.accessions.giving.loading")}
          </p>
        ) : gifts.data === null ? (
          <p className={styles.meta}>{t("admin.accessions.giving.gifts_aren_t_yours_to")}</p>
        ) : gifts.data.gifts.length === 0 ? (
          <p className={styles.meta}>{t("admin.accessions.giving.no_gifts_recorded_yet")}</p>
        ) : (
          <ul>
            {gifts.data.gifts.map(({ gift: g }) => (
              <li key={g.id}>
                {dayText(g.receivedOn)} ·{" "}
                {g.amount === undefined
                  ? t("admin.accessions.giving.amount_hidden")
                  : moneyText(g.amount)}{" "}
                · {METHOD_WORDS[g.method] ?? g.method}
                {g.fundKey === undefined ? "" : ` · ${fundLabel(g.fundKey)}`}
                {g.acknowledgedOn === undefined
                  ? t("admin.accessions.giving.not_yet_thanked")
                  : ` · ${t("admin.accessions.giving.thanked_acknowledged_on", { acknowledgedOn: dayText(g.acknowledgedOn) })}`}
                {g.anonymous === true ? t("admin.accessions.giving.anonymous") : ""}
                {g.voided === true ? t("admin.accessions.giving.voided") : ""}
                {g.voided === true ? null : (
                  <>
                    {" · "}
                    <TextLink href={`/donors/${agentId}/gifts/${g.id}/letter`}>
                      {t("admin.accessions.giving.letter_for_the_gift_of_received", {
                        receivedOn: dayText(g.receivedOn),
                      })}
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

      <Section id="giving-pledges" title={t("admin.accessions.giving.pledges")}>
        {pledges.data === undefined ? (
          <p role="status">
            {pledges.isError
              ? t("admin.accessions.giving.this_couldn_t_be_loaded")
              : t("admin.accessions.giving.loading")}
          </p>
        ) : pledges.data === null ? (
          <p className={styles.meta}>{t("admin.accessions.giving.pledges_aren_t_yours_to")}</p>
        ) : pledges.data.pledges.length === 0 ? (
          <p className={styles.meta}>{t("admin.accessions.giving.no_pledges")}</p>
        ) : (
          <ul>
            {pledges.data.pledges.map(({ pledge: p, standing }) => (
              <li key={p.id}>
                {dayText(p.pledgedOn)} ·{" "}
                {p.total === undefined
                  ? t("admin.accessions.giving.amount_hidden")
                  : moneyText(p.total)}{" "}
                ·{" "}
                {t("admin.accessions.giving.n_payments_schedule", {
                  installments: p.installments,
                  schedule: p.schedule,
                })}{" "}
                · {p.status}
                {standing === undefined
                  ? ""
                  : ` · ${t("admin.accessions.giving.paid_paid_remaining_to_go_what", {
                      paid: moneyText(standing.paid),
                      remaining: moneyText(standing.remaining),
                      what:
                        standing.overdue.amount === "0.00"
                          ? ""
                          : `, ${t("admin.accessions.giving.overdue_overdue", { overdue: moneyText(standing.overdue) })}`,
                      what2:
                        standing.nextDueOn === undefined
                          ? ""
                          : `, ${t("admin.accessions.giving.next_next_due_on", { nextDueOn: dayText(standing.nextDueOn) })}`,
                    })}`}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="giving-volunteer" title={t("admin.accessions.giving.volunteering")}>
        {volunteer.data === undefined ? (
          <p role="status">
            {volunteer.isError
              ? t("admin.accessions.giving.this_couldn_t_be_loaded")
              : t("admin.accessions.giving.loading")}
          </p>
        ) : volunteer.data === null ? (
          <p className={styles.meta}>{t("admin.accessions.giving.volunteering_isn_t_yours_to")}</p>
        ) : (
          <>
            <p>
              {volunteer.data.profile === undefined
                ? t("admin.accessions.giving.not_recorded_as_a_volunteer")
                : t("admin.accessions.giving.what_volunteer_what2", {
                    what:
                      volunteer.data.profile.volunteer.status === "active"
                        ? t("admin.accessions.giving.active")
                        : t("admin.accessions.giving.inactive"),
                    what2:
                      volunteer.data.profile.volunteer.skills.length === 0
                        ? ""
                        : `: ${volunteer.data.profile.volunteer.skills.join(", ")}`,
                  })}{" "}
              {t("admin.accessions.giving.total_hours_number_hours_in_all", {
                totalHours: volunteer.data.totalHours,
              })}
            </p>
            {volunteer.data.hours.length === 0 ? null : (
              <ul>
                {volunteer.data.hours.slice(0, 20).map(({ entry: e }) => (
                  <li key={e.id}>
                    {t("admin.accessions.giving.worked_on_hours_h_task_what", {
                      workedOn: dayText(e.workedOn),
                      hours: e.hours,
                      task: e.task,
                      what: e.voided === true ? t("admin.accessions.giving.voided") : "",
                    })}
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
    return (
      <p className={styles.meta}>{t("admin.accessions.giving.no_membership_levels_are_set")}</p>
    );
  }
  return (
    <form
      aria-label={t("admin.accessions.giving.add_a_membership")}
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
            setOutcome({ ok: true, text: t("admin.accessions.giving.the_membership_is_saved") });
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
          label={t("admin.accessions.giving.level")}
          value={levelKey}
          onChange={setLevelKey}
          options={[
            { id: "", label: t("admin.accessions.giving.choose") },
            ...props.levels.map((l) => ({ id: l.level.key, label: l.level.label })),
          ]}
        />
        <TextInput
          day
          label={t("admin.accessions.giving.joined_yyyy_mm_dd")}
          value={joinedOn}
          onChange={setJoinedOn}
        />
        <TextInput
          day
          label={t("admin.accessions.giving.expires_yyyy_mm_dd_optional")}
          value={expiresOn}
          onChange={setExpiresOn}
        />
      </div>
      <div className={styles.actions}>
        <Button type="submit" variant="secondary" isDisabled={busy || levelKey === ""}>
          {t("admin.accessions.giving.add_membership")}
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
      aria-label={t("admin.accessions.giving.record_a_gift")}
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
            setOutcome({ ok: true, text: t("admin.accessions.giving.the_gift_is_recorded") });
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
      <p className={styles.meta}>{t("admin.accessions.giving.never_type_a_card_or")}</p>
      <div className={styles.grid}>
        <TextInput
          day
          label={t("admin.accessions.giving.received_yyyy_mm_dd")}
          value={receivedOn}
          onChange={setReceivedOn}
        />
        <TextInput
          label={t("admin.accessions.giving.amount")}
          value={amount}
          onChange={setAmount}
        />
        <TextInput
          label={t("admin.accessions.giving.currency")}
          value={currency}
          onChange={setCurrency}
          maxLength={3}
        />
        <Choice
          label={t("admin.accessions.giving.how_it_was_paid")}
          value={method}
          onChange={setMethod}
          options={Object.entries(METHOD_WORDS).map(([id, label]) => ({ id, label }))}
        />
        <Choice
          label={t("admin.accessions.giving.fund")}
          value={fundKey}
          onChange={setFundKey}
          options={[
            { id: "", label: t("admin.accessions.giving.none") },
            ...props.funds.map((f) => ({ id: f.designation.key, label: f.designation.label })),
          ]}
        />
      </div>
      <div className={styles.actions}>
        <Button type="submit" variant="secondary" isDisabled={busy}>
          {t("admin.accessions.giving.record_gift")}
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
      aria-label={t("admin.accessions.giving.log_volunteer_hours")}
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
            setOutcome({ ok: true, text: t("admin.accessions.giving.the_hours_are_logged") });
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
        <TextInput
          day
          label={t("admin.accessions.giving.day_yyyy_mm_dd")}
          value={workedOn}
          onChange={setWorkedOn}
        />
        <TextInput label={t("admin.accessions.giving.hours")} value={hours} onChange={setHours} />
        <TextInput label={t("admin.accessions.giving.task")} value={task} onChange={setTask} />
      </div>
      <div className={styles.actions}>
        <Button type="submit" variant="secondary" isDisabled={busy}>
          {t("admin.accessions.giving.log_hours")}
        </Button>
      </div>
      <Outcome outcome={outcome} />
    </form>
  );
}
