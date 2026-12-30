/**
 * `/messages/visitors` and `/messages/junk` (S-3360, John's mockup): what
 * visitors sent about items on every site the person reads, urgent first,
 * and the open one beside the list: answered by email, passed to a coworker,
 * put in Junk or taken out. The server decides who reads what, and only a
 * site's managers delete.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useOutletContext, useParams } from "react-router";
import { ApiError, api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Avatar } from "../colleagues/Avatar";
import { PeopleTabs } from "../colleagues/PeopleTabs";
import people from "../colleagues/colleagues.module.css";
import { Button, Note, TextLink } from "../components/ui";
import type { FrameContext } from "../frame/Frame";
import { useUnsavedChanges } from "../idle/unsaved";
import { t } from "../i18n";
import { FileLine, takeOffPublicSites, type ItemMessageState } from "../itemmessages/model";
import { COUNT_KEY } from "../notifications/data";
import records from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath, shortWhenText } from "../records/model";
import { Boxes } from "./Boxes";
import type { Words } from "./Compose";
import {
  VISITORS_KEY,
  VISITOR_MESSAGES,
  visitorMessagePath,
  type VisitorInbox,
  type VisitorMessage,
} from "./model";
import styles from "./messages.module.css";

const STATES: readonly ItemMessageState[] = ["new", "read", "answered", "closed"];
/** Core's `MAX_ITEM_MESSAGE_REPLY`. */
const MAX_REPLY = 5_000;
const NOBODY = { userId: "", photo: null };

function Opened(props: {
  readonly siteId: string;
  readonly id: string;
  readonly manage: boolean;
  readonly mail: boolean;
  readonly onSaid: (text: string | undefined) => void;
}) {
  const { siteId, id, onSaid } = props;
  const { me } = useOutletContext<FrameContext>();
  const queries = useQueryClient();
  const navigate = useNavigate();
  const [reply, setReply] = useState("");
  const [asking, setAsking] = useState<"hide" | "delete">();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const marked = useRef(false);
  useUnsavedChanges(reply.trim() !== "");
  const path = visitorMessagePath(siteId, id);
  const key = [...VISITORS_KEY, "one", siteId, id];
  const found = useQuery({
    queryKey: key,
    queryFn: () => api<{ message: VisitorMessage }>(path),
  });
  const message = found.data?.message;
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: VISITORS_KEY }),
      queries.invalidateQueries({ queryKey: COUNT_KEY }),
      queries.invalidateQueries({ queryKey: ["site", siteId, "item-messages"] }),
    ]);
  const unopened = message?.state === "new" && message.junk === null;
  useEffect(() => {
    if (!unopened || marked.current) return;
    marked.current = true;
    // Not marked is no harm: it stays among the new ones.
    api(path, { method: "PUT", body: { state: "read" } }).then(
      () =>
        Promise.all([
          queries.invalidateQueries({ queryKey: VISITORS_KEY }),
          queries.invalidateQueries({ queryKey: COUNT_KEY }),
        ]),
      () => undefined,
    );
  }, [unopened, path, queries]);

  if (message === undefined) {
    const missing = found.error instanceof ApiError && found.error.status === 404;
    return found.error === null ? (
      <p role="status">{t("common.loading")}</p>
    ) : (
      <Problem>{missing ? t("visitorbox.missing") : problemOf(found.error)}</Problem>
    );
  }
  const site = me.sites.find((s) => s.siteId === siteId);
  const item = message.recordTitle === "" ? t("itemmessages.untitled") : message.recordTitle;
  const itemHref = recordPath(siteId, message.recordId);
  const junk = message.junk ?? null;

  /** One change at a time; what is said after it. */
  async function act(work: () => Promise<string | undefined>) {
    setBusy(true);
    setProblem(undefined);
    onSaid(undefined);
    try {
      const said = await work();
      setAsking(undefined);
      await refresh();
      onSaid(said);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "";
      setProblem(
        code === "mail_not_set_up" || code === "mail_failed"
          ? t(`visitorbox.${code}`)
          : problemOf(error),
      );
    } finally {
      setBusy(false);
    }
  }
  const change = (body: { state?: ItemMessageState; junk?: boolean }) =>
    api(path, { method: "PUT", body });

  return (
    <>
      <div className={styles.top}>
        <h2 className={`${people.name} ${styles.whole}`}>{message.senderName}</h2>
        <p className={`${styles.quiet} ${styles.whole}`}>
          {t("visitorbox.visitor_to", { site: site?.siteName ?? "" })}
        </p>
        {junk === null ? (
          <>
            <Choice
              label={t("visitorbox.stands")}
              value={message.state}
              options={STATES.map((s) => ({ id: s, label: t(`itemmessages.state.${s}`) }))}
              isDisabled={busy}
              onChange={(value) => {
                const state = STATES.find((s) => s === value);
                if (state !== undefined) {
                  void act(async () => {
                    await change({ state });
                    return undefined;
                  });
                }
              }}
            />
            <Button
              variant="secondary"
              onPress={() => {
                // Their words and the item, never how to reach them.
                const words: Words = {
                  body: t("visitorbox.ask_words", { item, words: message.message }).slice(
                    0,
                    10_000,
                  ),
                  records: [{ id: message.recordId, title: item }],
                  files: [],
                };
                void navigate("/messages?new", { state: { words } });
              }}
            >
              {t("visitorbox.ask")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() =>
                void act(async () => {
                  await change({ junk: true });
                  void navigate("/messages/visitors");
                  return t("visitorbox.junked");
                })
              }
            >
              {t("visitorbox.to_junk")}
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            isDisabled={busy}
            onPress={() =>
              void act(async () => {
                await change({ junk: false });
                void navigate(`/messages/visitors/${siteId}/${id}`);
                return t("visitorbox.unjunked");
              })
            }
          >
            {t("visitorbox.not_junk")}
          </Button>
        )}
        {props.manage ? (
          asking === "delete" ? null : (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setAsking("delete");
              }}
            >
              {t("itemmessages.delete")}
            </Button>
          )
        ) : null}
      </div>
      <div className={styles.letter}>
        <Problem>{problem}</Problem>
        {asking === "delete" ? (
          <div className={styles.buttons}>
            <span role="alert">{t("itemmessages.delete_ask")}</span>
            <Button
              variant="primary"
              isDisabled={busy}
              onPress={() =>
                void act(async () => {
                  await api(path, { method: "DELETE" });
                  void navigate(junk === null ? "/messages/visitors" : "/messages/junk");
                  return t("itemmessages.deleted", { name: message.senderName });
                })
              }
            >
              {t("itemmessages.delete_yes")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setAsking(undefined);
              }}
            >
              {t("common.cancel")}
            </Button>
          </div>
        ) : null}
        {junk === null ? null : (
          <Note tone="amber">
            {t(`visitorbox.why.${junk}`)} {t("visitorbox.erased")}
          </Note>
        )}
        {message.urgent ? (
          <Note tone="amber">
            <strong>
              {t("visitorbox.urgent", { kind: t(`itemmessages.kind.${message.kind}`) })}
            </strong>
            <div className={styles.buttons}>
              {asking === "hide" ? (
                <>
                  <span role="alert">{t("itemmessages.hide_ask")}</span>
                  <Button
                    variant="primary"
                    isDisabled={busy}
                    onPress={() =>
                      void act(async () =>
                        (await takeOffPublicSites(siteId, message))
                          ? t("itemmessages.hidden")
                          : t("itemmessages.not_published"),
                      )
                    }
                  >
                    {t("itemmessages.hide_yes")}
                  </Button>
                  <Button
                    variant="secondary"
                    onPress={() => {
                      setAsking(undefined);
                    }}
                  >
                    {t("common.cancel")}
                  </Button>
                </>
              ) : (
                <Button
                  variant="secondary"
                  isDisabled={busy}
                  onPress={() => {
                    setAsking("hide");
                  }}
                >
                  {t("itemmessages.hide")}
                </Button>
              )}
            </div>
          </Note>
        ) : null}
        <p className={styles.quiet}>
          {t(`itemmessages.kind.${message.kind}`)}
          {" · "}
          {itemHref === undefined ? item : <TextLink href={itemHref}>{item}</TextLink>}
          {" · "}
          {shortWhenText(message.receivedAt)}
        </p>
        <p className={styles.said}>{message.message}</p>
        <dl className={styles.facts}>
          {(
            [
              ["itemmessages.how_known", message.howKnown],
              ["itemmessages.email", message.senderEmail],
              ["itemmessages.phone", message.senderPhone],
            ] as const
          ).map(([label, value]) =>
            value === null ? null : (
              <div key={label}>
                <dt>{t(label)}</dt>
                <dd>{value}</dd>
              </div>
            ),
          )}
          <FileLine siteId={siteId} message={message} />
        </dl>
        <p className={styles.quiet}>
          <TextLink href={`/sites/${siteId}/item-messages?record=${message.recordId}`}>
            {t("visitorbox.more_here")}
          </TextLink>
        </p>
        {message.replies.length === 0 ? null : (
          <ol className={styles.replies} aria-label={t("visitorbox.replies")}>
            {message.replies.map((r) => (
              <li key={r.id} className={styles.mine}>
                <p className={styles.quiet}>
                  {t("visitorbox.replied", { name: r.author, when: shortWhenText(r.sentAt) })}
                </p>
                <p className={styles.said}>{r.body}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
      {junk !== null ? null : props.mail ? (
        <div className={styles.answer}>
          <div className={styles.compose}>
            <TextInput
              label={t("visitorbox.reply", { name: message.senderName })}
              value={reply}
              multiline
              maxLength={MAX_REPLY}
              help={t("visitorbox.reply_help", { email: me.email })}
              onChange={setReply}
            />
            <div className={styles.buttons}>
              <Button
                variant="primary"
                isDisabled={busy || reply.trim() === ""}
                onPress={() =>
                  void act(async () => {
                    await api(`${path}/replies`, { body: { body: reply } });
                    setReply("");
                    return t("visitorbox.sent", { email: message.senderEmail });
                  })
                }
              >
                {t("visitorbox.send")}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.answer}>
          <p className={styles.quiet}>{t("visitorbox.mail_not_set_up")}</p>
        </div>
      )}
    </>
  );
}

export default function Visitors(props: { readonly box: "visitors" | "junk" }) {
  const { box } = props;
  const { me } = useOutletContext<FrameContext>();
  const { siteId, messageId } = useParams();
  const [find, setFind] = useState("");
  const [asked, setAsked] = useState("");
  const [state, setState] = useState<ItemMessageState | "">("");
  const [said, setSaid] = useState<string>();
  useEffect(() => {
    const wait = setTimeout(() => {
      setAsked(find.trim());
    }, 300);
    return () => {
      clearTimeout(wait);
    };
  }, [find]);
  const list = useInfiniteQuery({
    queryKey: [...VISITORS_KEY, "list", box, asked, state],
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: "50" });
      if (box === "junk") query.set("junk", "true");
      if (asked !== "") query.set("find", asked);
      if (state !== "" && box === "visitors") query.set("state", state);
      if (pageParam !== "") query.set("before", pageParam);
      return api<VisitorInbox>(`${VISITOR_MESSAGES}?${query.toString()}`);
    },
    getNextPageParam: (page) => (page.next === null ? undefined : JSON.stringify(page.next)),
    placeholderData: (was) => was,
  });
  const first = list.data?.pages[0];
  const rows = list.data?.pages.flatMap((p) => p.messages) ?? [];
  const base = `/messages/${box}`;
  const open = siteId !== undefined && messageId !== undefined;
  // What was said of one message isn't said of the next.
  const [saidOf, setSaidOf] = useState(messageId);
  if (messageId !== undefined && saidOf !== messageId) {
    setSaidOf(messageId);
    setSaid(undefined);
  }
  const several = (first?.sites.length ?? 0) > 1;
  return (
    <>
      <PeopleTabs />
      <h1 className={records.pageTitle}>{t("messages.title")}</h1>
      <Boxes box={box} />
      <div aria-live="polite">{said === undefined ? null : <Note tone="green">{said}</Note>}</div>
      {first?.sites.length === 0 ? (
        <p className={styles.none}>{t("visitorbox.not_yours")}</p>
      ) : (
        <div className={styles.box} data-open={open}>
          <div className={styles.list}>
            <div className={styles.listTop}>
              <TextInput label={t("messages.find")} value={find} onChange={setFind} />
              {box === "junk" ? (
                <p className={styles.quiet}>
                  {(first?.urgentJunk ?? 0) > 0
                    ? t("visitorbox.urgent_junk", { count: first?.urgentJunk ?? 0 })
                    : t("visitorbox.erased")}
                </p>
              ) : (
                <Choice
                  label={t("itemmessages.which")}
                  value={state}
                  options={[
                    { id: "", label: t("itemmessages.state.all") },
                    ...STATES.map((s) => ({ id: s, label: t(`itemmessages.state.${s}`) })),
                  ]}
                  onChange={(value) => {
                    setState(STATES.find((s) => s === value) ?? "");
                  }}
                />
              )}
            </div>
            {list.error === null ? null : <Problem>{problemOf(list.error)}</Problem>}
            {list.isPending ? (
              <p role="status">{t("common.loading")}</p>
            ) : rows.length === 0 ? (
              <p className={styles.none}>
                {t(
                  asked !== "" || state !== ""
                    ? "visitorbox.none_found"
                    : box === "junk"
                      ? "visitorbox.no_junk"
                      : "visitorbox.none",
                )}
              </p>
            ) : (
              <ul>
                {rows.map((m) => {
                  const unread = m.state === "new" && box === "visitors";
                  const item = m.recordTitle === "" ? t("itemmessages.untitled") : m.recordTitle;
                  return (
                    <li key={m.id}>
                      <Link
                        className={styles.row}
                        to={`${base}/${m.siteId}/${m.id}`}
                        {...(m.id === messageId ? { "aria-current": "page" as const } : {})}
                        data-unread={unread}
                      >
                        <Avatar person={{ ...NOBODY, displayName: m.senderName }} size="small" />
                        <span className={styles.rowWords}>
                          <span className={styles.rowName}>{m.senderName}</span>
                          <span className={styles.rowLast}>
                            {m.urgent ? t("visitorbox.urgent_item", { item }) : item}
                          </span>
                          {several ? (
                            <span className={styles.rowLast}>
                              {me.sites.find((s) => s.siteId === m.siteId)?.siteName}
                            </span>
                          ) : null}
                        </span>
                        <span className={styles.rowSide}>
                          <span className={styles.quiet}>{shortWhenText(m.receivedAt)}</span>
                          {unread ? (
                            <span className={styles.unread}>{t("itemmessages.state.new")}</span>
                          ) : null}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {list.hasNextPage ? (
              <p className={styles.none}>
                <Button
                  variant="secondary"
                  isDisabled={list.isFetchingNextPage}
                  onPress={() => void list.fetchNextPage()}
                >
                  {t("visitorbox.show_more")}
                </Button>
              </p>
            ) : null}
          </div>
          <section className={styles.pane} aria-label={t("visitorbox.open_one")}>
            {open ? (
              <>
                <p className={styles.back}>
                  <TextLink href={base}>{t("messages.all")}</TextLink>
                </p>
                <Opened
                  key={messageId}
                  siteId={siteId}
                  id={messageId}
                  manage={first?.sites.find((s) => s.siteId === siteId)?.manage === true}
                  mail={first?.mail !== false}
                  onSaid={setSaid}
                />
              </>
            ) : (
              <p className={styles.none}>{t("visitorbox.choose")}</p>
            )}
          </section>
        </div>
      )}
      <p className={styles.quiet}>{t("visitorbox.who_reads")}</p>
    </>
  );
}
