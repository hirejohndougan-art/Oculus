/**
 * `/tickets/new` (S-3310, John's mockup): what it is about, in a few words,
 * the ones like it that others sent, and the rest. It opens with where the
 * person was, or a message they were sent, for them to keep or change.
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate, useOutletContext } from "react-router";
import {
  MAX_TICKET_TITLE,
  MAX_TICKET_WHERE,
  SHARED_TICKET_KINDS,
  TICKET_KINDS,
  TICKET_WEIGHTS,
  type TicketKind,
} from "@oculus/core/staff-tickets";
import { api, lastError } from "../api";
import { Problem, problemOf } from "../care/parts";
import people from "../colleagues/colleagues.module.css";
import { Button, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { useUnsavedChanges } from "../idle/unsaved";
import { t } from "../i18n";
import { Compose, NOTHING, isNothing, sent, type Words } from "../messages/Compose";
import mail from "../messages/messages.module.css";
import records from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { TICKETS, TICKETS_KEY } from "./model";
import styles from "./tickets.module.css";

const text = (state: unknown, key: string): string => {
  const value: unknown =
    typeof state === "object" && state !== null ? (state as Record<string, unknown>)[key] : "";
  return typeof value === "string" ? value : "";
};

/** The browser and the last refusal's code: nothing of a record or a person. */
function technicalDetails(): string {
  const error = lastError();
  return [
    navigator.userAgent,
    `${String(window.innerWidth)} x ${String(window.innerHeight)}`,
    ...(error === "" ? [] : [`last error ${error}`]),
  ]
    .join("; ")
    .slice(0, 400);
}

export default function NewTicket() {
  const { me, lastSite } = useOutletContext<FrameContext>();
  const { state } = useLocation() as { state: unknown };
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [kind, setKind] = useState<TicketKind>("broken");
  const [title, setTitle] = useState("");
  const [weight, setWeight] = useState("slows");
  const [place, setPlace] = useState(() => text(state, "place"));
  const [technical, setTechnical] = useState(true);
  const [words, setWords] = useState<Words>(() => ({ ...NOTHING, body: text(state, "body") }));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [asked, setAsked] = useState("");
  useUnsavedChanges(title.trim() !== "" || !isNothing(words));
  useEffect(() => {
    const wait = setTimeout(() => {
      setAsked(title.trim());
    }, 400);
    return () => {
      clearTimeout(wait);
    };
  }, [title]);
  const shared = SHARED_TICKET_KINDS.includes(kind);
  const like = useQuery({
    queryKey: [...TICKETS_KEY, "similar", asked],
    enabled: shared && asked.length > 3,
    queryFn: () =>
      api<{ tickets: readonly { number: number; title: string }[] }>(
        `/api/similar-tickets?words=${encodeURIComponent(asked)}`,
      ),
  });
  const alike = shared && asked.length > 3 ? (like.data?.tickets ?? []) : [];

  async function send() {
    setBusy(true);
    setProblem(undefined);
    try {
      const { number } = await api<{ number: number }>(TICKETS, {
        body: {
          kind,
          title,
          place,
          ...(kind === "broken" ? { weight } : {}),
          ...(kind === "broken" && technical ? { technical: technicalDetails() } : {}),
          ...sent(words),
        },
      });
      setTitle("");
      setWords(NOTHING);
      await queries.invalidateQueries({ queryKey: TICKETS_KEY });
      void navigate(`/tickets/${String(number)}`);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  }
  async function meToo(number: number) {
    setProblem(undefined);
    try {
      await api(`${TICKETS}/${String(number)}/joined`, { method: "PUT", body: { joined: true } });
      setTitle("");
      setWords(NOTHING);
      await queries.invalidateQueries({ queryKey: TICKETS_KEY });
      void navigate(`/tickets/${String(number)}`);
    } catch (error) {
      setProblem(problemOf(error));
    }
  }

  return (
    <>
      <TextLink href="/tickets">{t("tickets.back")}</TextLink>
      <h1 className={records.pageTitle}>{t("tickets.new")}</h1>
      <section className={records.panel} aria-label={t("tickets.new")}>
        <div className={styles.form}>
          <div className={people.stack}>
            <Choice
              label={t("tickets.about")}
              value={kind}
              options={TICKET_KINDS.map((k) => ({ id: k, label: t(`tickets.tell.${k}`) }))}
              onChange={(k) => {
                setKind(TICKET_KINDS.find((x) => x === k) ?? "broken");
              }}
              help={t(shared ? "tickets.shared" : "tickets.private")}
            />
            <TextInput
              label={t("tickets.few_words")}
              value={title}
              maxLength={MAX_TICKET_TITLE}
              isRequired
              onChange={setTitle}
            />
            <div aria-live="polite">
              {alike.length === 0 ? null : (
                <div className={styles.alike}>
                  <p>
                    <strong>{t("tickets.one_of_these")}</strong>
                  </p>
                  <ul>
                    {alike.map((x) => (
                      <li key={x.number}>
                        <Link to={`/tickets/${String(x.number)}`}>{x.title}</Link>
                        <Button
                          variant="secondary"
                          aria-label={t("tickets.me_too_one", { title: x.title })}
                          onPress={() => void meToo(x.number)}
                        >
                          {t("tickets.me_too")}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <Problem>{problem}</Problem>
            <Compose
              label={t(`tickets.ask.${kind}`)}
              words={words}
              onChange={setWords}
              siteId={lastSite?.siteId ?? me.sites[0]?.siteId}
              send={t("messages.send")}
              busy={busy || title.trim() === ""}
              onSend={() => void send()}
              onCancel={() => {
                void navigate("/tickets");
              }}
            />
          </div>
          <div className={people.stack}>
            {kind === "broken" ? (
              <Choice
                label={t("tickets.in_your_way")}
                value={weight}
                options={TICKET_WEIGHTS.map((w) => ({ id: w, label: t(`tickets.weight.${w}`) }))}
                onChange={setWeight}
              />
            ) : null}
            <TextInput
              label={t("tickets.where")}
              value={place}
              maxLength={MAX_TICKET_WHERE}
              help={t("tickets.where_help")}
              onChange={setPlace}
            />
            <p className={people.quiet}>{t("tickets.picture_help")}</p>
            {kind === "broken" ? (
              <div>
                <label className={mail.mail}>
                  <input
                    type="checkbox"
                    checked={technical}
                    onChange={(event) => {
                      setTechnical(event.target.checked);
                    }}
                  />
                  {t("tickets.technical")}
                </label>
                <p className={people.quiet}>{t("tickets.technical_help")}</p>
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}
