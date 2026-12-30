/**
 * `/messages` (S-3300, John's mockup): the person's conversations on the
 * left, the open one or a new message on the right; on a phone one at a
 * time. Only the people in a conversation read it. What is new is asked for
 * every few seconds while the page is open.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
} from "react-router";
import { ApiError, api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Avatar } from "../colleagues/Avatar";
import { PeopleTabs } from "../colleagues/PeopleTabs";
import { DIRECTORY_KEY, type Directory } from "../colleagues/model";
import people from "../colleagues/colleagues.module.css";
import { Button, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { useUnsavedChanges } from "../idle/unsaved";
import { t } from "../i18n";
import { COUNT_KEY } from "../notifications/data";
import records from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import { shortWhenText } from "../records/model";
import { Attached } from "./Attached";
import { Boxes } from "./Boxes";
import { Compose, NOTHING, isNothing, sent, type Words } from "./Compose";
import { MailChoice } from "./MailChoice";
import {
  ASK_EVERY_MS,
  INBOX_KEY,
  MESSAGES,
  conversationKey,
  lastWords,
  nameOf,
  others,
  type Conversation,
  type Inbox,
  type Message,
  type Opened,
} from "./model";
import styles from "./messages.module.css";

/** One person's photo, or how many are in a group. */
function Face(props: { readonly conversation: Conversation; readonly me: string }) {
  const [one, ...rest] = others(props.conversation, props.me);
  return one !== undefined && rest.length === 0 && props.conversation.name === "" ? (
    <Avatar person={one} size="small" />
  ) : (
    <span className={styles.many} aria-hidden="true">
      {props.conversation.people.length}
    </span>
  );
}

function Thread(props: { readonly id: string; readonly siteId: string | undefined }) {
  const { id } = props;
  const { me } = useOutletContext<FrameContext>();
  const queries = useQueryClient();
  const navigate = useNavigate();
  const end = useRef<HTMLDivElement>(null);
  const [older, setOlder] = useState<{ messages: readonly Message[]; more: boolean }>();
  const [words, setWords] = useState<Words>(NOTHING);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  useUnsavedChanges(!isNothing(words));
  const found = useQuery({
    queryKey: conversationKey(id),
    queryFn: () => api<Opened>(`${MESSAGES}/${encodeURIComponent(id)}`, { background: true }),
    refetchInterval: ASK_EVERY_MS,
  });
  const last = found.data?.messages.at(-1)?.seq;
  const read = found.data?.conversation.people.find((p) => p.userId === me.userId)?.readThrough;
  useEffect(() => {
    if (last === undefined) return;
    end.current?.scrollIntoView({ block: "nearest" });
    if (read !== undefined && read >= last) return;
    // Not marked is no harm: it is tried again with the next one.
    api(`${MESSAGES}/${encodeURIComponent(id)}/read`, {
      method: "PUT",
      body: { through: last },
    }).then(
      () =>
        Promise.all([
          queries.invalidateQueries({ queryKey: INBOX_KEY }),
          queries.invalidateQueries({ queryKey: COUNT_KEY }),
        ]),
      () => undefined,
    );
  }, [id, last, read, queries]);

  if (found.data === undefined) {
    const missing = found.error instanceof ApiError && found.error.status === 404;
    return found.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Problem>{missing ? t("messages.missing") : problemOf(found.error)}</Problem>
    );
  }
  const { conversation, messages, more } = found.data;
  const first = messages[0]?.seq ?? 0;
  // The newest are asked for alone, so one that new messages push out is kept with
  // the older ones (S-2045). After a gap, such as a long sleep, those are asked for again.
  const through = older?.messages.at(-1)?.seq;
  if (older !== undefined && through !== undefined && last !== undefined && last > through) {
    setOlder(
      first > through + 1
        ? undefined
        : { ...older, messages: [...older.messages, ...messages.filter((m) => m.seq > through)] },
    );
  }
  const before = (older?.messages ?? []).filter((m) => m.seq < first);
  const shown = [...before, ...messages];
  const names = new Map(conversation.people.map((p) => [p.userId, p] as const));
  const [other, ...rest] = others(conversation, me.userId);

  async function send() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`${MESSAGES}/${encodeURIComponent(id)}`, { body: sent(words) });
      setWords(NOTHING);
      await queries.invalidateQueries({ queryKey: INBOX_KEY });
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }
  async function showOlder() {
    const from = shown[0]?.seq;
    if (from === undefined) return;
    try {
      const page = await api<Opened>(
        `${MESSAGES}/${encodeURIComponent(id)}?before=${String(from)}`,
      );
      setOlder({ messages: [...page.messages, ...shown], more: page.more });
    } catch (error) {
      setProblem(problemOf(error));
    }
  }

  return (
    <>
      <div className={styles.top}>
        <h2 className={people.name}>{nameOf(conversation, me.userId)}</h2>
        {conversation.name !== "" ? (
          <p className={styles.quiet}>
            {others(conversation, me.userId)
              .map((p) => p.displayName)
              .join(", ")}
          </p>
        ) : null}
        {other !== undefined && rest.length === 0 ? (
          <TextLink href={`/directory/${other.userId}`}>{t("messages.profile")}</TextLink>
        ) : null}
        <Button
          variant="link"
          onPress={() => {
            // What was last said to them, for them to change.
            const words = shown.findLast((m) => m.author !== me.userId)?.body ?? "";
            void navigate("/tickets/new", { state: { body: words } });
          }}
        >
          {t("messages.make_ticket")}
        </Button>
      </div>
      <div className={styles.talk} tabIndex={0} role="group" aria-label={t("messages.talk")}>
        {(older?.more ?? more) ? (
          <Button variant="link" onPress={() => void showOlder()}>
            {t("messages.older")}
          </Button>
        ) : null}
        {shown.length === 0 ? null : (
          <ol aria-live="polite">
            {shown.map((m) => {
              const author = names.get(m.author);
              const mine = m.author === me.userId;
              return (
                <li key={m.seq} className={mine ? styles.mine : styles.theirs}>
                  <p className={styles.quiet}>
                    {t("messages.by", {
                      name: mine ? t("messages.you") : (author?.displayName ?? ""),
                      when: shortWhenText(m.sentAt),
                    })}
                  </p>
                  {m.body === "" ? null : <p className={styles.said}>{m.body}</p>}
                  <Attached records={m.records} files={m.files} />
                </li>
              );
            })}
          </ol>
        )}
        <div ref={end} />
      </div>
      <div className={styles.answer}>
        <Problem>{problem}</Problem>
        {conversation.open ? (
          <Compose
            label={t("messages.write")}
            words={words}
            onChange={setWords}
            siteId={props.siteId}
            send={t("messages.send")}
            busy={busy}
            onSend={() => void send()}
          />
        ) : (
          <p>{t("messages.nobody_there")}</p>
        )}
      </div>
    </>
  );
}

function NewMessage(props: {
  readonly to: readonly string[];
  readonly siteId: string | undefined;
  readonly onCancel: () => void;
}) {
  const { me } = useOutletContext<FrameContext>();
  const queries = useQueryClient();
  const navigate = useNavigate();
  const [to, setTo] = useState(props.to);
  const [find, setFind] = useState("");
  const [name, setName] = useState("");
  // What to start from, such as a visitor's question passed on (S-3360).
  const handed = useLocation().state as { readonly words?: Words } | null;
  const [words, setWords] = useState<Words>(handed?.words ?? NOTHING);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  useUnsavedChanges(!isNothing(words));
  const all = useQuery({
    queryKey: DIRECTORY_KEY,
    queryFn: () => api<Directory>("/api/staff-directory"),
  });
  const everyone = (all.data?.people ?? []).filter((p) => p.userId !== me.userId);
  const like = find.trim().toLocaleLowerCase();
  const offered = everyone.filter(
    (p) => to.includes(p.userId) || p.displayName.toLocaleLowerCase().includes(like),
  );

  async function send() {
    setBusy(true);
    setProblem(undefined);
    try {
      const { id } = await api<{ id: string }>(MESSAGES, {
        body: { to, ...(to.length > 1 && name.trim() !== "" ? { name } : {}), ...sent(words) },
      });
      setWords(NOTHING);
      await queries.invalidateQueries({ queryKey: INBOX_KEY });
      void navigate(`/messages/${id}`);
    } catch (error) {
      setProblem(problemOf(error));
      setBusy(false);
    }
  }

  return (
    <div className={styles.fresh}>
      <h2 className={people.name}>{t("messages.new")}</h2>
      {all.error === null ? null : <Problem>{problemOf(all.error)}</Problem>}
      {everyone.length > 12 ? (
        <TextInput label={t("messages.find_person")} value={find} onChange={setFind} />
      ) : null}
      <fieldset className={`${people.picks} ${styles.who}`}>
        <legend>{t("messages.to_whom")}</legend>
        {all.isPending ? <p role="status">{t("common.loading")}</p> : null}
        {offered.map((p) => (
          <label key={p.userId} className={people.pick}>
            <input
              type="checkbox"
              checked={to.includes(p.userId)}
              onChange={(event) => {
                const on = event.target.checked;
                setTo((was) => (on ? [...was, p.userId] : was.filter((x) => x !== p.userId)));
              }}
            />
            {p.displayName}
          </label>
        ))}
      </fieldset>
      <p className={styles.quiet}>{t("messages.group_help")}</p>
      {to.length > 1 ? (
        <TextInput
          label={t("messages.group_name")}
          value={name}
          maxLength={100}
          onChange={setName}
        />
      ) : null}
      <Problem>{problem}</Problem>
      <Compose
        label={t("messages.message")}
        words={words}
        onChange={setWords}
        siteId={props.siteId}
        send={t("messages.send")}
        busy={busy || to.length === 0}
        onSend={() => void send()}
        onCancel={props.onCancel}
      />
    </div>
  );
}

export default function Messages() {
  const { me, lastSite } = useOutletContext<FrameContext>();
  const { conversationId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [find, setFind] = useState("");
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const wait = setTimeout(() => {
      setAsked(find.trim());
    }, 300);
    return () => {
      clearTimeout(wait);
    };
  }, [find]);
  const inbox = useQuery({
    queryKey: [...INBOX_KEY, "list", asked],
    queryFn: () =>
      api<Inbox>(asked === "" ? MESSAGES : `${MESSAGES}?find=${encodeURIComponent(asked)}`, {
        background: true,
      }),
    refetchInterval: ASK_EVERY_MS,
    placeholderData: (was) => was,
  });
  const to = params.getAll("to");
  const writing = conversationId === undefined && (to.length > 0 || params.has("new"));
  const siteId = lastSite?.siteId ?? me.sites[0]?.siteId;
  const list = inbox.data?.conversations ?? [];
  const open = conversationId !== undefined || writing;
  return (
    <>
      <PeopleTabs />
      <h1 className={records.pageTitle}>{t("messages.title")}</h1>
      <Boxes box="staff" />
      <div className={styles.box} data-open={open}>
        <div className={styles.list}>
          <div className={styles.listTop}>
            <Button
              variant="primary"
              onPress={() => {
                void navigate("/messages?new");
              }}
            >
              {t("messages.new")}
            </Button>
            <TextInput label={t("messages.find")} value={find} onChange={setFind} />
          </div>
          {inbox.error === null ? null : <Problem>{problemOf(inbox.error)}</Problem>}
          {inbox.isPending ? (
            <p role="status">{t("common.loading")}</p>
          ) : list.length === 0 ? (
            <p className={styles.none}>
              {t(asked === "" ? "messages.none" : "messages.none_found")}
            </p>
          ) : null}
          {list.length === 0 ? null : (
            <ul>
              {list.map((c) => (
                <li key={c.id}>
                  <Link
                    className={styles.row}
                    to={`/messages/${c.id}`}
                    {...(c.id === conversationId ? { "aria-current": "page" as const } : {})}
                    data-unread={c.unread > 0}
                  >
                    <Face conversation={c} me={me.userId} />
                    <span className={styles.rowWords}>
                      <span className={styles.rowName}>{nameOf(c, me.userId)}</span>
                      <span className={styles.rowLast}>{lastWords(c, me.userId)}</span>
                    </span>
                    <span className={styles.rowSide}>
                      <span className={styles.quiet}>{shortWhenText(c.lastAt)}</span>
                      {c.unread === 0 ? null : (
                        <span className={styles.unread}>
                          {t("messages.unread", { count: c.unread })}
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <section className={styles.pane} aria-label={t("messages.open_one")}>
          {open ? (
            <p className={styles.back}>
              <TextLink href="/messages">{t("messages.all")}</TextLink>
            </p>
          ) : null}
          {conversationId !== undefined ? (
            <Thread key={conversationId} id={conversationId} siteId={siteId} />
          ) : writing ? (
            <NewMessage
              key={to.join()}
              to={to}
              siteId={siteId}
              onCancel={() => {
                void navigate("/messages");
              }}
            />
          ) : (
            <p className={styles.none}>{t("messages.choose")}</p>
          )}
        </section>
      </div>
      <p className={styles.quiet}>{t("messages.private")}</p>
      <MailChoice what="messages" />
    </>
  );
}
