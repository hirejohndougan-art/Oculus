/**
 * The page, header and footer builders laid out plainly (S-2970; John,
 * 2026-12-27: "the backend is confusing"), after the mockups he approved:
 * one bar, the other pages on the left, the page, and one panel on the right
 * for whatever was clicked. Everything the full editor has is one button
 * away, "All tools", and nothing is saved differently.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "../words";
import { t } from "../../i18n";
import { HEADER_COLORS } from "../../sitedesign/headerColors";
import type { Plain, PlainPage, PlainPlace } from "./adapter/plain";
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
import { ADDS, type Add, type El } from "./plain-parts";

const PATHS = {
  back: "M15 5l-7 7 7 7",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3",
  redo: "M15 14l5-5-5-5M20 9H9a5 5 0 000 10h3",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  copy: "M8 8h12v12H8zM16 8V4H4v12h4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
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
  readonly go: (href: string) => void;
  readonly saved: ReactNode;
  /** Save draft and Publish, as the full editor has them. */
  readonly buttons: ReactNode;
  readonly undo: Press;
  readonly redo: Press;
  readonly device: string;
  readonly setDevice: (device: string) => void;
  readonly visitor: boolean;
  readonly setVisitor: (on: boolean) => void;
  readonly allTools: () => void;
}) {
  const { plain, visitor } = props;
  return (
    <header className="pl-bar" aria-label={t("builder.plain.bar")}>
      <div className="pl-bar__side">
        <Goes className="pl-leave" href={plain.leave} go={props.go}>
          <Drawn name="back" />
          {t("builder.plain.leave")}
        </Goes>
        <strong className="pl-name">{plain.name}</strong>
        <span className="pl-saved">{props.saved}</span>
        <Small icon="undo" {...props.undo} />
        <Small icon="redo" {...props.redo} />
      </div>
      <div className="pl-bar__side">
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
        <button type="button" className="pl-quiet" onClick={props.allTools}>
          {t("builder.plain.tools")}
        </button>
        {props.buttons}
      </div>
    </header>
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

/* ---------------- the other pages ---------------- */

export function PlainPlaces(props: {
  readonly plain: Plain;
  readonly go: (href: string) => void;
  readonly say: (error: unknown) => void;
}) {
  const { plain, go } = props;
  const [title, setTitle] = useState<string>();
  const [busy, setBusy] = useState(false);
  const field = useId();
  const list = (heading: string, places: readonly PlainPlace[]) => (
    <>
      <p className="pl-places__head" aria-hidden="true">
        {heading}
      </p>
      <ul aria-label={heading}>
        {places.map((place) => (
          <li key={place.id}>
            <Goes href={place.href} go={go} here={place.here}>
              {place.name}
              {place.note === undefined ? null : <span>{place.note}</span>}
            </Goes>
          </li>
        ))}
      </ul>
    </>
  );
  return (
    <nav className="pl-places" aria-label={t("builder.plain.places")}>
      {list(t("builder.plain.every"), plain.every)}
      {list(t("builder.plain.pages"), plain.pages)}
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

/** Nothing clicked: the page itself. */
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
    <div className="pl-part">
      <h1>{t("builder.plain.page_settings")}</h1>
      <p className="pl-help">
        {t(plain.kind === "opening" ? "builder.plain.for_opening" : "builder.plain.click_part")}
      </p>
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

/** Nothing clicked in a header. */
export function PlainHeader(props: {
  readonly plain: Plain;
  readonly elements: readonly El[];
  readonly setColor: (color: string | undefined) => void;
  readonly pickPicture: () => void;
  readonly dropPicture: () => void;
  readonly slides: () => void;
  readonly show: (what: Shows, on: boolean) => void;
  readonly setHeight: (height: HeightName) => void;
  readonly go: (href: string) => void;
}) {
  const { plain, elements } = props;
  const color = colorOf(elements);
  const picture = pictureUrlOf(elements);
  const [rows, setRows] = useState(false);
  const words: Readonly<Record<Shows, string>> = {
    name: t(plain.inExhibit ? "builder.plain.shows_name" : "builder.plain.shows_site"),
    line: t("builder.plain.shows_line"),
    search: t("builder.plain.shows_search"),
  };
  return (
    <div className="pl-part">
      <h1>{t("builder.plain.header")}</h1>
      <p className="pl-help">{t("builder.plain.click_part")}</p>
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
        {t(plain.inExhibit ? "builder.plain.always" : "builder.plain.always_site")}
      </p>
      <Seg
        label={t("builder.plain.height")}
        value={heightOf(elements)}
        options={HEIGHT_WORDS.map(([name, said]) => [name, t(`builder.plain.${said}`)] as const)}
        onChange={props.setHeight}
      />
      <Goes className="pl-line" href={plain.menus} go={props.go}>
        {t("builder.plain.change_menu")}
      </Goes>
    </div>
  );
}

/** Nothing clicked in a footer. */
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
      <h1>{t("builder.plain.footer")}</h1>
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

/* ---------------- "What do you want to add?" ---------------- */

export function PlainAdd(props: {
  readonly onAdd: (add: Add) => void;
  readonly onAll: () => void;
  readonly onClose: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { onClose } = props;
  useEffect(() => {
    const { current } = box;
    if (current !== null && !current.open) current.showModal();
  }, []);
  return (
    <dialog
      ref={box}
      className="pl-add"
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Its keys are its own: the page behind it isn't changed by them.
      onKeyDown={(event) => {
        if (event.key !== "Escape") event.stopPropagation();
      }}
    >
      <div className="pl-add__top">
        <h1 id={title}>{t("builder.plain.add_ask")}</h1>
        <button type="button" className="pl-line" onClick={onClose}>
          <Drawn name="close" />
          {t("builder.plain.close")}
        </button>
      </div>
      <div className="pl-adds">
        {ADDS.map((add) => (
          <button
            key={add}
            type="button"
            onClick={() => {
              props.onAdd(add);
            }}
          >
            <Example add={add} />
            <strong>{t(`builder.plain.add.${add}`)}</strong>
            <span>{t(`builder.plain.add.${add}_what`)}</span>
          </button>
        ))}
      </div>
      <div className="pl-add__rest">
        <p>{t("builder.plain.rest")}</p>
        <button type="button" className="pl-line" onClick={props.onAll}>
          {t("builder.plain.show_all")}
        </button>
      </div>
    </dialog>
  );
}

const Lines = (props: {
  readonly x: number;
  readonly y: number;
  readonly long: readonly number[];
}) => (
  <>
    {props.long.map((width, i) => (
      <rect
        key={i}
        x={props.x}
        y={props.y + i * 12}
        width={width}
        height="5"
        rx="2"
        fill="#8b939c"
      />
    ))}
  </>
);
/** A picture of a field and the sun, for where a photo goes. */
const Photo = (props: { readonly x: number; readonly width: number; readonly height?: number }) => {
  const { x, width, height = 64 } = props;
  return (
    <>
      <rect x={x} y="12" width={width} height={height} rx="2" fill="#e7c26a" />
      <rect x={x} y={12 + height * 0.55} width={width} height={height * 0.45} fill="#6a9a4c" />
      <circle cx={x + width * 0.75} cy={12 + height * 0.28} r={height * 0.12} fill="#f3e2ae" />
    </>
  );
};
const said = (x: number, y: number, words: string) => (
  <text x={x} y={y} fontSize="11" fontWeight="700" fill="#1d2023">
    {words}
  </text>
);

/** Each drawn small, the same for everyone. */
function Example({ add }: { readonly add: Add }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 240 88">
      <rect width="240" height="88" rx="3" fill="#edf1f4" />
      {add === "words" ? <Lines x={12} y={18} long={[110, 216, 196, 150]} /> : null}
      {add === "photo" ? <Photo x={12} width={216} /> : null}
      {add === "photo_words" ? (
        <>
          <Photo x={12} width={96} />
          <Lines x={122} y={26} long={[106, 98, 70]} />
        </>
      ) : null}
      {add === "photos" ? [12, 87, 162].map((x) => <Photo key={x} x={x} width={66} />) : null}
      {add === "timeline" ? (
        <>
          <rect x="24" y="12" width="3" height="64" fill="#c25a16" />
          {["1900", "1902", "1909"].map((year, i) => (
            <g key={year}>
              {said(36, 26 + i * 22, year)}
              <Lines x={74} y={20 + i * 22} long={[120]} />
            </g>
          ))}
        </>
      ) : null}
      {add === "map" ? (
        <>
          <rect x="12" y="12" width="216" height="64" fill="#dfe8d8" />
          <path
            d="M12 60c50-30 80 20 130-6s60-14 86-20"
            fill="none"
            stroke="#7fb0d8"
            strokeWidth="8"
          />
          <path d="M96 12l22 64M12 26l216-10" stroke="#ffffff" strokeWidth="4" />
          {[
            [58, 32],
            [140, 28],
            [182, 58],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="6" fill="#8b1e14" />
          ))}
        </>
      ) : null}
      {add === "record" ? (
        <>
          <rect x="12.5" y="12.5" width="215" height="63" rx="2" fill="#ffffff" stroke="#8b939c" />
          <Photo x={22} width={52} height={54} />
          <Lines x={88} y={32} long={[126, 100]} />
        </>
      ) : null}
      {add === "video" ? (
        <>
          <rect x="12" y="12" width="216" height="64" rx="2" fill="#3c3c3c" />
          <path d="M112 32l20 12-20 12z" fill="#ffffff" />
        </>
      ) : null}
      {add === "sources"
        ? [1, 2, 3].map((n) => (
            <g key={n}>
              {said(12, 26 + (n - 1) * 22, `[${String(n)}]`)}
              <Lines x={34} y={20 + (n - 1) * 22} long={[[150, 120, 138][n - 1] ?? 120]} />
            </g>
          ))
        : null}
    </svg>
  );
}

/** Whether this person has the plain layout, which they have until they ask for all the tools. */
const KEY = "oculus-builder-all-tools";
export function startsPlain(): boolean {
  try {
    return window.localStorage.getItem(KEY) !== "1";
  } catch {
    return true;
  }
}
export function keepPlain(plain: boolean): void {
  try {
    window.localStorage.setItem(KEY, plain ? "0" : "1");
  } catch {
    // Not kept: the plain layout is there next time.
  }
}
