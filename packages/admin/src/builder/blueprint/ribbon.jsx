/**
 * Ribbon toolbar: a title bar with quick-access commands, then a row of tabs.
 * Hovering a tab drops its commands down over the canvas; they hide again when
 * the mouse leaves. A pin keeps the commands open above the canvas instead.
 *
 * App builds the tabs as plain data, so this file only lays them out:
 *   tab   { id, label, contextual, groups: [ group ] }
 *   group { label, items: [ item ] }
 *   item  { label, icon, big, run | href, newTab, disabled, active, tip, badge, hidden }
 */
import { wp } from "./wp";
const { useState, useEffect, useRef } = wp.element;
const { __ } = wp.i18n;

const HOVER_OPEN_MS = 110;
const HOVER_CLOSE_MS = 280;
const PIN_KEY = "bpb-ribbon-pinned";

/* Stroke icons drawn on a 24px grid. Kept here so the ribbon has every glyph it needs. */
export const RIBBON_ICONS = {
  logo: "M3 3h18v18H3zM3 9h18M9 9v12M15 15h6",
  undo: "M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11",
  redo: "M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13",
  save: "M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7",
  brush: "M18 3l3 3-9 9-3-3zM9 12l-4 4a2 2 0 102.8 2.8L12 15",
  copy: "M8 8h12v12H8zM4 16V4h12",
  paste: "M9 4h6v3H9zM7 5H5v16h14V5h-2",
  dup: "M8 8h12v12H8zM4 16V4h12M14 11v6M11 14h6",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  plus: "M12 5v14M5 12h14",
  section: "M3 5h18v6H3zM3 15h18v4H3z",
  folder: "M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z",
  sparkle:
    "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  web: "M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4",
  check: "M5 13l4 4L19 7",
  upload: "M12 16V4M7 9l5-5 5 5M4 20h16",
  desktop: "M3 4h18v12H3zM8 20h8M12 16v4",
  laptop: "M4 5h16v10H4zM2 19h20",
  tablet: "M6 3h12v18H6zM11 18h2",
  tablet_extra: "M3 6h18v12H3zM18 11v2",
  mobile: "M8 2h8v20H8zM11 19h2",
  mobile_extra: "M2 8h20v8H2zM19 11v2",
  widescreen: "M2 4h20v13H2zM8 21h8M12 17v4",
  dashed: "M4 8V4h4M10 4h4M16 4h4v4M20 10v4M20 16v4h-4M14 20h-4M8 20H4v-4M4 14v-4",
  wire: "M3 3h18v18H3zM3 9h18M9 9v12",
  tree: "M4 5h6M4 5v14h6M4 12h6M14 5h6M14 12h6M14 19h6",
  moon: "M20 14A8 8 0 0110 4a8 8 0 1010 10z",
  panel: "M3 4h18v16H3zM9 4v16",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  users: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.5a4 4 0 010 7M18 14a6 6 0 014 7",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  lock: "M7 11V8a5 5 0 0110 0v3M6 11h12a1 1 0 011 1v7a1 1 0 01-1 1H6a1 1 0 01-1-1v-7a1 1 0 011-1zM12 15v2",
  clock: "M12 7v5l3 2M3 12a9 9 0 109-9 9 9 0 00-7 3.3M3 4v4h4",
  note: "M5 4h14v11l-5 5H5zM14 20v-5h5",
  a11y: "M12 5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM5 8l7 2 7-2M12 10v5l-3 6M12 15l3 6",
  gauge: "M4 17a8 8 0 1116 0M12 17l4-6",
  page: "M6 3h8l4 4v14H6zM14 3v4h4",
  gear: "M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M13 6l-2 12",
  filter: "M4 5h16l-6 7v6l-4 2v-8z",
  bookmark: "M6 3h12v18l-6-4-6 4z",
  component: "M12 2l4 4-4 4-4-4zM6 8l4 4-4 4-4-4zM18 8l4 4-4 4-4-4zM12 14l4 4-4 4-4-4z",
  layout: "M3 3h18v18H3zM3 8h18M3 16h18",
  palette:
    "M12 3a9 9 0 100 18c1 0 1.5-.8 1.5-1.5 0-1.5 1-2.5 2.5-2.5H18a3 3 0 003-3 9 9 0 00-9-9zM7.5 11.5h.01M10 7.5h.01M15 7.5h.01",
  fonts: "M3 19l5-14 5 14M5 14h6M15 19v-6a2.5 2.5 0 015 0v6M15 16h5",
  type: "M5 5h14M12 5v14M9 19h6",
  width: "M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4",
  breakpoints: "M2 5h13v10H2zM18 8h4v11h-4zM6 19h5",
  contrast: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 3v18",
  classes: "M10 4l-2 16M16 4l-2 16M5 9h15M4 15h15",
  vars: "M8 4H7a2 2 0 00-2 2v4l-2 2 2 2v4a2 2 0 002 2h1M16 4h1a2 2 0 012 2v4l2 2-2 2v4a2 2 0 01-2 2h-1",
  book: "M4 4h7a3 3 0 013 3v13a2 2 0 00-2-2H4zM20 4h-5a3 3 0 00-3 3v13a2 2 0 012-2h6z",
  backup: "M12 7v5l3 2M4 4v5h5M5 13a8 8 0 102-6.5",
  download: "M12 4v12M7 11l5 5 5-5M4 20h16",
  sliders: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5",
  mail: "M3 5h18v14H3zM3 6l9 7 9-7",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  plug: "M9 3v5M15 3v5M6 8h12v4a6 6 0 01-12 0zM12 18v3",
  blocks: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  wrench: "M14 6a4 4 0 00-5 5l-6 6 3 3 6-6a4 4 0 005-5l-3 3-3-3z",
  image: "M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15 9h.01",
  star: "M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z",
  exit: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  wp: "M12 3a9 9 0 100 18 9 9 0 000-18zM5 8l4 11 3-8 3 8 4-11",
  list: "M4 6h16M4 12h16M4 18h16",
  info: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7.5h.01",
  back: "M15 6l-6 6 6 6",
  pin: "M9 4h6l-1 6 4 4H6l4-4zM12 14v7",
  chevron: "M6 9l6 6 6-6",
  close: "M6 6l12 12M18 6L6 18",
};

export function RIcon({ name, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={size > 20 ? 1.6 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={RIBBON_ICONS[name] || RIBBON_ICONS.info} />
    </svg>
  );
}

function prefGet(key, def) {
  try {
    const v = window.localStorage.getItem(key);
    return null === v ? def : v;
  } catch (e) {
    return def;
  }
}
function prefSet(key, v) {
  try {
    window.localStorage.setItem(key, v);
  } catch (e) {}
}

/** One command button. `big` buttons stand alone; small ones stack three to a column. */
function Cmd({ item, big, after }) {
  const cls =
    "bpb-rb-cmd " +
    (big ? "bpb-rb-cmd--big" : "bpb-rb-cmd--small") +
    (item.active ? " is-active" : "");
  const inner = (
    <>
      <span className="bpb-rb-cmd__icon">
        <RIcon name={item.icon} size={big ? 26 : 16} />
        {item.badge ? (
          <span className="bpb-rb-badge" aria-hidden="true">
            {item.badge}
          </span>
        ) : null}
      </span>
      <span className="bpb-rb-cmd__label">{item.label}</span>
      {item.newTab && (
        <span className="bpb-rb-cmd__ext">
          <RIcon name="external" size={10} />
        </span>
      )}
    </>
  );
  const tip = item.tip || item.label;
  if (item.href) {
    return (
      <a
        className={cls}
        href={item.href}
        target={item.newTab ? "_blank" : undefined}
        rel={item.newTab ? "noopener noreferrer" : undefined}
        title={tip}
        onClick={after}
      >
        {inner}
        {item.newTab && (
          <span className="screen-reader-text">
            {__("(opens in a new tab)", "blueprint-builder")}
          </span>
        )}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      title={tip}
      disabled={item.disabled}
      aria-pressed={undefined === item.active ? undefined : !!item.active}
      onClick={() => {
        if (after) {
          after();
        }
        if (item.run) {
          item.run();
        }
      }}
    >
      {inner}
    </button>
  );
}

/** Lays a group's items out: big buttons alone, runs of small ones in columns of three. */
function Group({ group, after }) {
  const items = group.items.filter((i) => i && !i.hidden);
  if (!items.length) {
    return null;
  }
  const blocks = [];
  let run = [];
  const flush = () => {
    for (let i = 0; i < run.length; i += 3) {
      blocks.push({ small: run.slice(i, i + 3) });
    }
    run = [];
  };
  items.forEach((it) => {
    if (it.big) {
      flush();
      blocks.push({ big: it });
    } else {
      run.push(it);
    }
  });
  flush();
  return (
    <div className="bpb-rb-group" role="group" aria-label={group.label}>
      <div className="bpb-rb-group__body">
        {blocks.map((b, i) =>
          b.big ? (
            <Cmd key={i} item={b.big} big after={after} />
          ) : (
            <div key={i} className="bpb-rb-stack">
              {b.small.map((it, j) => (
                <Cmd key={j} item={it} after={after} />
              ))}
            </div>
          ),
        )}
      </div>
      <div className="bpb-rb-group__label">{group.label}</div>
    </div>
  );
}

/**
 * The Blueprint menu: a full-window view in the spirit of Office's File menu.
 * `items` = [ { label, icon, run | href, newTab, divider, hidden } ], `info` = rows, `actions` = buttons.
 */
function Backstage({ onClose, items, info, actions, title }) {
  const closeRef = useRef(null);
  useEffect(() => {
    if (closeRef.current) {
      closeRef.current.focus();
    }
    const k = (e) => "Escape" === e.key && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <div
      className="bpb-rb-backstage"
      role="dialog"
      aria-modal="true"
      aria-label={__("Oculus menu", "blueprint-builder")}
    >
      <nav className="bpb-rb-backstage__nav">
        <button ref={closeRef} type="button" className="bpb-rb-backstage__back" onClick={onClose}>
          <RIcon name="back" />
          {__("Back to editing", "blueprint-builder")}
        </button>
        {items
          .filter((i) => !i.hidden)
          .map((it, i) => {
            if (it.divider) {
              return <span key={i} className="bpb-rb-backstage__sep" />;
            }
            const inner = (
              <>
                <RIcon name={it.icon} />
                {it.label}
              </>
            );
            return it.href ? (
              <a
                key={i}
                className="bpb-rb-backstage__item"
                href={it.href}
                target={it.newTab ? "_blank" : undefined}
                rel={it.newTab ? "noopener noreferrer" : undefined}
                onClick={() => it.newTab && onClose()}
              >
                {inner}
              </a>
            ) : (
              <button
                key={i}
                type="button"
                className="bpb-rb-backstage__item"
                onClick={() => {
                  onClose();
                  it.run();
                }}
              >
                {inner}
              </button>
            );
          })}
      </nav>
      <div className="bpb-rb-backstage__main">
        <h1>{title}</h1>
        <div className="bpb-rb-backstage__cols">
          <dl className="bpb-rb-backstage__info">
            {info.map((r) => (
              <div key={r[0]}>
                <dt>{r[0]}</dt>
                <dd>{r[1]}</dd>
              </div>
            ))}
          </dl>
          <div className="bpb-rb-backstage__actions">
            {actions
              .filter((a) => !a.hidden)
              .map((a, i) => (
                <button
                  key={i}
                  type="button"
                  className={"bpb-btn " + (a.primary ? "bpb-btn--primary" : "bpb-btn--secondary")}
                  disabled={a.disabled}
                  onClick={() => {
                    onClose();
                    a.run();
                  }}
                >
                  {a.label}
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Ribbon(props) {
  const { tabs, devices, title, kind, dirty, rendering, quick, onSearch, right, backstage } = props;
  const visibleTabs = tabs.filter((t) => !t.hidden);
  const [pinned, setPinned] = useState(() => "1" === prefGet(PIN_KEY, "0"));
  const [tab, setTab] = useState(pinned ? (visibleTabs[0] || {}).id : null);
  const [stage, setStage] = useState(false);
  const timer = useRef(0);
  const wrap = useRef(null);

  const cancel = () => window.clearTimeout(timer.current);
  const later = (fn, ms) => {
    cancel();
    timer.current = window.setTimeout(fn, ms);
  };
  // While unpinned, the drop-down closes when the mouse leaves the tabs and the drop-down.
  const leave = () => !pinned && later(() => setTab(null), HOVER_CLOSE_MS);
  // Oculus: a click on a tab the pointer just opened keeps it open; the next one closes it.
  const byHover = useRef(null);
  const hoverTab = (id) =>
    later(
      () => {
        byHover.current = id;
        setTab(id);
      },
      tab ? 0 : HOVER_OPEN_MS,
    );
  const clickTab = (id) => {
    cancel();
    const opened = byHover.current;
    byHover.current = null;
    if (tab === id && opened === id) {
      return;
    }
    setTab(pinned || tab !== id ? id : null);
  };
  const afterCommand = () => {
    if (!pinned) {
      cancel();
      setTab(null);
    }
  };
  const togglePin = () => {
    const next = !pinned;
    setPinned(next);
    prefSet(PIN_KEY, next ? "1" : "0");
    setTab(next ? tab || (visibleTabs[0] || {}).id : null);
  };

  useEffect(() => {
    // Escape or a click outside closes an open drop-down.
    const k = (e) => "Escape" === e.key && !pinned && setTab(null);
    const down = (e) => !pinned && wrap.current && !wrap.current.contains(e.target) && setTab(null);
    window.addEventListener("keydown", k);
    window.addEventListener("mousedown", down);
    return () => {
      window.removeEventListener("keydown", k);
      window.removeEventListener("mousedown", down);
      cancel();
    };
  }, [pinned]);

  const current = visibleTabs.find((t) => t.id === tab);

  return (
    <header className={"bpb-ribbon" + (pinned ? " is-pinned" : "")}>
      <div className="bpb-rb-titlebar">
        <div className="bpb-rb-titlebar__left">
          <button
            type="button"
            className="bpb-rb-logo"
            onClick={() => setStage(true)}
            aria-haspopup="dialog"
            title={__("Oculus menu", "blueprint-builder")}
            aria-label={__("Oculus menu", "blueprint-builder")}
          >
            <RIcon name="logo" size={20} />
          </button>
          <div
            className="bpb-rb-quick"
            role="group"
            aria-label={__("Quick access", "blueprint-builder")}
          >
            {quick
              .filter((q) => !q.hidden)
              .map((q, i) => (
                <button
                  key={i}
                  type="button"
                  className="bpb-rb-qbtn"
                  onClick={q.run}
                  disabled={q.disabled}
                  title={q.tip || q.label}
                  aria-label={q.tip || q.label}
                >
                  <RIcon name={q.icon} size={17} />
                </button>
              ))}
          </div>
          <div className="bpb-rb-doc">
            <span className="bpb-rb-doc__kind">{kind}</span>
            <span className="bpb-rb-doc__title">
              {title}
              {dirty ? (
                <span className="bpb-rb-dirty" title={__("Unsaved changes", "blueprint-builder")}>
                  {" "}
                  •
                </span>
              ) : null}
            </span>
          </div>
        </div>
        <button type="button" className="bpb-rb-search" onClick={onSearch}>
          <RIcon name="search" size={15} />
          <span>{__("Search settings and commands", "blueprint-builder")}</span>
          <kbd>Ctrl+K</kbd>
        </button>
        <div className="bpb-rb-titlebar__right">
          {rendering && (
            <span
              className="bpb-spinner"
              aria-label={__("Updating preview", "blueprint-builder")}
            />
          )}
          {right}
        </div>
      </div>

      <div className="bpb-rb-chrome" ref={wrap} onMouseLeave={leave} onMouseEnter={cancel}>
        <div
          className="bpb-rb-tabs"
          role="tablist"
          aria-label={__("Toolbar tabs", "blueprint-builder")}
        >
          <button
            type="button"
            className="bpb-rb-tab bpb-rb-tab--file"
            onClick={() => setStage(true)}
            aria-haspopup="dialog"
          >
            Oculus
          </button>
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={"bpb-rb-tab-" + t.id}
              aria-selected={tab === t.id}
              aria-controls="bpb-rb-panel"
              className={
                "bpb-rb-tab" +
                (tab === t.id ? " is-active" : "") +
                (t.contextual ? " is-contextual" : "")
              }
              onMouseEnter={() => hoverTab(t.id)}
              onClick={() => clickTab(t.id)}
              onFocus={() => pinned && setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
          <span className="bpb-rb-tabs__fill" />
          <button
            type="button"
            className={"bpb-rb-pin" + (pinned ? " is-active" : "")}
            onClick={togglePin}
            aria-pressed={pinned}
            title={
              pinned
                ? __("Unpin: show commands only when hovering a tab", "blueprint-builder")
                : __("Pin the commands open", "blueprint-builder")
            }
            aria-label={__("Pin the toolbar open", "blueprint-builder")}
          >
            <RIcon name="pin" size={15} />
          </button>
          <div
            className="bpb-rb-devices"
            role="group"
            aria-label={__("Preview device", "blueprint-builder")}
          >
            {devices.map((d) => (
              <button
                key={d.id}
                type="button"
                className={"bpb-rb-device" + (d.active ? " is-active" : "")}
                aria-pressed={d.active}
                onClick={d.run}
                title={d.label}
              >
                <RIcon name={RIBBON_ICONS[d.id] ? d.id : "desktop"} size={16} />
                <span>{d.short || d.label}</span>
              </button>
            ))}
          </div>
        </div>
        {current && (
          <div
            id="bpb-rb-panel"
            className="bpb-rb-panel"
            role="tabpanel"
            aria-labelledby={"bpb-rb-tab-" + current.id}
          >
            {current.groups.map((g, i) => (
              <Group key={current.id + i} group={g} after={afterCommand} />
            ))}
          </div>
        )}
      </div>

      {stage && <Backstage {...backstage} onClose={() => setStage(false)} />}
    </header>
  );
}
