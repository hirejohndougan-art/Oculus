/**
 * The full help (S-3320), at `/help?topic=…`: every guide the person may
 * read, by its contents, an A to Z of subjects or a search, beside the topic
 * being read. The topic is in the address, so the browser's Back and Forward
 * and a kept link work; closing help goes back to the page it was opened from.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useOutletContext, useSearchParams } from "react-router";
import { Note, TextLink } from "../components/ui";
import { TextInput } from "../records/controls";
import type { FrameContext } from "../frame/Frame";
import styles from "../records/Records.module.css";
import { t } from "../i18n";
import { findTopic, searchTopics, shortTitle, subjects, type Guide } from "./guides";
import { GENERAL, helpPath, type HelpStep } from "./places";
import { BarButton, TopicView, printTopic } from "./TopicView";
import { inHelpWindow } from "./window";
import { useGuides } from "./useGuides";
import css from "./help.module.css";

function stepOf(state: unknown): HelpStep {
  const s = state as Partial<HelpStep> | null;
  return {
    helpStep: typeof s?.helpStep === "number" ? s.helpStep : 0,
    helpFrom: typeof s?.helpFrom === "string" && s.helpFrom.startsWith("/") ? s.helpFrom : "/",
  };
}

export function HelpScreen() {
  const { me, helpPlaces } = useOutletContext<FrameContext>();
  const { guides, failed } = useGuides(me.systemAdmin);
  return (
    <>
      <h1 className="visually-hidden">{t("help.title")}</h1>
      {failed ? (
        <Note tone="amber" alert>
          {t("help.not_loaded")}
        </Note>
      ) : guides === undefined ? (
        <p role="status">{t("common.loading")}</p>
      ) : (
        <Help guides={guides} manager={me.systemAdmin} places={helpPlaces} />
      )}
    </>
  );
}

function Help(props: {
  readonly guides: readonly Guide[];
  readonly manager: boolean;
  readonly places: FrameContext["helpPlaces"];
}) {
  const { guides } = props;
  const navigate = useNavigate();
  const { state, pathname } = useLocation() as { state: unknown; pathname: string };
  const [search] = useSearchParams();
  const asked = search.get("topic") ?? GENERAL;
  const named = findTopic(guides, asked);
  const found = named ?? findTopic(guides, GENERAL);
  const { helpStep, helpFrom } = stepOf(state);
  const [furthest, setFurthest] = useState(helpStep);
  const [list, setList] = useState<"contents" | "index">("contents");
  const [text, setText] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const hits = useMemo(() => searchTopics(guides, text), [guides, text]);
  const index = useMemo(() => subjects(guides), [guides]);
  const searching = text.trim() !== "";
  const id = found?.topic.id;
  const shown = useRef<string>(undefined);
  useEffect(() => {
    if (shown.current === id) return;
    shown.current = id;
    heading.current?.focus();
  }, [id]);

  // Its guide's place in the list is in sight; the page itself doesn't move.
  const lists = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = lists.current;
    const line = box?.querySelector("[aria-current]");
    if (box === null || line === null || line === undefined) return;
    const from = line.getBoundingClientRect().top - box.getBoundingClientRect().top;
    if (from < 0 || from > box.clientHeight - 60) box.scrollTop += from - 100;
  }, [id, list, searching]);

  function open(topic: string) {
    if (topic === id) return;
    setFurthest(helpStep + 1);
    void navigate(helpPath(topic), { state: { helpStep: helpStep + 1, helpFrom } });
  }
  const own = inHelpWindow(pathname);
  const line = (topic: string, name: string, more?: string, key?: string) => (
    <li key={key ?? topic}>
      <a
        className={css.line}
        href={helpPath(topic)}
        aria-current={topic === id ? "page" : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          open(topic);
        }}
      >
        <span>{name}</span>
        {more === undefined ? null : (
          <>
            {" "}
            <span className={css.more}>{more}</span>
          </>
        )}
      </a>
    </li>
  );

  return (
    <div className={css.help}>
      <div className={css.bar}>
        <p className={css.barName}>{t("help.title")}</p>
        <BarButton
          icon="back"
          label={t("help.back")}
          disabled={helpStep === 0}
          onClick={() => void navigate(-1)}
        />
        <BarButton
          icon="forward"
          label={t("help.forward")}
          disabled={helpStep >= furthest}
          onClick={() => void navigate(1)}
        />
        <BarButton icon="print" label={t("help.print")} onClick={printTopic} />
        <BarButton
          icon="close"
          label={own ? t("help.close") : t("help.close_and_go_back")}
          onClick={() => {
            if (own) window.close();
            else void navigate(helpFrom);
          }}
        />
      </div>
      <div className={css.columns}>
        <div className={css.side}>
          <TextInput label={t("help.search")} value={text} onChange={setText} maxLength={200} />
          <div className={css.tabs} role="group" aria-label={t("help.show")}>
            {(["contents", "index"] as const).map((which) => (
              <button
                key={which}
                type="button"
                className={css.tab}
                aria-pressed={list === which && !searching}
                onClick={() => {
                  setList(which);
                  setText("");
                }}
              >
                {which === "contents" ? t("help.contents") : t("help.index")}
              </button>
            ))}
          </div>
          <div className={css.lists} ref={lists}>
            {searching ? (
              <>
                <p className={styles.meta} role="status">
                  {t("help.n_topics", { count: hits.length })}
                </p>
                <ul lang="en">
                  {hits
                    .slice(0, 60)
                    .map((h) =>
                      line(h.topic.id, h.topic.title, `${shortTitle(h.guide)}: ${h.around}`),
                    )}
                </ul>
              </>
            ) : list === "index" ? (
              <ul lang="en">
                {index.map((s) =>
                  line(s.topic.id, s.name, shortTitle(s.guide), `${s.name} ${s.topic.id}`),
                )}
              </ul>
            ) : (
              guides.map((g) => (
                <details key={`${g.id} ${String(g === found?.guide)}`} open={g === found?.guide}>
                  <summary lang="en">{shortTitle(g)}</summary>
                  <ul lang="en">{g.topics.map((x) => line(x.id, x.title))}</ul>
                </details>
              ))
            )}
          </div>
        </div>
        <div className={css.reading}>
          {named === undefined ? (
            <Note tone="amber" alert>
              {t("help.no_such_topic")}
            </Note>
          ) : null}
          {found === undefined ? null : (
            <TopicView
              found={found}
              guides={guides}
              places={own ? [] : props.places}
              manager={props.manager}
              pathname={pathname}
              heading={heading}
              onTopic={open}
            />
          )}
        </div>
      </div>
      {own ? null : (
        <div className={css.foot}>
          <TextLink href="/tickets/new">{t("tickets.report")}</TextLink>
          {props.manager ? (
            <TextLink href="/settings/updates">{t("help.whats_new")}</TextLink>
          ) : null}
          <p className={styles.meta}>
            {t("help.about")}{" "}
            <a
              href="https://github.com/hirejohndougan-art/Oculus"
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("help.project")}
            </a>
          </p>
        </div>
      )}
    </div>
  );
}
