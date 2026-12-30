/**
 * Help with the page being used (S-3320), beside it: the page's own topic,
 * which changes as the person goes to another page, with links to others, a
 * window of its own, printing, and the way to the full help. The page stays
 * usable all the while; Escape inside it closes it.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { findTopic } from "./guides";
import { GENERAL, firstStep, helpPath, topicFor } from "./places";
import { BarButton, TopicView, printTopic, type HelpPlace } from "./TopicView";
import { HELP_WINDOW } from "./window";
import { useGuides } from "./useGuides";
import css from "./help.module.css";

export default function HelpPanel(props: {
  readonly manager: boolean;
  readonly places: readonly HelpPlace[];
  readonly onClose: () => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const { guides, failed } = useGuides(props.manager);
  const own = topicFor(pathname, props.manager);
  // Read since this page opened; another page starts again from its own topic.
  const [read, setRead] = useState({ own, trail: [own], at: 0 });
  const now = read.own === own ? read : { own, trail: [own], at: 0 };
  const id = now.trail[now.at] ?? own;
  const found =
    guides === undefined ? undefined : (findTopic(guides, id) ?? findTopic(guides, GENERAL));
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  const ready = found !== undefined;
  // Read out as it opens; later pages change it without taking the focus.
  useEffect(() => {
    if (!ready || focused.current) return;
    focused.current = true;
    heading.current?.focus();
  }, [ready]);
  useEffect(() => {
    if (body.current !== null) body.current.scrollTop = 0;
  }, [id]);
  const step = (at: number) => () => {
    setRead({ ...now, at });
    heading.current?.focus();
  };
  return (
    <aside
      className={css.panel}
      aria-label={t("help.this_page_title")}
      onKeyDown={(e) => {
        if (e.key === "Escape") props.onClose();
      }}
    >
      <div className={css.bar}>
        <p className={css.barName}>{t("help.this_page_title")}</p>
        <BarButton
          icon="back"
          label={t("help.back")}
          onClick={step(now.at - 1)}
          disabled={now.at === 0}
        />
        <BarButton
          icon="forward"
          label={t("help.forward")}
          onClick={step(now.at + 1)}
          disabled={now.at >= now.trail.length - 1}
        />
        <BarButton icon="print" label={t("help.print")} onClick={printTopic} />
        <BarButton
          icon="window"
          label={t("help.own_window")}
          onClick={() => {
            // A window that the browser refuses leaves the panel as it is.
            if (window.open(helpPath(id), HELP_WINDOW, "popup,width=960,height=800") !== null)
              props.onClose();
          }}
        />
        <BarButton icon="close" label={t("help.close")} onClick={props.onClose} />
      </div>
      <div className={css.scroll} ref={body}>
        {failed ? (
          <Note tone="amber" alert>
            {t("help.not_loaded")}
          </Note>
        ) : guides === undefined || found === undefined ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <TopicView
            found={found}
            guides={guides}
            places={props.places}
            manager={props.manager}
            pathname={pathname}
            heading={heading}
            onTopic={(topic) => {
              const trail = [...now.trail.slice(0, now.at + 1), topic];
              setRead({ own, trail, at: trail.length - 1 });
              heading.current?.focus();
            }}
          />
        )}
      </div>
      <div className={css.foot}>
        <Button
          variant="secondary"
          onPress={() => {
            void navigate(helpPath(id), { state: firstStep(location) });
          }}
        >
          {t("help.full")}
        </Button>
      </div>
    </aside>
  );
}
