/**
 * Structure shorthand for the command palette, e.g.
 *   section > heading + text + button
 *   row > box*3 > image + heading + text
 * ">" puts what follows inside the previous item, "+" adds a sibling,
 * "*N" repeats, and parentheses group: (box > heading) + button.
 */
import { config } from "./store";
import * as tree from "./tree";

const ALIASES = {
  text: "text-editor",
  paragraph: "text-editor",
  p: "text-editor",
  h: "heading",
  title: "heading",
  img: "image",
  // Oculus's own names for these.
  btn: "button-group",
  button: "button-group",
  hr: "divider",
  space: "spacer",
  list: "icon-list",
  map: "places-map",
  form: "site-form",
};

function resolve(name) {
  const n = name.toLowerCase();
  if (["section", "box", "row", "col", "column", "grid"].includes(n)) {
    return { layout: n };
  }
  const w = config.widgets || {};
  // Oculus: only what goes in the page, header or footer that is open, as the widget list has it.
  const place = (config.post || {}).templateType || "page";
  const offered = (x) => !!x && "widget" === x.type && false !== x.show && (!x.on || x.on[place]);
  const key = [n, ALIASES[n]].find((name) => name && offered(w[name]));
  if (key) {
    return { widget: key };
  }
  const byTitle = Object.values(w).find(
    (x) => offered(x) && x.title.toLowerCase().replace(/\s+/g, "-") === n,
  );
  return byTitle ? { widget: byTitle.name } : null;
}

function tokenize(s) {
  return s.match(/\(|\)|>|\+|\*\d+|[a-z0-9_-]+/gi) || [];
}

/** Parse into a list of nodes: { kind, count, children }. Returns null if invalid. */
export function parse(s) {
  const t = tokenize(s.trim());
  if (!t.length) {
    return null;
  }
  let i = 0;
  const parseList = () => {
    const out = [];
    for (;;) {
      let nodes;
      if ("(" === t[i]) {
        i++;
        nodes = parseList();
        if (!nodes || ")" !== t[i]) {
          return null;
        }
        i++;
      } else {
        const r = resolve(t[i] || "");
        if (!r) {
          return null;
        }
        i++;
        nodes = [{ ...r, count: 1, children: [] }];
      }
      if (t[i] && "*" === t[i][0]) {
        const n = Math.min(12, parseInt(t[i].slice(1), 10) || 1);
        i++;
        if (1 === nodes.length) {
          nodes = [{ ...nodes[0], count: Math.min(12, nodes[0].count * n) }];
        } else {
          // A group is repeated whole: (a + b)*2 is a, b, a, b.
          nodes = Array.from({ length: n }, () => nodes).flat();
        }
      }
      if (">" === t[i]) {
        i++;
        const kids = parseList();
        if (!kids) {
          return null;
        }
        const last = nodes[nodes.length - 1];
        if (last.widget) {
          return null; // Widgets can't hold children.
        }
        last.children = kids;
        out.push(...nodes);
        return out; // ">" consumes the rest of this level.
      }
      out.push(...nodes);
      if ("+" === t[i]) {
        i++;
        continue;
      }
      return out;
    }
  };
  const res = parseList();
  return res && i === t.length ? res : null;
}

function build(nodes) {
  const out = [];
  nodes.forEach((n) => {
    for (let k = 0; k < n.count; k++) {
      if (n.widget) {
        out.push(tree.newWidget(n.widget));
        continue;
      }
      const settings = {};
      if ("section" === n.layout) {
        settings.content_width = "boxed";
      }
      if ("row" === n.layout) {
        settings.flex_direction = "row";
        settings.flex_wrap = "wrap";
      }
      if ("grid" === n.layout) {
        settings.display = "grid";
      }
      if ("col" === n.layout || "column" === n.layout) {
        settings._flex_grow = "1";
      }
      out.push({ ...tree.newBox(settings), elements: build(n.children) });
    }
  });
  return out;
}

/** Elements for a shorthand string (always wrapped so they can sit at the page's top level). */
export function elementsFor(s) {
  const nodes = parse(s);
  if (!nodes) {
    return null;
  }
  const els = build(nodes);
  return els.every((e) => "container" === e.elType)
    ? els
    : [{ ...tree.newBox({ content_width: "boxed" }), elements: els }];
}

export function describe(s) {
  const nodes = parse(s);
  if (!nodes) {
    return "";
  }
  const count = (list) => list.reduce((a, n) => a + n.count * (1 + count(n.children)), 0);
  return count(nodes);
}
