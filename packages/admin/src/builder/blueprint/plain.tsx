/**
 * The builder's screen (S-2970, laid out anew by S-3240; John, 2026-12-29:
 * "put a bar across the top and put the pages, elements, buttons all on the
 * left, tabbing through them"), after the mockup he approved: the bar, the
 * tabs under it, one panel on the left for whichever is open or for the part
 * that was clicked, and the page. It opens on the elements. Everything else
 * the editor has is under "More tools".
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import "../words";
import { t } from "../../i18n";
import { HEADER_COLORS } from "../../sitedesign/headerColors";
import type { Plain, PlainPage } from "./adapter/plain";
import {
  colorOf,
  columnName,
  heightOf,
  pictureUrlOf,
  rowOf,
  showsIn,
  SHOWS,
  type HeightName,
  type Shows,
} from "./plain-header";
import { pieceIn, shownGroups, type Element, type Tile } from "./plain-elements";
import type { El } from "./plain-parts";

declare global {
  interface Window {
    /** What is being dragged onto the page, which the canvas reads. */
    BPB_DRAG?: { readonly kind: "new"; readonly type: string } | null;
  }
}

const PATHS = {
  back: "M15 5l-7 7 7 7",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3",
  redo: "M15 14l5-5-5-5M20 9H9a5 5 0 000 10h3",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  copy: "M8 8h12v12H8zM16 8V4H4v12h4",
  plus: "M12 5v14M5 12h14",
  on: "M9 5l7 7-7 7",
} as const;
const Drawn = ({ name }: { readonly name: keyof typeof PATHS }) => (
  <svg
    aria-hidden="true"
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d={PATHS[name]} />
  </svg>
);

interface Press {
  readonly label: string;
  readonly run: () => void;
  readonly disabled?: boolean;
}
/** A button that is a drawing, named for whoever can't see it. */
const Small = (props: Press & { readonly icon: keyof typeof PATHS }) => (
  <button
    type="button"
    className="pl-small"
    aria-label={props.label}
    title={props.label}
    disabled={props.disabled}
    onClick={props.run}
  >
    <Drawn name={props.icon} />
  </button>
);

const SCREENS = {
  desktop: "builder.plain.computer",
  tablet: "builder.plain.tablet",
  mobile: "builder.plain.phone",
} as const;

/* ---------------- the bar ---------------- */

export function PlainBar(props: {
  readonly plain: Plain;
  /** What the exhibit or the site is called now. */
  readonly name: string;
  readonly go: (href: string) => void;
  readonly saved: ReactNode;
  /** Save draft and Publish. */
  readonly buttons: ReactNode;
  readonly undo: Press;
  readonly redo: Press;
  readonly device: string;
  readonly setDevice: (device: string) => void;
  readonly visitor: boolean;
  readonly setVisitor: (on: boolean) => void;
}) {
  const { plain, visitor } = props;
  return (
    <header className="pl-bar" aria-label={t("builder.plain.bar")}>
      <div className="pl-bar__side">
        <Goes className="pl-leave" href={plain.leave} go={props.go}>
          <Drawn name="back" />
          {plain.leaveTo}
        </Goes>
        <strong className="pl-name">{props.name}</strong>
        <span className="pl-saved">{props.saved}</span>
      </div>
      <div className="pl-bar__side">
        {visitor ? (
          <Screens device={props.device} setDevice={props.setDevice} />
        ) : (
          <>
            <Small icon="undo" {...props.undo} />
            <Small icon="redo" {...props.redo} />
          </>
        )}
        <button
          type="button"
          className="pl-white"
          aria-pressed={visitor}
          onClick={() => {
            props.setVisitor(!visitor);
          }}
        >
          {t(visitor ? "builder.plain.back" : "builder.plain.visitor")}
        </button>
        {props.buttons}
      </div>
    </header>
  );
}

/** The page as wide as on a computer, a tablet or a phone. */
export function Screens(props: {
  readonly device: string;
  readonly setDevice: (device: string) => void;
}) {
  return (
    <div className="pl-screens" role="group" aria-label={t("builder.plain.screens")}>
      {Object.entries(SCREENS).map(([device, words]) => (
        <button
          key={device}
          type="button"
          aria-pressed={props.device === device}
          onClick={() => {
            props.setDevice(device);
          }}
        >
          {t(words)}
        </button>
      ))}
    </div>
  );
}

/* ---------------- the tabs under it ---------------- */

export const TABS = ["elements", "pages", "look", "details"] as const;
export type PlainTab = (typeof TABS)[number];

/** What is worked on, across the top; each opens on the left (John, 2026-12-29). */
export function PlainTabs(props: {
  /** The one open; undefined while a part of the page is being changed. */
  readonly tab: PlainTab | undefined;
  readonly open: (tab: PlainTab) => void;
  /** An exhibit has details; the site's own pages have none. */
  readonly details: boolean;
}) {
  return (
    <nav className="pl-tabs" aria-label={t("builder.plain.tabs")}>
      {TABS.filter((tab) => tab !== "details" || props.details).map((tab) => (
        <button
          key={tab}
          type="button"
          aria-current={props.tab === tab ? "true" : undefined}
          onClick={() => {
            props.open(tab);
          }}
        >
          {t(`builder.plain.tab.${tab}`)}
        </button>
      ))}
    </nav>
  );
}

/** A line that opens something, with what it is for. */
export function Opens(props: {
  readonly title: string;
  readonly what?: string;
  readonly run: () => void;
}) {
  return (
    <button type="button" className="pl-opens" onClick={props.run}>
      <span>
        <strong>{props.title}</strong>
        {props.what === undefined ? null : <span>{props.what}</span>}
      </span>
      <Drawn name="on" />
    </button>
  );
}

/* ---------------- everything that can be added ---------------- */

export function PlainElements(props: {
  /** What can go here. */
  readonly elements: readonly Element[];
  /** A header or footer is open: only single elements go in it. */
  readonly inPart: boolean;
  readonly add: (tile: Tile) => void;
  readonly icon: (name: string) => ReactNode;
}) {
  const [words, setWords] = useState("");
  const find = useId();
  const groups = shownGroups(
    props.elements,
    (add) => t(`builder.plain.add.${add}`),
    words,
    props.inPart,
  )
    .map((group) => ({
      ...group,
      tiles: group.tiles.filter(
        ({ tile }) => !props.inPart || !["photo_words", "sources"].includes(pieceIn(tile) ?? ""),
      ),
    }))
    .filter((group) => group.tiles.length > 0);
  return (
    <div className="pl-elements">
      <label className="screen-reader-text" htmlFor={find}>
        {t("builder.plain.el_find")}
      </label>
      <input
        id={find}
        type="search"
        placeholder={t("builder.plain.el_find_as")}
        value={words}
        onChange={(event) => {
          setWords(event.target.value);
        }}
      />
      {groups.map((group) => (
        <section key={group.id} aria-label={t(`builder.plain.group.${group.id}`)}>
          <h2>{t(`builder.plain.group.${group.id}`)}</h2>
          <ul>
            {group.tiles.map(({ tile, title, icon }) => (
              <li key={tile}>
                <button
                  type="button"
                  draggable
                  onDragStart={(event) => {
                    window.BPB_DRAG = { kind: "new", type: tile };
                    event.dataTransfer.setData("text/plain", `bpb:${tile}`);
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  onDragEnd={() => {
                    window.BPB_DRAG = null;
                  }}
                  onClick={() => {
                    props.add(tile);
                  }}
                >
                  {props.icon(icon)}
                  <span>{title}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {groups.length === 0 ? <p role="status">{t("builder.plain.el_none")}</p> : null}
    </div>
  );
}

/** Every other tool there is, in its groups. */
export function PlainTools(props: {
  readonly groups: readonly {
    readonly label: string;
    readonly items: readonly {
      readonly label: string;
      readonly run?: () => void;
      readonly href?: string;
      readonly disabled?: boolean;
      readonly active?: boolean;
      readonly hidden?: boolean;
    }[];
  }[];
}) {
  return (
    <div className="pl-tools">
      {props.groups.map((group, i) => {
        const items = group.items.filter((item) => item.hidden !== true);
        return items.length === 0 ? null : (
          <section key={i} aria-label={group.label}>
            <h2>{group.label}</h2>
            {items.map((item, n) =>
              item.href === undefined ? (
                <button
                  key={n}
                  type="button"
                  className="pl-line"
                  disabled={item.disabled}
                  aria-pressed={item.active}
                  onClick={item.run}
                >
                  {item.label}
                </button>
              ) : (
                <a key={n} className="pl-line" href={item.href}>
                  {item.label}
                </a>
              ),
            )}
          </section>
        );
      })}
    </div>
  );
}

/** A link out of this builder: what waits here is saved first. */
function Goes(props: {
  readonly href: string;
  readonly go: (href: string) => void;
  readonly className?: string;
  readonly here?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <a
      className={props.className}
      href={props.href}
      aria-current={props.here === true ? "page" : undefined}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        if (props.here !== true) props.go(props.href);
      }}
    >
      {props.children}
    </a>
  );
}

/* ---------------- the pages ---------------- */

export function PlainPages(props: {
  readonly plain: Plain;
  readonly go: (href: string) => void;
  readonly say: (error: unknown) => void;
}) {
  const { plain, go } = props;
  const { move } = plain;
  const [title, setTitle] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState(plain.pages);
  const [held, setHeld] = useState<string>();
  const field = useId();
  /** The opening page is always first; `to` counts from there. */
  const put = (id: string, to: number) => {
    const from = pages.findIndex((p) => p.id === id);
    const page = pages[from];
    if (move === undefined || busy || page === undefined || from === 0) return;
    if (to < 1 || to >= pages.length || to === from) return;
    const was = pages;
    setPages(pages.toSpliced(from, 1).toSpliced(to, 0, page));
    setBusy(true);
    move(id, to - 1).then(
      () => {
        setBusy(false);
      },
      (error: unknown) => {
        setPages(was);
        setBusy(false);
        props.say(error);
      },
    );
  };
  return (
    <nav className="pl-places" aria-label={t("builder.plain.pages")}>
      <ul>
        {pages.map((place, i) => (
          <li
            key={place.id}
            draggable={move !== undefined && i > 0}
            data-held={held === place.id ? "" : undefined}
            onDragStart={(event) => {
              event.dataTransfer.setData("text/plain", place.name);
              event.dataTransfer.effectAllowed = "move";
              setHeld(place.id);
            }}
            onDragOver={(event) => {
              if (held !== undefined && i > 0) event.preventDefault();
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (held !== undefined) put(held, i);
            }}
            onDragEnd={() => {
              setHeld(undefined);
            }}
          >
            <Goes href={place.href} go={go} here={place.here}>
              {place.name}
            </Goes>
            {move === undefined || i === 0 ? null : (
              <>
                <Small
                  icon="up"
                  label={t("builder.plain.page_up", { name: place.name })}
                  disabled={i === 1 || busy}
                  run={() => {
                    put(place.id, i - 1);
                  }}
                />
                <Small
                  icon="down"
                  label={t("builder.plain.page_down", { name: place.name })}
                  disabled={i === pages.length - 1 || busy}
                  run={() => {
                    put(place.id, i + 1);
                  }}
                />
              </>
            )}
          </li>
        ))}
      </ul>
      {plain.all === undefined ? null : (
        <Goes className="pl-all" href={plain.all} go={go}>
          {t("builder.plain.all_pages")}
        </Goes>
      )}
      {title === undefined ? (
        <button
          type="button"
          className="pl-line"
          onClick={() => {
            setTitle("");
          }}
        >
          <Drawn name="plus" />
          {t("builder.plain.add_page")}
        </button>
      ) : (
        <form
          className="pl-new"
          onSubmit={(event) => {
            event.preventDefault();
            const words = title.trim();
            if (words === "" || busy) return;
            setBusy(true);
            plain.addPage(words).then(go, (error: unknown) => {
              setBusy(false);
              props.say(error);
            });
          }}
        >
          <label htmlFor={field}>{t("builder.plain.page_name")}</label>
          <input
            id={field}
            autoFocus
            value={title}
            maxLength={200}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
          <button type="submit" className="pl-main" disabled={busy || title.trim() === ""}>
            {t("builder.plain.make_page")}
          </button>
          <button
            type="button"
            className="pl-text"
            onClick={() => {
              setTitle(undefined);
            }}
          >
            {t("builder.plain.cancel")}
          </button>
        </form>
      )}
      {move === undefined || pages.length < 3 ? null : (
        <p className="pl-help">{t("builder.plain.order_help")}</p>
      )}
    </nav>
  );
}

/* ---------------- the panel ---------------- */

/** What the part is, and what can be done with it whole. */
export function PlainPart(props: {
  readonly name: string;
  /** The element in it that was clicked, when the part is more than that. */
  readonly inside: string | undefined;
  readonly up: Press;
  readonly down: Press;
  readonly copy: Press;
  readonly remove: Press;
  readonly side: "left" | "right" | undefined;
  readonly turn: () => void;
  /** The picture shown there; "" while none is chosen; undefined where there is no picture. */
  readonly picture: string | undefined;
  readonly change: () => void;
  /** Where the photo is from (S-2750), when the photo isn't what was clicked. */
  readonly source: ReactNode;
  readonly typed: boolean;
}) {
  const { side, picture } = props;
  return (
    <div className="pl-part">
      <h1>{props.name}</h1>
      <div className="pl-row" role="group" aria-label={t("builder.plain.part_tools")}>
        <Small icon="up" {...props.up} />
        <Small icon="down" {...props.down} />
        <Small icon="copy" {...props.copy} />
        <button
          type="button"
          className="pl-line pl-delete"
          disabled={props.remove.disabled}
          onClick={props.remove.run}
        >
          {props.remove.label}
        </button>
      </div>
      {picture === undefined ? null : (
        <div className="pl-row">
          <span className="pl-thumb">{picture === "" ? null : <img src={picture} alt="" />}</span>
          <button type="button" className="pl-line" onClick={props.change}>
            {t(picture === "" ? "builder.plain.choose_photo" : "builder.plain.change_photo")}
          </button>
        </div>
      )}
      {props.source}
      {side === undefined ? null : (
        <Seg
          label={t("builder.plain.side")}
          value={side}
          options={[
            ["left", t("builder.plain.left")],
            ["right", t("builder.plain.right")],
          ]}
          onChange={(next) => {
            if (next !== side) props.turn();
          }}
        />
      )}
      {props.typed ? <p className="pl-help">{t("builder.plain.type_here")}</p> : null}
      {props.inside === undefined ? null : (
        <h2>{t("builder.plain.inside", { name: props.inside })}</h2>
      )}
    </div>
  );
}

function Seg<V extends string>(props: {
  readonly label: string;
  readonly value: V | undefined;
  readonly options: readonly (readonly [V, string])[];
  readonly onChange: (value: V) => void;
}) {
  const label = useId();
  return (
    <div role="group" aria-labelledby={label} className="pl-choice">
      <p id={label}>{props.label}</p>
      <div className="pl-seg">
        {props.options.map(([value, words]) => (
          <button
            key={value}
            type="button"
            aria-pressed={props.value === value}
            onClick={() => {
              props.onChange(value);
            }}
          >
            {words}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The page that is open: its name, and what it is called in the menu. */
export function PlainPageSettings(props: {
  readonly plain: Plain;
  readonly title: string;
  readonly setTitle: (title: string) => void;
  readonly go: (href: string) => void;
  readonly say: (error: unknown) => void;
}) {
  const { plain, title } = props;
  const { menuName, renameInMenu } = plain;
  const [label, setLabel] = useState(menuName ?? "");
  const [kept, setKept] = useState<string>();
  const ids = { title: useId(), menu: useId() };
  return (
    <div className="pl-part pl-this">
      <h2>{t("builder.plain.this_page")}</h2>
      <label htmlFor={ids.title}>{t("builder.plain.title")}</label>
      <input
        id={ids.title}
        value={title}
        maxLength={200}
        onChange={(event) => {
          props.setTitle(event.target.value);
        }}
      />
      {renameInMenu === undefined ? null : (
        <>
          <label htmlFor={ids.menu}>{t("builder.plain.in_menu")}</label>
          <input
            id={ids.menu}
            value={label}
            maxLength={60}
            onChange={(event) => {
              setLabel(event.target.value);
            }}
            onBlur={() => {
              const words = label.trim();
              if (words === "" || words === (kept ?? menuName)) return;
              renameInMenu(words).then(() => {
                setKept(words);
              }, props.say);
            }}
          />
          <p className="pl-help" role="status">
            {kept === undefined ? "" : t("builder.plain.in_menu_saved")}
          </p>
        </>
      )}
      {plain.swap === undefined || plain.find === undefined ? null : (
        <Swap find={plain.find} swap={plain.swap} go={props.go} say={props.say} />
      )}
    </div>
  );
}

/** "Swap in a page you already made" (John, 2026-12-27: "put it in the page settings as an option"). */
function Swap(props: {
  readonly find: (words: string) => Promise<readonly PlainPage[]>;
  readonly swap: (pageId: string) => Promise<string>;
  readonly go: (href: string) => void;
  readonly say: (error: unknown) => void;
}) {
  const { find, say } = props;
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
  const [found, setFound] = useState<readonly PlainPage[]>();
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const ids = { title: useId(), find: useId(), which: useId() };
  useEffect(() => {
    if (!open) return undefined;
    let here = true;
    const timer = setTimeout(() => {
      find(words.trim()).then((pages) => {
        if (!here) return;
        setFound(pages);
        setPicked((was) => (pages.some((p) => p.id === was) ? was : (pages[0]?.id ?? "")));
      }, say);
    }, 250);
    return () => {
      here = false;
      clearTimeout(timer);
    };
  }, [open, words, find, say]);
  return (
    <section className="pl-card" aria-labelledby={ids.title}>
      <h2 id={ids.title}>{t("builder.plain.swap")}</h2>
      <p>{t("builder.plain.swap_what")}</p>
      {open ? (
        <>
          <label htmlFor={ids.find}>{t("builder.plain.swap_find")}</label>
          <input
            id={ids.find}
            type="search"
            value={words}
            onChange={(event) => {
              setWords(event.target.value);
            }}
          />
          {found?.length === 0 ? (
            <p role="status">{t("builder.plain.swap_none")}</p>
          ) : (
            <>
              <label htmlFor={ids.which}>{t("builder.plain.swap_which")}</label>
              <select
                id={ids.which}
                value={picked}
                onChange={(event) => {
                  setPicked(event.target.value);
                }}
              >
                {(found ?? []).map((page) => (
                  <option key={page.id} value={page.id}>
                    {page.name}
                  </option>
                ))}
              </select>
            </>
          )}
          <p className="pl-help">{t("builder.plain.swap_stays")}</p>
          <button
            type="button"
            className="pl-main"
            disabled={picked === "" || busy}
            onClick={() => {
              setBusy(true);
              props.swap(picked).then(props.go, (error: unknown) => {
                setBusy(false);
                say(error);
              });
            }}
          >
            {t("builder.plain.swap_do")}
          </button>
          <button
            type="button"
            className="pl-text"
            onClick={() => {
              setOpen(false);
            }}
          >
            {t("builder.plain.cancel")}
          </button>
        </>
      ) : (
        <button
          type="button"
          className="pl-line"
          onClick={() => {
            setOpen(true);
          }}
        >
          {t("builder.plain.swap_choose")}
        </button>
      )}
    </section>
  );
}

const HEIGHT_WORDS: readonly (readonly [HeightName, "short" | "medium" | "tall"])[] = [
  ["short", "short"],
  ["medium", "medium"],
  ["tall", "tall"],
];

/** The look of a header, with nothing in it clicked. */
export function PlainHeader(props: {
  readonly plain: Plain;
  readonly elements: readonly El[];
  readonly setColor: (color: string | undefined) => void;
  readonly pickPicture: () => void;
  readonly dropPicture: () => void;
  readonly slides: () => void;
  readonly show: (what: Shows, on: boolean) => void;
  readonly setHeight: (height: HeightName) => void;
}) {
  const { elements } = props;
  const { inExhibit } = props.plain;
  const color = colorOf(elements);
  const picture = pictureUrlOf(elements);
  const [rows, setRows] = useState(false);
  const words: Readonly<Record<Shows, string>> = {
    name: t(inExhibit ? "builder.plain.shows_name" : "builder.plain.shows_site"),
    line: t("builder.plain.shows_line"),
    search: t("builder.plain.shows_search"),
  };
  return (
    <div className="pl-part">
      <h1>{t("builder.plain.look_top")}</h1>
      <p className="pl-help">{t("builder.plain.look_edit")}</p>
      <Seg
        label={t("builder.plain.ground")}
        value={picture === "" ? "color" : "picture"}
        options={[
          ["color", t("builder.plain.ground_color")],
          ["picture", t("builder.plain.ground_picture")],
          ["slides", t("builder.plain.ground_slides")],
        ]}
        onChange={(kind) => {
          setRows(false);
          if (kind === "color") props.dropPicture();
          else if (kind === "slides") props.slides();
          else if (elements.length > 1) setRows(true);
          else props.pickPicture();
        }}
      />
      {rows ? <p role="status">{t("builder.plain.ground_rows")}</p> : null}
      {picture === "" ? null : (
        <span className="pl-thumb">
          <img src={picture} alt="" />
        </span>
      )}
      <fieldset className="pl-colors">
        <legend>{t("builder.plain.ground_pick")}</legend>
        <label>
          <input
            type="radio"
            name="pl-color"
            checked={color === undefined}
            onChange={() => {
              props.setColor(undefined);
            }}
          />
          {t("builder.plain.ground_theirs")}
        </label>
        {HEADER_COLORS.map(([hex, name]) => (
          <label key={hex} className="pl-color">
            <input
              type="radio"
              name="pl-color"
              aria-label={t(name)}
              checked={color === hex}
              onChange={() => {
                props.setColor(hex);
              }}
            />
            <svg aria-hidden="true" viewBox="0 0 10 10">
              <rect width="10" height="10" fill={hex} />
            </svg>
          </label>
        ))}
        <label>
          {t("wizard.exhibit.any_color")}
          <input
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(color ?? "") ? color : "#042c53"}
            onChange={(event) => {
              props.setColor(event.target.value.toLowerCase());
            }}
          />
        </label>
      </fieldset>
      <fieldset className="pl-checks">
        <legend>{t("builder.plain.shows")}</legend>
        {SHOWS.map((what) => (
          <label key={what}>
            <input
              type="checkbox"
              checked={showsIn(elements, what)}
              onChange={(event) => {
                props.show(what, event.target.checked);
              }}
            />
            {words[what]}
          </label>
        ))}
      </fieldset>
      <p className="pl-help">
        {t(inExhibit ? "builder.plain.always" : "builder.plain.always_site")}
      </p>
      <Seg
        label={t("builder.plain.height")}
        value={heightOf(elements)}
        options={HEIGHT_WORDS.map(([name, said]) => [name, t(`builder.plain.${said}`)] as const)}
        onChange={props.setHeight}
      />
    </div>
  );
}

/** The look of a footer, with nothing in it clicked. */
export function PlainFooter(props: {
  readonly plain: Plain;
  readonly elements: readonly El[];
  readonly edit: (columnId: string) => void;
  readonly earlier: (columnId: string) => void;
  readonly addColumn: (rowId: string) => void;
  readonly go: (href: string) => void;
}) {
  const { plain, elements } = props;
  const row = rowOf(elements);
  const columns = row?.elements ?? [];
  return (
    <div className="pl-part">
      <h1>{t("builder.plain.look_footer")}</h1>
      {plain.inExhibit ? <p className="pl-note">{t("builder.plain.whole_site")}</p> : null}
      <h2>{t("builder.plain.columns")}</h2>
      <ul className="pl-columns">
        {columns.map((column, i) => {
          const name = columnName(column, i + 1);
          return (
            <li key={column.id}>
              <span>{name}</span>
              <Small
                icon="up"
                label={t("builder.plain.column_up", { name })}
                disabled={i === 0}
                run={() => {
                  props.earlier(column.id);
                }}
              />
              <button
                type="button"
                className="pl-line"
                aria-label={t("builder.plain.edit_name", { name })}
                onClick={() => {
                  props.edit(column.id);
                }}
              >
                {t("builder.plain.edit")}
              </button>
            </li>
          );
        })}
      </ul>
      {row === undefined ? null : (
        <button
          type="button"
          className="pl-line"
          onClick={() => {
            props.addColumn(row.id);
          }}
        >
          <Drawn name="plus" />
          {t("builder.plain.add_column")}
        </button>
      )}
      <p className="pl-help">{t("builder.plain.end_line")}</p>
      <Goes className="pl-line" href={plain.menus} go={props.go}>
        {t("builder.plain.change_menu")}
      </Goes>
    </div>
  );
}
