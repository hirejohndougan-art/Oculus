/**
 * The page's list of sources in the editor (S-2750). The list itself is an
 * element (`page-sources`) that works out its entries as it is drawn, so an
 * entry comes and goes with its picture; this adds the list to the end of
 * the page with the first picture or item that needs one, in the same undo
 * step. Someone who takes it off isn't given it back until they add another.
 */
import { newSection, newWidget } from "./tree";

const LIST = "page-sources";
/** The elements that show one record, or several, chosen by name. */
const RECORDS = ["featured-record", "postcard", "recording", "file-download"];

const isObject = (v) => "object" === typeof v && null !== v;
const recordOf = (v) =>
  isObject(v) && String(v.url || "").startsWith("record:") ? v.url.slice(7) : "";

/** The pictures anywhere in a value, as the editor holds them. */
function picturesIn(value, out) {
  if (Array.isArray(value)) {
    value.forEach((one) => picturesIn(one, out));
  } else if (isObject(value)) {
    if ("string" === typeof value.id && /^(record|media):/.test(value.id)) {
      out.push(value);
    } else {
      Object.values(value).forEach((one) => picturesIn(one, out));
    }
  }
}

const entryOf = (p) => (undefined === p.entry ? (p.cited && p.cited.entry) || "" : p.entry);

/**
 * What the page's pictures and items bring to its sources, each `[id, entry, where]`.
 * `where`: "shown" when the element itself says where the picture is from.
 */
export function citedOn(elements) {
  const found = [];
  const visit = (list) =>
    (list || []).forEach((el) => {
      const s = el.settings || {};
      const pictures = [];
      picturesIn(s, pictures);
      pictures.forEach((p) => {
        if (entryOf(p)) {
          const own = "image" === el.widgetType || p.id.startsWith("record:");
          found.push([p.id, entryOf(p), own ? "shown" : ""]);
        }
      });
      const record = RECORDS.includes(el.widgetType) ? recordOf(s.record) : "";
      if (record) {
        found.push(["record:" + record, s.entry || "", "shown"]);
      }
      if ("filmstrip" === el.widgetType) {
        (s.frames || []).forEach((f) => {
          if (recordOf(f.record)) {
            found.push(["record:" + recordOf(f.record), "", "shown"]);
          }
        });
      }
      visit(el.elements);
    });
  visit(elements);
  return found;
}

const widgetsIn = (list) =>
  (list || []).flatMap((el) => ("widget" === el.elType ? [el] : widgetsIn(el.elements)));

const hasList = (elements) => widgetsIn(elements).some((w) => LIST === w.widgetType);

/** What the list would show: when it changes, the canvas draws the page again. */
export function sourcesKey(elements) {
  const lists = widgetsIn(elements).filter((w) => LIST === w.widgetType);
  return lists.length ? JSON.stringify([citedOn(elements), lists.map((w) => w.settings)]) : "";
}

/** The page's last section when it is headed as its sources, typed by hand. */
function typedSources(elements) {
  const last = [...elements].reverse().find((el) => widgetsIn([el]).length);
  const heading = last && widgetsIn([last]).find((w) => "heading" === w.widgetType);
  const words = (heading && heading.settings && heading.settings.title) || "";
  return /^\s*(sources?|references|bibliography|fuentes|referencias|bibliograf[ií]a)\b/i.test(words)
    ? last
    : undefined;
}

/** `el` with `widget` last in it: in a box, or in a section's last column. */
function withLast(el, widget) {
  const children = el.elements || [];
  if ("section" === el.elType) {
    return children.length
      ? { ...el, elements: [...children.slice(0, -1), withLast(children[children.length - 1], widget)] }
      : el;
  }
  return { ...el, elements: [...children, widget] };
}

/**
 * The page's elements with its list of sources, when what was just done
 * brought the first thing to put in one.
 *
 * @param {ReadonlyArray<object>} before
 * @param {ReadonlyArray<object>} after
 * @param {{all: boolean, heading: string}|undefined} rule `all`: an exhibit's page, where every
 *   source is listed; elsewhere only a picture with nowhere of its own to say where it is from.
 * @return {ReadonlyArray<object>}
 */
export function withSources(before, after, rule) {
  if (!rule || before === after || hasList(after)) {
    return after;
  }
  const counted = (list) => {
    const wanted = citedOn(list).filter(([, , where]) => rule.all || "shown" !== where);
    return new Set(wanted.map(([id]) => id));
  };
  const had = counted(before);
  if (![...counted(after)].some((id) => !had.has(id))) {
    return after;
  }
  const typed = typedSources(after);
  const list = { ...newWidget(LIST), settings: { heading: typed ? "" : rule.heading } };
  if (typed) {
    return after.map((el) => (el === typed ? withLast(el, list) : el));
  }
  // As wide and as far from the edges as the sections an exhibit's page starts with.
  const section = newSection([100]);
  const padding = { top: "", right: 20, bottom: 32, left: 20, unit: "px", linked: false };
  return [
    ...after,
    {
      ...section,
      settings: { gap: "no", padding },
      elements: section.elements.map((column) => ({ ...column, elements: [list] })),
    },
  ];
}
