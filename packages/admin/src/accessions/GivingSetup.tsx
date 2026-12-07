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
import { Button, Note, TextLink } from "../components/ui";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { moneyText } from "./Giving";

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

function failure(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) {
    return "Not saved: your role doesn't include this (levels are system managers'; funds and campaigns need Finances).";
  }
  if (error instanceof ApiError) {
    const issues = (error.body as { issues?: { message?: unknown }[] }).issues ?? [];
    const messages = issues
      .map((i) => (typeof i.message === "string" ? i.message : ""))
      .filter((m) => m !== "");
    if (messages.length > 0) return `Not saved: ${messages.join(" ")}`;
  }
  return `Not saved. ${problemText(error)}`;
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
        <p role="status">{list.isError ? "This couldn't be loaded." : "Loading…"}</p>
      ) : list.data === null ? (
        <p className={styles.meta}>These aren&apos;t yours to see.</p>
      ) : list.data.length === 0 ? (
        <p className={styles.meta}>None yet.</p>
      ) : (
        <ul>
          {list.data.map((row) => (
            <li key={row.definition.key}>
              {row.definition.label} ({row.definition.key})
              {row.definition.dues === undefined ? "" : ` · dues ${moneyText(row.definition.dues)}`}
              {row.definition.goal === undefined ? "" : ` · goal ${moneyText(row.definition.goal)}`}
              {row.totals === undefined
                ? ""
                : ` · given ${row.totals.length === 0 ? "nothing yet" : row.totals.map(moneyText).join(", ")}`}
              {row.definition.retired === true ? " · retired" : ""}{" "}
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
                        done(`${row.definition.label} is retired.`);
                      })
                      .catch((error: unknown) => {
                        setOutcome({ ok: false, text: failure(error) });
                      })
                      .finally(() => {
                        setBusy(false);
                      });
                  }}
                >
                  {`Retire ${row.definition.label}`}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        aria-label={`Add to ${props.title.toLowerCase()}`}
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
              done("Added.");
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
            label="Key"
            help="Lower case letters, digits and underscores; it never changes."
            value={key}
            onChange={setKey}
            maxLength={40}
          />
          <TextInput label="Name" value={label} onChange={setLabel} maxLength={200} />
        </div>
        <div className={styles.actions}>
          <Button type="submit" variant="secondary" isDisabled={busy}>
            Add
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
        Volunteer hours by year
      </h2>
      {years.data === undefined ? (
        <p role="status">{years.isError ? "This couldn't be loaded." : "Loading…"}</p>
      ) : years.data === null ? (
        <p className={styles.meta}>
          Only people who see donors on every site see the whole organization&apos;s hours.
        </p>
      ) : years.data.length === 0 ? (
        <p className={styles.meta}>No hours logged yet.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Year</th>
              <th scope="col">Hours</th>
              <th scope="col">Volunteers</th>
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

/** `/donors/giving`. */
export function GivingSetup() {
  return (
    <>
      <div className={styles.header}>
        <div>
          <TextLink href="/donors">← Donors</TextLink>
          <h1 className={styles.pageTitle}>Giving setup and totals</h1>
          <p className={styles.lead}>
            Membership levels, funds and campaigns, and the hours volunteers gave. Amounts show only
            to people with the Finances permission; totals only to those who see every gift.
          </p>
        </div>
      </div>
      <DefinitionList kind="level" title="Membership levels" />
      <DefinitionList kind="fund" title="Funds" />
      <DefinitionList kind="campaign" title="Campaigns" />
      <HoursByYear />
    </>
  );
}
