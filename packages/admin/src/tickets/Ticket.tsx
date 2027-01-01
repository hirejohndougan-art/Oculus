/**
 * `/tickets/:number` (S-3310, John's mockup): what was said and done, an
 * answer, and beside it where it stands. A system manager changes that,
 * writes notes only system managers read, and passes it to Oculus's makers.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import { TICKET_STATES, type TicketState } from "@oculus/core/staff-tickets";
import { ApiError, api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Avatar } from "../colleagues/Avatar";
import people from "../colleagues/colleagues.module.css";
import { BackLink, Button, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { useUnsavedChanges } from "../idle/unsaved";
import { t } from "../i18n";
import { Attached } from "../messages/Attached";
import { Compose, NOTHING, isNothing, sent, type Words } from "../messages/Compose";
import mail from "../messages/messages.module.css";
import { COUNT_KEY } from "../notifications/data";
import records from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { shortWhenText } from "../records/model";
import {
  StatePill,
  TICKETS,
  TICKETS_KEY,
  issueLink,
  ticketKey,
  type Opened,
  type Post,
} from "./model";
import styles from "./tickets.module.css";

/** Something done rather than said. */
function doneText(post: Post): string {
  const name = post.author.displayName;
  if (post.kind === "state") {
    return t("tickets.did.state", {
      name,
      state: t(`tickets.state.${post.value as TicketState}`),
    });
  }
  if (post.kind === "passed") return t("tickets.did.passed", { name });
  return post.value === ""
    ? t("tickets.did.nobody", { name })
    : t("tickets.did.handler", { name, to: post.value });
}

/** What goes to Oculus's makers: read and changed here, then sent by the person from GitHub's own page. */
function PassOn(props: { readonly opened: Opened; readonly onPassed: () => void }) {
  const { ticket, posts } = props.opened;
  const [title, setTitle] = useState(ticket.title);
  const [body, setBody] = useState(() =>
    [posts[0]?.body ?? "", ...(ticket.technical === "" ? [] : ["", ticket.technical])].join("\n"),
  );
  return (
    <section className={records.panel} aria-labelledby="pass-on">
      <h2 id="pass-on" className={records.sectionTitle}>
        {t("tickets.pass_title")}
      </h2>
      <p>{t("tickets.pass_help")}</p>
      <TextInput label={t("tickets.few_words")} value={title} maxLength={150} onChange={setTitle} />
      <TextInput
        label={t("tickets.pass_words")}
        value={body}
        multiline
        maxLength={5_000}
        onChange={setBody}
      />
      <p>
        <a
          href={issueLink(title, body)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={props.onPassed}
        >
          {t("tickets.pass_open")}
        </a>
      </p>
    </section>
  );
}

/** Each ticket starts afresh: what was typed for one never stays for the next (S-2044). */
export default function Ticket() {
  const { number = "" } = useParams();
  return <One key={number} number={number} />;
}

function One(props: { readonly number: string }) {
  const { me, lastSite } = useOutletContext<FrameContext>();
  const { number } = props;
  const queries = useQueryClient();
  const [words, setWords] = useState<Words>(NOTHING);
  const [busy, setBusy] = useState(false);
  const [passing, setPassing] = useState(false);
  const [problem, setProblem] = useState<string>();
  useUnsavedChanges(!isNothing(words));
  const path = `${TICKETS}/${encodeURIComponent(number)}`;
  const found = useQuery({
    queryKey: ticketKey(number),
    queryFn: async () => {
      const opened = await api<Opened>(path);
      // Opening it is reading it: the bell counts again.
      void queries.invalidateQueries({ queryKey: COUNT_KEY });
      return opened;
    },
  });
  const back = <BackLink href="/tickets">{t("tickets.back")}</BackLink>;
  if (found.data === undefined) {
    const missing = found.error instanceof ApiError && found.error.status === 404;
    return (
      <>
        {back}
        <h1 className={records.pageTitle}>{t("tickets.ticket")}</h1>
        {found.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Problem>{missing ? t("tickets.missing") : problemOf(found.error)}</Problem>
        )}
      </>
    );
  }
  const { ticket, posts, manager, mayAnswer, mayJoin, handlers } = found.data;

  /** Does something to it; what comes back is the ticket as it is now. */
  async function change(rest: string, method: "PUT" | "POST", body: object): Promise<boolean> {
    setBusy(true);
    setProblem(undefined);
    try {
      queries.setQueryData(
        ticketKey(number),
        await api<Opened>(`${path}${rest}`, { method, body }),
      );
      void queries.invalidateQueries({
        queryKey: TICKETS_KEY,
        predicate: (q) => q.queryKey[1] !== "one",
      });
      return true;
    } catch (error) {
      setProblem(problemOf(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const answer = async (note: boolean) => {
    if (await change("/posts", "POST", { ...sent(words), ...(note ? { note } : {}) })) {
      setWords(NOTHING);
    }
  };
  const facts: (readonly [string, string])[] = [
    ...(manager
      ? []
      : [
          [
            t("tickets.handled_by"),
            ticket.handler?.displayName ?? t("tickets.nobody_yet"),
          ] as const,
        ]),
    [t("tickets.in_the_way"), ticket.weight === null ? "" : t(`tickets.weight.${ticket.weight}`)],
    [t("tickets.where"), ticket.place],
    [t("tickets.also"), ticket.joined.map((p) => p.displayName).join(", ")],
    [t("tickets.technical_title"), ticket.technical],
  ];
  return (
    <>
      {back}
      <div>
        <h1 className={records.pageTitle}>{ticket.title}</h1>
        <p className={people.quiet}>
          {t("tickets.number_kind_from", {
            number: String(ticket.number),
            kind: t(`tickets.kind.${ticket.kind}`),
            name: ticket.reporter.displayName,
          })}
        </p>
      </div>
      <Problem>{problem}</Problem>
      <div className={styles.ticket}>
        <div className={people.stack}>
          <ol className={styles.posts}>
            {posts.map((p) =>
              p.kind === "words" || p.kind === "note" ? (
                <li key={p.seq} className={p.kind === "note" ? styles.note : styles.post}>
                  <div className={people.who}>
                    <Avatar person={p.author} size="small" />
                    <p>
                      <strong>{p.author.displayName}</strong>{" "}
                      <span className={people.quiet}>{shortWhenText(p.postedAt)}</span>{" "}
                      {p.kind === "note" ? (
                        <span className={`${records.pill} ${records.amber}`}>
                          {t("tickets.note_only")}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  {p.body === "" ? null : <p className={styles.words}>{p.body}</p>}
                  <Attached records={p.records} files={p.files} />
                </li>
              ) : (
                <li key={p.seq} className={people.quiet}>
                  {t("messages.by", { name: doneText(p), when: shortWhenText(p.postedAt) })}
                </li>
              ),
            )}
          </ol>
          {mayAnswer ? (
            <div className={records.panel}>
              <Compose
                label={t("tickets.reply")}
                words={words}
                onChange={setWords}
                siteId={lastSite?.siteId ?? me.sites[0]?.siteId}
                send={t("tickets.send_reply")}
                busy={busy}
                onSend={() => void answer(false)}
                {...(manager
                  ? {
                      also: { label: t("tickets.save_note"), onSend: () => void answer(true) },
                    }
                  : {})}
              />
            </div>
          ) : null}
          {passing ? (
            <PassOn
              opened={found.data}
              onPassed={() => {
                setPassing(false);
                void change("", "PUT", { passed: true });
              }}
            />
          ) : null}
        </div>
        <aside className={records.panel} aria-label={t("tickets.stands")}>
          {manager ? (
            <>
              <Choice
                label={t("tickets.stands")}
                value={ticket.state}
                options={TICKET_STATES.map((s) => ({ id: s, label: t(`tickets.state.${s}`) }))}
                isDisabled={busy}
                onChange={(state) => void change("", "PUT", { state })}
              />
              <Choice
                label={t("tickets.handled_by")}
                value={ticket.handler?.userId ?? ""}
                options={[
                  { id: "", label: t("tickets.nobody_yet") },
                  ...handlers.map((h) => ({ id: h.userId, label: h.displayName })),
                ]}
                isDisabled={busy}
                onChange={(id) => void change("", "PUT", { handler: id === "" ? null : id })}
              />
            </>
          ) : (
            <div>
              <p className={people.quiet}>{t("tickets.stands")}</p>
              <StatePill state={ticket.state} />
            </div>
          )}
          <dl className={styles.facts}>
            {facts
              .filter(([, value]) => value !== "")
              .map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
          {mayJoin ? (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => void change("/joined", "PUT", { joined: !ticket.wanted })}
            >
              {t(
                ticket.wanted
                  ? "tickets.unwant"
                  : ticket.kind === "idea"
                    ? "tickets.want"
                    : "tickets.me_too",
              )}
            </Button>
          ) : null}
          {ticket.mine ? null : (
            <TextLink href={`/messages?to=${ticket.reporter.userId}`}>
              {t("messages.to", { name: ticket.reporter.displayName })}
            </TextLink>
          )}
          {manager ? (
            <div className={mail.compose}>
              <h2 className={people.name}>{t("tickets.oculus_itself")}</h2>
              <p className={people.quiet}>{t("tickets.oculus_help")}</p>
              <Button
                variant="secondary"
                expanded={passing}
                onPress={() => {
                  setPassing((was) => !was);
                }}
              >
                {t("tickets.pass_on")}
              </Button>
            </div>
          ) : null}
        </aside>
      </div>
    </>
  );
}
