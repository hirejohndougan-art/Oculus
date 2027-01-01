/**
 * Giving setup and totals (`/donors/giving`, T-142f2, D-338): the
 * organization's membership levels, funds and campaigns, each listed with a
 * short form to add one and a button to retire one; campaign and fund totals
 * where the server gives them (only to people who see every amount); and the
 * volunteer hours by year, for grant reports. The server decides who may do
 * what: levels are system managers', funds and campaigns need Finances; a
 * refusal is shown as such, never hidden.
 *
 * STAFF ONLY.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { BackLink, Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { moneyText } from "./Giving";
import { dayText } from "./model";
import { csvCell } from "./printoutData";
import { t } from "../i18n";

interface Money {
  readonly amount: string;
  readonly currency: string;
}

interface Definition {
  readonly key: string;
  readonly label: string;
  readonly retired?: true;
  readonly dues?: Money;
  readonly months?: number;
  readonly goal?: Money;
}

interface Listed {
  readonly definition: Definition;
  readonly version: number;
  readonly totals?: readonly Money[];
  readonly gifts?: number;
}

type Kind = "level" | "fund" | "campaign";

const PATHS: Readonly<Record<Kind, { list: string; plural: string; body: string }>> = {
  level: { list: "/api/membership-levels", plural: "levels", body: "level" },
  fund: { list: "/api/gift-funds", plural: "funds", body: "fund" },
  campaign: { list: "/api/gift-campaigns", plural: "campaigns", body: "campaign" },
};

async function readList(kind: Kind): Promise<readonly Listed[] | null> {
  const { list, plural } = PATHS[kind];
  try {
    const reply = await api<Record<string, unknown[]>>(list);
    return (reply[plural] ?? []).map((item) => {
      const row = item as {
        level?: Definition;
        designation?: Definition;
        version: number;
        totals?: Money[];
        gifts?: number;
      };
      return {
        definition: row.level ?? row.designation ?? { key: "", label: "" },
        version: row.version,
        ...(row.totals === undefined ? {} : { totals: row.totals }),
        ...(row.gifts === undefined ? {} : { gifts: row.gifts }),
      };
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return null;
    throw error;
  }
}

function failure(error: unknown, download = false): string {
  if (error instanceof ApiError && error.status === 403) {
    return download
      ? t("admin.accessions.giving_setup.not_downloaded_role")
      : t("admin.accessions.giving_setup.not_saved_your_role_doesn_t");
  }
  if (error instanceof ApiError) {
    const issues = (error.body as { issues?: { message?: unknown }[] }).issues ?? [];
    const messages = issues
      .map((i) => (typeof i.message === "string" ? i.message : ""))
      .filter((m) => m !== "");
    if (messages.length > 0)
      return t(
        download
          ? "admin.accessions.giving_setup.not_downloaded"
          : "admin.accessions.giving_setup.not_saved_messages",
        {
          messages: messages.join(" "),
        },
      );
  }
  if (download)
    return t("admin.accessions.giving_setup.not_downloaded", { messages: problemText(error) });
  return t("admin.accessions.giving_setup.not_saved_problem", { problem: problemText(error) });
}

/** The definition as it is sent back: everything but its key and organization. */
function bodyOf(definition: Definition, change: Partial<Definition>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...definition, ...change };
  delete copy.key;
  delete copy.organizationId;
  if (change.retired === undefined && definition.retired === undefined) delete copy.retired;
  return copy;
}

function DefinitionList(props: { readonly kind: Kind; readonly title: string }) {
  const { kind } = props;
  const queries = useQueryClient();
  const list = useQuery({ queryKey: ["giving-setup", kind], queryFn: () => readList(kind) });
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string }>();
  const done = (text: string) => {
    setOutcome({ ok: true, text });
    void queries.invalidateQueries({ queryKey: ["giving-setup", kind] });
  };
  const id = `giving-setup-${kind}`;
  return (
    <section className={styles.panel} aria-labelledby={id}>
      <h2 id={id} className={styles.sectionTitle}>
        {props.title}
      </h2>
      {list.data === undefined ? (
        <p role="status">
          {list.isError
            ? t("admin.accessions.giving_setup.this_couldn_t_be_loaded")
            : t("admin.accessions.giving_setup.loading")}
        </p>
      ) : list.data === null ? (
        <p className={styles.meta}>{t("admin.accessions.giving_setup.these_aren_t_yours_to")}</p>
      ) : list.data.length === 0 ? (
        <p className={styles.meta}>{t("admin.accessions.giving_setup.none_yet")}</p>
      ) : (
        <ul>
          {list.data.map((row) => (
            <li key={row.definition.key}>
              {row.definition.label} ({row.definition.key})
              {row.definition.dues === undefined
                ? ""
                : ` · ${t("admin.accessions.giving_setup.dues_dues", { dues: moneyText(row.definition.dues) })}`}
              {row.definition.goal === undefined
                ? ""
                : ` · ${t("admin.accessions.giving_setup.goal_goal", { goal: moneyText(row.definition.goal) })}`}
              {row.totals === undefined
                ? ""
                : ` · ${t("admin.accessions.giving_setup.given_what", { what: row.totals.length === 0 ? t("admin.accessions.giving_setup.nothing_yet") : row.totals.map(moneyText).join(", ") })}`}
              {row.definition.retired === true ? t("admin.accessions.giving_setup.retired") : ""}{" "}
              {row.definition.retired === true ? null : (
                <Button
                  variant="secondary"
                  isDisabled={busy}
                  onPress={() => {
                    setBusy(true);
                    setOutcome(undefined);
                    api(`${PATHS[kind].list}/${encodeURIComponent(row.definition.key)}`, {
                      method: "PUT",
                      body: { [PATHS[kind].body]: bodyOf(row.definition, { retired: true }) },
                      ifMatch: row.version,
                    })
                      .then(() => {
                        done(
                          t("admin.accessions.giving_setup.definition_is_retired", {
                            definition: row.definition.label,
                          }),
                        );
                      })
                      .catch((error: unknown) => {
                        setOutcome({ ok: false, text: failure(error) });
                      })
                      .finally(() => {
                        setBusy(false);
                      });
                  }}
                >
                  {t("admin.accessions.giving_setup.retire_definition", {
                    definition: row.definition.label,
                  })}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        aria-label={t("admin.accessions.giving_setup.add_to_title", {
          title: props.title.toLowerCase(),
        })}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          setBusy(true);
          setOutcome(undefined);
          api(PATHS[kind].list, {
            method: "POST",
            body: { key: key.trim(), [PATHS[kind].body]: { label: label.trim() } },
          })
            .then(() => {
              setKey("");
              setLabel("");
              done(t("admin.accessions.giving_setup.added"));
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
            label={t("admin.accessions.giving_setup.key")}
            help={t("admin.accessions.giving_setup.lower_case_letters_digits_and")}
            value={key}
            onChange={setKey}
            maxLength={40}
          />
          <TextInput
            label={t("admin.accessions.giving_setup.name")}
            value={label}
            onChange={setLabel}
            maxLength={200}
          />
        </div>
        <div className={styles.actions}>
          <Button type="submit" variant="secondary" isDisabled={busy}>
            {t("admin.accessions.giving_setup.add")}
          </Button>
        </div>
      </form>
      {outcome === undefined ? null : (
        <div role="status">
          <Note tone={outcome.ok ? "green" : "amber"}>{outcome.text}</Note>
        </div>
      )}
    </section>
  );
}

function HoursByYear() {
  const years = useQuery({
    queryKey: ["giving-setup", "hours"],
    queryFn: async () => {
      try {
        return (
          await api<{ years: { year: string; hours: number; volunteers: number }[] }>(
            "/api/volunteer-hours/by-year",
          )
        ).years;
      } catch (error) {
        if (error instanceof ApiError && error.status === 403) return null;
        throw error;
      }
    },
  });
  return (
    <section className={styles.panel} aria-labelledby="giving-setup-hours">
      <h2 id="giving-setup-hours" className={styles.sectionTitle}>
        {t("admin.accessions.giving_setup.volunteer_hours_by_year")}
      </h2>
      {years.data === undefined ? (
        <p role="status">
          {years.isError
            ? t("admin.accessions.giving_setup.this_couldn_t_be_loaded")
            : t("admin.accessions.giving_setup.loading")}
        </p>
      ) : years.data === null ? (
        <p className={styles.meta}>
          {t("admin.accessions.giving_setup.only_people_who_see_donors")}
        </p>
      ) : years.data.length === 0 ? (
        <p className={styles.meta}>{t("admin.accessions.giving_setup.no_hours_logged_yet")}</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t("admin.accessions.giving_setup.year")}</th>
              <th scope="col">{t("admin.accessions.giving_setup.hours")}</th>
              <th scope="col">{t("admin.accessions.giving_setup.volunteers")}</th>
            </tr>
          </thead>
          <tbody>
            {years.data.map((y) => (
              <tr key={y.year}>
                <td>{y.year}</td>
                <td>{String(y.hours)}</td>
                <td>{String(y.volunteers)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

interface DueRow {
  readonly membership: { readonly id: string; readonly expiresOn?: string };
  readonly agentTitle: string;
  readonly levelName: string;
  readonly hasEmail: boolean;
  readonly lastRemindedAt?: string;
}

/** Members whose membership ends within 30 days, and reminders to them (T-142g2, T-142h). */
function DueToRenew() {
  const queries = useQueryClient();
  const due = useQuery({
    queryKey: ["giving-setup", "due"],
    queryFn: async () => {
      try {
        return await api<{ due: DueRow[]; more?: boolean }>("/api/memberships/due?days=30");
      } catch (error) {
        if (error instanceof ApiError && error.status === 403) return null;
        throw error;
      }
    },
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string }>();
  const withEmail = (due.data?.due ?? []).filter((d) => d.hasEmail);
  return (
    <section className={styles.panel} aria-labelledby="giving-setup-due">
      <h2 id="giving-setup-due" className={styles.sectionTitle}>
        {t("admin.accessions.giving_setup.members_due_to_renew_next")}
      </h2>
      {due.data === undefined ? (
        <p role="status">
          {due.isError
            ? t("admin.accessions.giving_setup.this_couldn_t_be_loaded")
            : t("admin.accessions.giving_setup.loading")}
        </p>
      ) : due.data === null ? (
        <p className={styles.meta}>
          {t("admin.accessions.giving_setup.memberships_aren_t_yours_to")}
        </p>
      ) : due.data.due.length === 0 ? (
        <p className={styles.meta}>{t("admin.accessions.giving_setup.nobody_is_due_to_renew")}</p>
      ) : (
        <>
          <ul>
            {due.data.due.map((d) => (
              <li key={d.membership.id}>
                {d.agentTitle} · {d.levelName}
                {d.membership.expiresOn === undefined
                  ? ""
                  : ` · ${t("admin.accessions.giving_setup.ends_expires_on", { expiresOn: dayText(d.membership.expiresOn) })}`}
                {d.hasEmail ? "" : t("admin.accessions.giving_setup.no_email_saved")}
                {d.lastRemindedAt === undefined
                  ? ""
                  : ` · ${t("admin.accessions.giving_setup.reminded_last_reminded_at", { lastRemindedAt: dayText(d.lastRemindedAt.slice(0, 10)) })}`}
              </li>
            ))}
          </ul>
          {due.data.more === true ? (
            <Note tone="amber">
              {t("admin.accessions.giving_setup.more_are_due_than_these", {
                shown: due.data.due.length,
              })}
            </Note>
          ) : null}
          <TextInput
            label={t("admin.accessions.giving_setup.a_note_for_the_reminder")}
            multiline
            value={note}
            onChange={setNote}
            maxLength={2000}
            help={t("admin.accessions.giving_setup.plain_text_how_to_renew")}
          />
          <div className={styles.actions}>
            <Button
              variant="secondary"
              isDisabled={busy || withEmail.length === 0}
              onPress={() => {
                setBusy(true);
                setOutcome(undefined);
                api<{ sent: number; skipped: unknown[] }>("/api/membership-reminders", {
                  method: "POST",
                  body: {
                    membershipIds: withEmail.map((d) => d.membership.id),
                    ...(note.trim() === "" ? {} : { note }),
                  },
                })
                  .then((r) => {
                    setOutcome({
                      ok: true,
                      text: t("admin.accessions.giving_setup.sent_sent_what", {
                        sent: r.sent,
                        what:
                          r.skipped.length === 0
                            ? ""
                            : `, ${t("admin.accessions.giving_setup.skipped_number_not_sent", { skipped: r.skipped.length })}`,
                      }),
                    });
                    // Each one's "reminded" date, or people are asked to send again (S-1535).
                    void queries.invalidateQueries({ queryKey: ["giving-setup", "due"] });
                  })
                  .catch((error: unknown) => {
                    setOutcome({
                      ok: false,
                      text:
                        error instanceof ApiError && error.status === 409
                          ? t("admin.accessions.giving_setup.not_sent_oculus_has_no_email")
                          : failure(error),
                    });
                  })
                  .finally(() => {
                    setBusy(false);
                  });
              }}
            >
              {t("admin.accessions.giving_setup.send_reminders_to_with_email_number", {
                withEmail: withEmail.length,
              })}
            </Button>
          </div>
        </>
      )}
      {outcome === undefined ? null : (
        <div role="status">
          <Note tone={outcome.ok ? "green" : "amber"}>{outcome.text}</Note>
        </div>
      )}
    </section>
  );
}

const LIST_COLUMNS = () =>
  [
    t("admin.accessions.giving_setup.name"),
    t("admin.accessions.giving_setup.level"),
    t("admin.accessions.giving_setup.email"),
    t("admin.accessions.giving_setup.phone"),
    t("admin.accessions.giving_setup.address"),
  ] as const;

/** A mailing list as CSV: a header row, CRLF line ends, formula-like cells made text. */
export function mailingListCsv(
  people: readonly { name: string; level: string; email: string; phone: string; address: string }[],
): string {
  const lines = [
    [...LIST_COLUMNS()],
    ...people.map((p) => [p.name, p.level, p.email, p.phone, p.address.replace(/\r?\n/g, ", ")]),
  ];
  return lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Mailing lists to download (T-142h): Oculus sends nothing to an outside service. */
function MailingLists() {
  const [outcome, setOutcome] = useState<string>();
  const download = (who: "members" | "contacts") => {
    setOutcome(undefined);
    api<{
      people: { name: string; level: string; email: string; phone: string; address: string }[];
      more?: boolean;
    }>(`/api/mailing-list?who=${who}`)
      .then((r) => {
        const blob = new Blob([mailingListCsv(r.people)], { type: "text/csv;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${who === "members" ? "members" : "contacts"}-mailing-list.csv`;
        a.click();
        URL.revokeObjectURL(url);
        setOutcome(
          t(
            r.more === true
              ? "admin.accessions.giving_setup.list_cut_short"
              : "admin.accessions.giving_setup.people_number_people_in_the_list",
            { people: r.people.length },
          ),
        );
      })
      .catch((error: unknown) => {
        setOutcome(failure(error, true));
      });
  };
  return (
    <section className={styles.panel} aria-labelledby="giving-setup-lists">
      <h2 id="giving-setup-lists" className={styles.sectionTitle}>
        {t("admin.accessions.giving_setup.mailing_lists")}
      </h2>
      <p className={styles.meta}>
        {t("admin.accessions.giving_setup.a_spreadsheet_csv_for_printing")}
      </p>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          onPress={() => {
            download("members");
          }}
        >
          {t("admin.accessions.giving_setup.download_members")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            download("contacts");
          }}
        >
          {t("admin.accessions.giving_setup.download_every_saved_contact")}
        </Button>
      </div>
      {outcome === undefined ? null : <p role="status">{outcome}</p>}
    </section>
  );
}

/** Gifts by year (T-142h): only for people who see every amount. */
function GiftsByYear() {
  const years = useQuery({
    queryKey: ["giving-setup", "gifts-by-year"],
    queryFn: async () => {
      try {
        return (
          await api<{ years: { year: string; total: Money; gifts: number }[] }>(
            "/api/gifts/by-year",
          )
        ).years;
      } catch (error) {
        if (error instanceof ApiError && error.status === 403) return null;
        throw error;
      }
    },
  });
  return (
    <section className={styles.panel} aria-labelledby="giving-setup-gifts-by-year">
      <h2 id="giving-setup-gifts-by-year" className={styles.sectionTitle}>
        {t("admin.accessions.giving_setup.gifts_by_year")}
      </h2>
      {years.data === undefined ? (
        <p role="status">
          {years.isError
            ? t("admin.accessions.giving_setup.this_couldn_t_be_loaded")
            : t("admin.accessions.giving_setup.loading")}
        </p>
      ) : years.data === null ? (
        <p className={styles.meta}>
          {t("admin.accessions.giving_setup.only_people_with_finances_on")}
        </p>
      ) : years.data.length === 0 ? (
        <p className={styles.meta}>{t("admin.accessions.giving_setup.no_gifts_recorded_yet")}</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t("admin.accessions.giving_setup.year")}</th>
              <th scope="col">{t("admin.accessions.giving_setup.given")}</th>
              <th scope="col">{t("admin.accessions.giving_setup.gifts")}</th>
            </tr>
          </thead>
          <tbody>
            {years.data.map((y) => (
              <tr key={`${y.year} ${y.total.currency}`}>
                <td>{y.year}</td>
                <td>{moneyText(y.total)}</td>
                <td>{String(y.gifts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/** `/donors/giving`. */
export function GivingSetup() {
  return (
    <>
      <BackLink href="/donors">
        {t("common.back_to", { place: t("admin.accessions.giving_setup.donors") })}
      </BackLink>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>
            {t("admin.accessions.giving_setup.giving_setup_and_totals")}
          </h1>
          <p className={styles.lead}>
            {t("admin.accessions.giving_setup.membership_levels_funds_and_campaigns")}
          </p>
        </div>
      </div>
      <DefinitionList kind="level" title={t("admin.accessions.giving_setup.membership_levels")} />
      <DefinitionList kind="fund" title={t("admin.accessions.giving_setup.funds")} />
      <DefinitionList kind="campaign" title={t("admin.accessions.giving_setup.campaigns")} />
      <DueToRenew />
      <GiftsByYear />
      <MailingLists />
      <HoursByYear />
    </>
  );
}
