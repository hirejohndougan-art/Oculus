/**
 * `/tickets` (S-3310, John's mockup): the person's own tickets and
 * everybody's ideas; for a system manager everyone's, by where they stand
 * and what they are about.
 */
import { CardTable } from "../components/CardTable";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router";
import { FINISHED_TICKET_STATES, TICKET_KINDS } from "@oculus/core/staff-tickets";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import people from "../colleagues/colleagues.module.css";
import { Button } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import frame from "../frame/Frame.module.css";
import { t } from "../i18n";
import { MailChoice } from "../messages/MailChoice";
import records from "../records/Records.module.css";
import { Choice } from "../records/controls";
import { shortWhenText } from "../records/model";
import { StatePill, TICKETS, TICKETS_KEY, type Ticket } from "./model";
import styles from "./tickets.module.css";

const SHOWN = ["open", "new", "finished"] as const;

function Ideas(props: { readonly tickets: readonly Ticket[] }) {
  const queries = useQueryClient();
  const [problem, setProblem] = useState<string>();
  return (
    <>
      <p>{t("tickets.ideas_help")}</p>
      <Problem>{problem}</Problem>
      <ul className={styles.ideas}>
        {props.tickets.map((idea) => (
          <li key={idea.number} className={styles.idea}>
            <div>
              <h2 className={people.name}>
                <Link to={`/tickets/${String(idea.number)}`}>{idea.title}</Link>
              </h2>
              <p className={people.quiet}>
                {t("tickets.idea_from", {
                  name: idea.reporter.displayName,
                  count: idea.joined.length,
                })}
              </p>
            </div>
            <StatePill state={idea.state} />
            {idea.mine ? null : (
              <Button
                variant="secondary"
                aria-label={t(idea.wanted ? "tickets.unwant_one" : "tickets.want_one", {
                  title: idea.title,
                })}
                onPress={() => {
                  setProblem(undefined);
                  api(`${TICKETS}/${String(idea.number)}/joined`, {
                    method: "PUT",
                    body: { joined: !idea.wanted },
                  }).then(
                    () => queries.invalidateQueries({ queryKey: TICKETS_KEY }),
                    (error: unknown) => {
                      setProblem(problemOf(error));
                    },
                  );
                }}
              >
                {t(idea.wanted ? "tickets.unwant" : "tickets.want")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function Table(props: { readonly tickets: readonly Ticket[] }) {
  return (
    <div className={records.tableWrap}>
      <CardTable className={records.table}>
        <thead>
          <tr>
            <th scope="col">{t("tickets.ticket")}</th>
            <th scope="col">{t("tickets.from")}</th>
            <th scope="col">{t("tickets.stands")}</th>
            <th scope="col">{t("tickets.handled_by")}</th>
            <th scope="col">{t("tickets.changed")}</th>
          </tr>
        </thead>
        <tbody>
          {props.tickets.map((x) => (
            <tr key={x.number}>
              <td>
                <Link to={`/tickets/${String(x.number)}`}>{x.title}</Link>
                <p className={people.quiet}>
                  {t("tickets.number_kind", {
                    number: String(x.number),
                    kind: t(`tickets.kind.${x.kind}`),
                  })}
                  {x.weight === "stops" ? (
                    <strong className={styles.stops}> {t("tickets.stops_work")}</strong>
                  ) : null}
                </p>
              </td>
              <td>{x.reporter.displayName}</td>
              <td>
                <StatePill state={x.state} />
              </td>
              <td>{x.handler?.displayName ?? t("tickets.nobody_yet")}</td>
              <td>{shortWhenText(x.changedAt)}</td>
            </tr>
          ))}
        </tbody>
      </CardTable>
    </div>
  );
}

export default function Tickets() {
  const { me } = useOutletContext<FrameContext>();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [show, setShow] = useState<(typeof SHOWN)[number]>("open");
  const [kind, setKind] = useState("");
  const views = me.systemAdmin
    ? (["everyone", "mine", "ideas"] as const)
    : (["mine", "ideas"] as const);
  const view = views.find((v) => v === params.get("view")) ?? views[0];
  const found = useQuery({
    queryKey: [...TICKETS_KEY, view],
    queryFn: () => api<{ tickets: readonly Ticket[] }>(`${TICKETS}?view=${view}`),
  });
  const all = found.data?.tickets ?? [];
  const tickets =
    view === "ideas"
      ? all.filter((x) => !FINISHED_TICKET_STATES.includes(x.state))
      : all.filter(
          (x) =>
            (show === "new"
              ? x.state === "new"
              : FINISHED_TICKET_STATES.includes(x.state) === (show === "finished")) &&
            (kind === "" || x.kind === kind),
        );
  return (
    <>
      <div className={people.head}>
        <h1 className={records.pageTitle}>{t("tickets.title")}</h1>
        <Button
          variant="primary"
          onPress={() => {
            void navigate("/tickets/new");
          }}
        >
          {t("tickets.report")}
        </Button>
      </div>
      <nav className={frame.areaTabs} aria-label={t("tickets.which")}>
        <ul className={frame.areaTabList}>
          {views.map((v) => (
            <li key={v}>
              <Link
                className={frame.areaTab}
                to={`/tickets?view=${v}`}
                {...(v === view ? { "aria-current": "page" as const } : {})}
              >
                {t(`tickets.view.${v}`)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {view === "ideas" ? null : (
        <div className={styles.filters}>
          <fieldset className={people.picks}>
            <legend>{t("tickets.show")}</legend>
            {SHOWN.map((s) => (
              <label key={s} className={people.pick}>
                <input
                  type="radio"
                  name="show"
                  checked={show === s}
                  onChange={() => {
                    setShow(s);
                  }}
                />
                {t(`tickets.show.${s}`)}
              </label>
            ))}
          </fieldset>
          <Choice
            label={t("tickets.about")}
            value={kind}
            options={[
              { id: "", label: t("tickets.every_kind") },
              ...TICKET_KINDS.map((k) => ({ id: k, label: t(`tickets.kind.${k}`) })),
            ]}
            onChange={setKind}
          />
        </div>
      )}
      {found.error === null ? null : <Problem>{problemOf(found.error)}</Problem>}
      {found.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : tickets.length === 0 ? (
        <p>{t(view === "ideas" ? "tickets.no_ideas" : "tickets.none")}</p>
      ) : view === "ideas" ? (
        <Ideas tickets={tickets} />
      ) : (
        <Table tickets={tickets} />
      )}
      <MailChoice what="tickets" />
    </>
  );
}
