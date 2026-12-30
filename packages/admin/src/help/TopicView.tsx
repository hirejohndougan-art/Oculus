/**
 * One topic as the help panel and the help screen both show it (S-3320): its
 * guide, name and text, a way to the page it is about, and the topics before
 * and after it in its guide. Printing prints the topic alone.
 */
import type { Ref } from "react";
import { Link } from "react-router";
import { t } from "../i18n";
import { GuideText } from "./GuideText";
import { findTopic, shortTitle, type Found, type Guide } from "./guides";
import { GENERAL, helpPath, topicFor } from "./places";
import css from "./help.module.css";

/** A page the person may open, from the menus. */
export interface HelpPlace {
  readonly to: string;
  readonly label: string;
}

/** Prints the topic, without the screen round it. */
export function printTopic(): void {
  const topic = document.querySelector("[data-help-topic]");
  if (topic === null) return;
  const sheet = topic.cloneNode(true) as HTMLElement;
  sheet.classList.add(css.sheet);
  sheet.setAttribute("aria-hidden", "true");
  document.body.append(sheet);
  const done = () => {
    sheet.remove();
    window.removeEventListener("afterprint", done);
  };
  window.addEventListener("afterprint", done);
  window.print();
}

export function TopicView(props: {
  readonly found: Found;
  readonly guides: readonly Guide[];
  readonly places: readonly HelpPlace[];
  readonly manager: boolean;
  /** The page being helped with, which needs no way to it. */
  readonly pathname: string;
  readonly heading: Ref<HTMLHeadingElement>;
  readonly onTopic: (topic: string) => void;
}) {
  const { found, guides, places, manager, pathname, heading, onTopic } = props;
  const { guide, topic } = found;
  const at = guide.topics.indexOf(topic);
  const near = [guide.topics[at - 1], guide.topics[at + 1]].filter((x) => x !== undefined);
  const place =
    topic.id === GENERAL ? undefined : places.find((p) => topicFor(p.to, manager) === topic.id);
  return (
    // The guides are written in English, whatever language the menus are in.
    <article className={css.topic} data-help-topic="">
      <p className={css.book} lang="en">
        {shortTitle(guide)}
      </p>
      <h2 className={css.title} lang="en" ref={heading} tabIndex={-1}>
        {topic.title}
      </h2>
      <div className={css.text} lang="en">
        <GuideText
          blocks={topic.blocks}
          from={topic.id}
          has={(id) => findTopic(guides, id) !== undefined}
          onTopic={onTopic}
        />
      </div>
      {place === undefined || place.to === pathname ? null : (
        <p className={css.noPrint}>
          <Link className={css.go} to={place.to}>
            {t("help.take_me_to", { page: place.label })}
          </Link>
        </p>
      )}
      {near.length === 0 ? null : (
        <nav className={`${css.near} ${css.noPrint}`} aria-label={t("help.see_also")}>
          <h3 className={css.part}>{t("help.see_also")}</h3>
          <ul>
            {near.map((x) => (
              <li key={x.id}>
                <a
                  href={helpPath(x.id)}
                  lang="en"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    onTopic(x.id);
                  }}
                >
                  {x.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </article>
  );
}

const ICONS = {
  back: "M12 4l-6 6 6 6",
  forward: "M8 4l6 6-6 6",
  print: "M5 8V3h10v5M5 14H3V8h14v6h-2M6 12h8v5H6z",
  window: "M11 3h6v6M17 3l-8 8M14 12v5H3V6h5",
  close: "M5 5l10 10M15 5L5 15",
} as const;

/** One of the help bar's buttons. */
export function BarButton(props: {
  readonly icon: keyof typeof ICONS;
  readonly label: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={css.barButton}
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled ?? false}
      onClick={props.onClick}
    >
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
        <path
          d={ICONS[props.icon]}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
