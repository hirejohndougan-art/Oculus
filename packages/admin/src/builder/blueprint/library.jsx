/**
 * Template library modal, "save as template" dialog and the History panel.
 */
import { wp } from "./wp";
import { config, useStore } from "./store";
import { VersionCompare, CURRENT } from "./compare";
import { Icon, Button } from "./ui";
import * as tree from "./tree";
import { TemplatePreview } from "./template-preview";

const { useState, useEffect, useRef } = wp.element;
const { __, sprintf } = wp.i18n;
const apiFetch = wp.apiFetch;

/** Small schematic of a block's top-level layout, drawn from its element tree. */
function Schematic({ elements }) {
  const draw = (el, depth) => {
    if (depth > 3 || !el) {
      return null;
    }
    if ("widget" === el.elType) {
      const t = el.widgetType;
      const cls = ["heading", "site-title", "site-logo", "post-title", "archive-title"].includes(t)
        ? "is-heading"
        : "button" === t
          ? "is-button"
          : [
                "image",
                "map",
                "image-box",
                "gallery",
                "image-carousel",
                "video",
                "featured-image",
                "posts",
                "portfolio",
                "team-member",
                "form",
              ].includes(t)
            ? "is-media"
            : "is-text";
      return <i key={el.id} className={"bpb-sch__w " + cls} />;
    }
    const s = el.settings || {};
    const row =
      "container" === el.elType
        ? "grid" === s.display || 0 === String(s.flex_direction || "column").indexOf("row")
        : "section" === el.elType;
    const bg = s.background && (s.background.color || s.background.type === "gradient");
    return (
      <span key={el.id} className={"bpb-sch__box" + (row ? " is-row" : "") + (bg ? " has-bg" : "")}>
        {(el.elements || []).slice(0, 6).map((c) => draw(c, depth + 1))}
      </span>
    );
  };
  return (
    <span className="bpb-sch" aria-hidden="true">
      {elements.slice(0, 2).map((e) => draw(e, 0))}
    </span>
  );
}

/**
 * The template library. mode "replace" is the "Replace with…" picker: the
 * chosen template takes the place of the section that was right-clicked.
 */
export function LibraryModal({ onClose, onInsert, mode, onReplace, replaceLabel }) {
  const replacing = "replace" === mode;
  // The block, page or template being previewed ({ title, elements } or { title, load }).
  const [preview, setPreview] = useState(null);
  const previewRef = useRef(null);
  previewRef.current = preview;
  const back = useRef(null);
  const [tab, setTab] = useState("mine");
  const [blocks, setBlocks] = useState(null);
  const [pages, setPages] = useState(null);
  const [mine, setMine] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  // Pages tab: show one site type's set (museum, restaurant…), the general pages, or everything.
  const [site, setSite] = useState("");
  const dialog = useRef(null);

  const loadMine = () =>
    apiFetch({ path: "/bpb/v1/library/templates" })
      .then(setMine)
      .catch((e) => {
        setMine([]);
        setErr((e && e.message) || __("Could not load your templates.", "blueprint-builder"));
      });
  useEffect(() => {
    loadMine();
    if (dialog.current) {
      dialog.current.focus();
    }
    // Escape leaves the preview first, then closes the library.
    const esc = (e) => {
      if ("Escape" !== e.key) {
        return;
      }
      if (previewRef.current) {
        closePreview();
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  const loadBlocks = () => {
    setErr("");
    apiFetch({ path: "/bpb/v1/library/blocks" })
      .then(setBlocks)
      .catch((e) => {
        setBlocks([]);
        setErr((e && e.message) || __("Could not load that template.", "blueprint-builder"));
      });
  };
  const loadTemplate = (t) =>
    apiFetch({ path: "/bpb/v1/library/templates/" + t.id }).then((res) => res.elements || []);
  const openPreview = (item, e) => {
    back.current = e && e.currentTarget;
    setPreview(item);
  };
  const closePreview = () => {
    setPreview(null);
    // Back to the card that opened it.
    setTimeout(() => {
      const b = back.current;
      if (b && document.contains(b)) {
        b.focus();
      } else if (dialog.current) {
        dialog.current.focus();
      }
    }, 0);
  };
  const insertTemplate = (t) => {
    setBusy(true);
    apiFetch({ path: "/bpb/v1/library/templates/" + t.id })
      .then((res) => {
        setBusy(false);
        onInsert(res.elements || [], t.title);
      })
      .catch((e) => {
        setBusy(false);
        setErr((e && e.message) || __("Could not load that template.", "blueprint-builder"));
      });
  };
  const remove = (t) => {
    /* translators: %s: template name */
    if (!window.confirm(sprintf(__('Move "%s" to the trash?', "blueprint-builder"), t.title))) {
      return;
    }
    setErr("");
    apiFetch({ path: "/bpb/v1/library/templates/" + t.id, method: "DELETE" })
      .then(loadMine)
      .catch((e) =>
        setErr((e && e.message) || __("Could not delete that template.", "blueprint-builder")),
      );
  };
  const query = q.trim().toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);
  const list = "pages" === tab ? pages || [] : blocks || [];
  const catOf = (b) => b.category || __("Other", "blueprint-builder");
  // Every word must appear in the title, category or keywords ("footer newsletter").
  const matches = (b) => {
    const hay = (
      b.title +
      " " +
      (b.category || "") +
      " " +
      (b.keywords || "") +
      " " +
      (Array.isArray(b.tags) ? b.tags.join(" ") : "")
    ).toLowerCase();
    return words.every((word) => hay.includes(word));
  };
  const allCats = [];
  list.forEach((b) => !allCats.includes(catOf(b)) && allCats.push(catOf(b)));
  const showCat = allCats.includes(cat) ? cat : "";
  const cats = {};
  // Site types that have a page set, in library order: [ slug, label ].
  const siteTypes = [];
  (pages || []).forEach((p) => {
    if (p.site && "general" !== p.site && !siteTypes.some((t) => t[0] === p.site)) {
      siteTypes.push([p.site, p.category || p.site]);
    }
  });
  const inSite = (b) =>
    "pages" !== tab ||
    !site ||
    ("general" === site ? !b.site || "general" === b.site : b.site === site);
  list
    .filter((b) => inSite(b) && matches(b) && (!showCat || catOf(b) === showCat))
    .forEach((b) => {
      (cats[catOf(b)] = cats[catOf(b)] || []).push(b);
    });

  return (
    <div
      className="bpb-modal"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="bpb-modal__box bpb-library"
        role="dialog"
        aria-modal="true"
        aria-label={
          replacing
            ? __("Replace with a template", "blueprint-builder")
            : __("Template library", "blueprint-builder")
        }
        tabIndex="-1"
        ref={dialog}
      >
        <div className="bpb-modal__head">
          <h2>
            {replacing
              ? __("Replace with…", "blueprint-builder")
              : __("Library", "blueprint-builder")}
          </h2>
          <div className="bpb-seg bpb-library__tabs" role="tablist" hidden={!!preview}>
            <button
              type="button"
              role="tab"
              aria-selected={"mine" === tab}
              className={"mine" === tab ? "is-active" : ""}
              onClick={() => {
                setErr("");
                setTab("mine");
              }}
            >
              {__("My templates", "blueprint-builder")}
            </button>
            {/* Oculus: the packs this site offers (S-520). */}
            <button
              type="button"
              role="tab"
              aria-selected={"blocks" === tab}
              className={"blocks" === tab ? "is-active" : ""}
              onClick={() => {
                setTab("blocks");
                loadBlocks();
              }}
            >
              {__("Packs", "blueprint-builder")}
            </button>
          </div>
          <button
            type="button"
            className="bpb-icon-btn"
            onClick={onClose}
            aria-label={__("Close", "blueprint-builder")}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="bpb-modal__body">
          {preview && (
            <TemplatePreview
              key={preview.key}
              item={preview}
              replacing={replacing}
              replaceLabel={replaceLabel}
              onBack={closePreview}
              onInsert={(els, title) => onInsert(els, title)}
              onReplace={onReplace}
            />
          )}
          {!preview && replacing && (
            <p className="bpb-field-notice">
              {__(
                "Pick a saved template. It takes the place of the section you right-clicked. Undo with Ctrl+Z.",
                "blueprint-builder",
              )}
            </p>
          )}
          {!preview && err && (
            <p className="bpb-field__help bpb-field__help--error" role="alert">
              {err}
            </p>
          )}
          {!preview && ("blocks" === tab || "pages" === tab) && (
            <>
              <input
                type="search"
                className="bpb-input bpb-library__search"
                placeholder={
                  "pages" === tab
                    ? __("Search pages…", "blueprint-builder")
                    : __("Search blocks…", "blueprint-builder")
                }
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label={
                  "pages" === tab
                    ? __("Search pages", "blueprint-builder")
                    : __("Search blocks", "blueprint-builder")
                }
              />
              {"blocks" === tab && allCats.length > 3 && (
                <div
                  className="bpb-library__cats"
                  role="group"
                  aria-label={__("Show one category", "blueprint-builder")}
                >
                  {["", ...allCats].map((c) => (
                    <button
                      key={c || "*"}
                      type="button"
                      className={"bpb-library__chip" + (showCat === c ? " is-active" : "")}
                      aria-pressed={showCat === c}
                      onClick={() => setCat(c)}
                    >
                      {c || __("All", "blueprint-builder")}
                    </button>
                  ))}
                </div>
              )}
              {"pages" === tab && siteTypes.length > 0 && (
                <div className="bpb-library__sites">
                  <label className="bpb-field__label" htmlFor="bpb-library-site">
                    {__("Site type", "blueprint-builder")}
                  </label>
                  <select
                    id="bpb-library-site"
                    className="bpb-input bpb-library__site"
                    value={site}
                    onChange={(e) => setSite(e.target.value)}
                  >
                    <option value="">{__("All pages", "blueprint-builder")}</option>
                    {siteTypes.map((t) => (
                      <option key={t[0]} value={t[0]}>
                        {t[1]}
                      </option>
                    ))}
                    <option value="general">{__("General pages", "blueprint-builder")}</option>
                  </select>
                  <span className="bpb-field__help">
                    {__(
                      "Each site type is a matching set of pages that share one design.",
                      "blueprint-builder",
                    )}
                  </span>
                </div>
              )}
              {!("pages" === tab ? pages : blocks) && (
                <p className="bpb-empty-note">{__("Loading…", "blueprint-builder")}</p>
              )}
              {"blocks" === tab && blocks && !blocks.length && !err && (
                <p className="bpb-empty-note">
                  {__(
                    "No packs are offered here. A site manager chooses them in Site Design, on the Themes tab.",
                    "blueprint-builder",
                  )}
                </p>
              )}
              {list.length > 0 && !Object.keys(cats).length && (
                <p className="bpb-empty-note" role="status">
                  {"pages" === tab
                    ? __("Nothing matches. Try another word or site type.", "blueprint-builder")
                    : __(
                        "Nothing matches. Try another word or show all categories.",
                        "blueprint-builder",
                      )}
                </p>
              )}
              {Object.keys(cats).map((c) => (
                <section key={c} className="bpb-library__cat">
                  <h3>{c}</h3>
                  <div className="bpb-library__grid">
                    {cats[c].map((b) => (
                      <div key={b.id} className="bpb-library__item">
                        <button
                          type="button"
                          className="bpb-library__card"
                          onClick={() => onInsert(b.elements, b.title)}
                          disabled={busy}
                        >
                          <Schematic elements={b.elements} />
                          <span className="bpb-library__name">{b.title}</span>
                          {b.note && <span className="bpb-library__meta">{b.note}</span>}
                        </button>
                        {/* translators: %s: block or page name */}
                        <button
                          type="button"
                          className="bpb-library__peek"
                          onClick={(e) =>
                            openPreview(
                              { key: "b" + b.id, title: b.title, elements: b.elements },
                              e,
                            )
                          }
                          aria-label={sprintf(__("Preview %s", "blueprint-builder"), b.title)}
                          title={__("Preview at desktop and phone width", "blueprint-builder")}
                        >
                          <Icon name="eye" size={15} />
                          <span aria-hidden="true">{__("Preview", "blueprint-builder")}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
              <p className="bpb-field__help">
                {"pages" === tab
                  ? __(
                      "Page templates add a full page of sections with sample text. Replace the text and images with your own. They use your global colors and fonts.",
                      "blueprint-builder",
                    )
                  : __(
                      "Blocks use your global colors and fonts, so they match the site. Everything stays editable after you insert it.",
                      "blueprint-builder",
                    )}
              </p>
            </>
          )}
          {!preview && "mine" === tab && (
            <>
              <div className="bpb-library__import">
                <span className="bpb-field__help">
                  {__(
                    "Save a section or page as a template from the right-click menu or the page menu.",
                    "blueprint-builder",
                  )}
                </span>
              </div>
              {!mine && <p className="bpb-empty-note">{__("Loading…", "blueprint-builder")}</p>}
              {mine && !mine.length && !err && (
                <p className="bpb-empty-note">
                  {__("No saved templates yet.", "blueprint-builder")}
                </p>
              )}
              {mine && mine.length > 0 && (
                <ul className="bpb-library__mine">
                  {mine.map((t) => (
                    <li key={t.id} className="bpb-library__tpl">
                      <button
                        type="button"
                        className="bpb-library__pick"
                        onClick={() => insertTemplate(t)}
                        disabled={busy}
                        aria-describedby={"bpb-tpl-meta-" + t.id}
                      >
                        <span className={"bpb-library__thumb is-" + (t.thumbKind || "wireframe")}>
                          {t.thumb ? (
                            <img src={t.thumb} alt="" loading="lazy" decoding="async" />
                          ) : (
                            <Icon name="page" size={28} />
                          )}
                        </span>
                        <span className="bpb-library__name">
                          {t.title || __("(no title)", "blueprint-builder")}
                        </span>
                        <span className="screen-reader-text">
                          {replacing
                            ? __("Replace with this template", "blueprint-builder")
                            : __("Insert this template", "blueprint-builder")}
                        </span>
                      </button>
                      <div className="bpb-library__tpl-foot">
                        <span id={"bpb-tpl-meta-" + t.id} className="bpb-library__meta">
                          {"page" === t.type
                            ? __("Page", "blueprint-builder")
                            : __("Section", "blueprint-builder")}{" "}
                          · {new Date(t.modified).toLocaleDateString()}
                        </span>
                        {/* translators: %s: template name */}
                        <button
                          type="button"
                          className="bpb-icon-btn bpb-library__peek-icon"
                          onClick={(e) =>
                            openPreview(
                              { key: "t" + t.id, title: t.title, load: () => loadTemplate(t) },
                              e,
                            )
                          }
                          aria-label={sprintf(
                            __("Preview template %s", "blueprint-builder"),
                            t.title,
                          )}
                          title={__("Preview at desktop and phone width", "blueprint-builder")}
                        >
                          <Icon name="eye" size={16} />
                        </button>
                        {!replacing && (
                          <button
                            type="button"
                            className="bpb-icon-btn bpb-icon-btn--danger"
                            onClick={() => remove(t)}
                            aria-label={sprintf(
                              __("Delete template %s", "blueprint-builder"),
                              t.title,
                            )}
                          >
                            <Icon name="trash" size={16} />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function SaveTemplateDialog({ elements, type, onClose, onSaved }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const submit = (e) => {
    e.preventDefault();
    setBusy(true);
    apiFetch({ path: "/bpb/v1/library/templates", method: "POST", data: { title, type, elements } })
      .then((res) => {
        onSaved(res);
      })
      .catch((ex) => {
        setBusy(false);
        setErr((ex && ex.message) || __("Could not save the template.", "blueprint-builder"));
      });
  };
  return (
    <div
      className="bpb-modal"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        className="bpb-modal__box bpb-modal__box--small"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bpb-save-tpl-title"
        onSubmit={submit}
      >
        <div className="bpb-modal__head">
          <h2 id="bpb-save-tpl-title">
            {"page" === type
              ? __("Save page as template", "blueprint-builder")
              : __("Save as template", "blueprint-builder")}
          </h2>
          <button
            type="button"
            className="bpb-icon-btn"
            onClick={onClose}
            aria-label={__("Close", "blueprint-builder")}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="bpb-modal__body">
          <label className="bpb-field__label" htmlFor="bpb-tpl-name">
            {__("Template name", "blueprint-builder")}
          </label>
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <input
            id="bpb-tpl-name"
            className="bpb-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            autoFocus
          />
          {err && (
            <p className="bpb-field__help bpb-field__help--error" role="alert">
              {err}
            </p>
          )}
        </div>
        <div className="bpb-modal__foot">
          <Button variant="secondary" onClick={onClose}>
            {__("Cancel", "blueprint-builder")}
          </Button>
          <Button variant="primary" type="submit" disabled={busy || !title.trim()}>
            {busy ? __("Saving…", "blueprint-builder") : __("Save", "blueprint-builder")}
          </Button>
        </div>
      </form>
    </div>
  );
}

function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) {
    return __("just now", "blueprint-builder");
  }
  if (s < 3600) {
    /* translators: %d: minutes */
    return sprintf(__("%d min ago", "blueprint-builder"), Math.round(s / 60));
  }
  return new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function HistoryPanel({ onRestore }) {
  const { state, dispatch } = useStore();
  const [tab, setTab] = useState("actions");
  const [revs, setRevs] = useState(null);
  const [busy, setBusy] = useState(0);
  const [comparing, setComparing] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    // Again once a save is done: publishing makes one (Oculus).
    if ("revisions" !== tab || state.saving) {
      return undefined;
    }
    let live = true;
    setErr("");
    apiFetch({ path: "/bpb/v1/revisions?post_id=" + config.post.id })
      .then((list) => live && setRevs(list))
      .catch((e) => {
        if (live) {
          setErr((e && e.message) || __("Could not load the versions.", "blueprint-builder"));
        }
      });
    return () => {
      live = false;
    };
  }, [tab, state.saving]);

  const p = state.past.length;
  // Rows newest first: future (undone, greyed), current, past.
  const rows = [];
  state.future
    .slice()
    .reverse()
    .forEach((e, i) =>
      rows.push({ label: e.label, time: e.time, index: p + state.future.length - i, undone: true }),
    );
  state.past
    .slice()
    .reverse()
    .forEach((e, i) => rows.push({ label: e.label, time: e.time, index: p - i, current: 0 === i }));

  // Saving Site Settings is a checkpoint: from there on, Undo moves the page only.
  const checkpoint =
    state.kitCheckpoint && state.kitCheckpoint.at <= p + state.future.length
      ? state.kitCheckpoint
      : null;
  const checkpointRow = checkpoint ? (
    <li
      key="kit-checkpoint"
      className="bpb-history__checkpoint"
      title={__(
        "Site settings saved here. They are live on every page, so Undo no longer changes them; use Site Settings › Backups to go back.",
        "blueprint-builder",
      )}
    >
      {__("Site settings saved", "blueprint-builder")}
    </li>
  ) : null;

  const restore = (r) => {
    setBusy(r.id);
    setErr("");
    apiFetch({ path: "/bpb/v1/revisions/" + r.id })
      .then((res) => {
        setBusy(0);
        onRestore(res);
      })
      .catch((e) => {
        setBusy(0);
        setErr((e && e.message) || __("Could not load that version.", "blueprint-builder"));
      });
  };

  // Compare a revision with the draft in the editor (both can be changed in the compare view).
  const compare = (r) => setComparing({ left: r.id, right: CURRENT });

  return (
    <div className="bpb-history">
      {comparing && (
        <VersionCompare
          revisions={revs || []}
          left={comparing.left}
          right={comparing.right}
          onClose={() => setComparing(null)}
          onRestore={(res) => {
            setComparing(null);
            onRestore(res);
          }}
        />
      )}
      <div className="bpb-panel-tabs bpb-panel-tabs--two" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={"actions" === tab}
          className={"actions" === tab ? "is-active" : ""}
          onClick={() => setTab("actions")}
        >
          {__("Actions", "blueprint-builder")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={"revisions" === tab}
          className={"revisions" === tab ? "is-active" : ""}
          onClick={() => setTab("revisions")}
        >
          {__("Revisions", "blueprint-builder")}
        </button>
      </div>
      {"actions" === tab && (
        <ol className="bpb-history__list">
          {rows.map((r) => [
            checkpoint && checkpoint.at === r.index && checkpointRow,
            <li key={r.index + (r.undone ? "u" : "")}>
              <button
                type="button"
                className={
                  "bpb-history__row" +
                  (r.current ? " is-current" : "") +
                  (r.undone ? " is-undone" : "")
                }
                onClick={() => dispatch({ type: "JUMP", index: r.index })}
              >
                <span>{r.label}</span>
                <time>{timeAgo(r.time)}</time>
              </button>
            </li>,
          ])}
          {checkpoint && 0 === checkpoint.at && checkpointRow}
          <li>
            <button
              type="button"
              className={"bpb-history__row" + (0 === p ? " is-current" : "")}
              onClick={() => dispatch({ type: "JUMP", index: 0 })}
            >
              <span>{__("Opened the editor", "blueprint-builder")}</span>
            </button>
          </li>
        </ol>
      )}
      {"actions" === tab && (
        <p className="bpb-field__help bpb-history__help">
          {__(
            "Click any step to go back to it. Changes after it stay available until you make a new edit.",
            "blueprint-builder",
          )}
        </p>
      )}
      {"revisions" === tab && (
        <div className="bpb-history__revs">
          {err && (
            <p className="bpb-field__help bpb-field__help--error" role="alert">
              {err}
            </p>
          )}
          {!revs && !err && (
            <p className="bpb-empty-note">{__("Loading…", "blueprint-builder")}</p>
          )}
          {revs && !revs.length && (
            <p className="bpb-empty-note">
              {/* Oculus keeps one at each publish, and none of a header or footer. */}
              {(config.post || {}).templateType
                ? __("No earlier versions are kept of a header or footer.", "blueprint-builder")
                : __("Revisions appear here each time you publish.", "blueprint-builder")}
            </p>
          )}
          {revs && revs.length > 0 && (
            <div className="bpb-history__compare">
              <Button
                variant="secondary"
                className="bpb-btn--sm"
                onClick={() =>
                  setComparing({
                    left: (!state.dirty && revs[1] ? revs[1] : revs[0]).id,
                    right: CURRENT,
                  })
                }
              >
                {__("Compare versions side by side", "blueprint-builder")}
              </Button>
              <p className="bpb-field__help">
                {__(
                  "See two revisions, or a revision and your draft, next to each other with the changes outlined.",
                  "blueprint-builder",
                )}
              </p>
            </div>
          )}
          {revs &&
            revs.map((r) => (
              <div key={r.id} className="bpb-history__rev">
                <div>
                  <strong>
                    {new Date(r.date).toLocaleString([], {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </strong>
                  <span>
                    {r.author}
                    {r.autosave ? " · " + __("autosave", "blueprint-builder") : ""}
                  </span>
                </div>
                <div className="bpb-history__rev-actions">
                  <Button
                    variant="ghost"
                    className="bpb-btn--sm"
                    onClick={() => compare(r)}
                    disabled={!!busy}
                    label={sprintf(
                      __(
                        "Compare the revision from %s with the current draft",
                        "blueprint-builder",
                      ),
                      new Date(r.date).toLocaleString([], {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }),
                    )}
                  >
                    {__("Compare", "blueprint-builder")}
                  </Button>
                  <Button
                    variant="secondary"
                    className="bpb-btn--sm"
                    onClick={() => restore(r)}
                    disabled={!!busy}
                  >
                    {busy === r.id ? "…" : __("Restore", "blueprint-builder")}
                  </Button>
                </div>
              </div>
            ))}
          <p className="bpb-field__help bpb-history__help">
            {__(
              "Restoring loads that version into the editor. Nothing changes on the live site until you save.",
              "blueprint-builder",
            )}
          </p>
        </div>
      )}
    </div>
  );
}

export { tree };
