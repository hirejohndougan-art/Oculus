/**
 * Notes: comments pinned to elements, for review with a team or client.
 * Type @ to mention someone who can edit the page (they get an email,
 * unless they turned that off), and pin a note to a point on an element.
 */
import { wp } from "./wp";
import { config, useStore, titleOf } from "./store";
import { Icon, Button } from "./ui";
import * as tree from "./tree";
import { mentionQuery, matchPeople, insertMention, splitMentions } from "./mentions";
import { drawPins, pickPoint } from "./note-pins";

const { useState, useEffect, useRef } = wp.element;
const { __, sprintf, _n } = wp.i18n;

const postId = () => (config.post || {}).id;

export function notesApi(path = "", method = "GET", data) {
  return wp.apiFetch({ path: "/bpb/v1/notes/" + postId() + path, method, data });
}

function ago(t) {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - t);
  if (s < 60) {
    return __("just now", "blueprint-builder");
  }
  if (s < 3600) {
    /* translators: %d: minutes */
    return sprintf(__("%d min ago", "blueprint-builder"), Math.floor(s / 60));
  }
  if (s < 86400) {
    /* translators: %d: hours */
    return sprintf(
      _n("%d hour ago", "%d hours ago", Math.floor(s / 3600), "blueprint-builder"),
      Math.floor(s / 3600),
    );
  }
  return new Date(t * 1000).toLocaleDateString();
}

let composerSeq = 0;

function Composer({ placeholder, onSubmit, autoFocus, submitLabel, people, children }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  const area = useRef(null);
  const uid = useRef("bpb-mention-" + ++composerSeq);
  const q = mentionQuery(text, caret);
  const matches = null !== q && !closed ? matchPeople(people || [], q.query) : [];
  const open = matches.length > 0;
  const send = () => {
    if (!text.trim()) {
      return;
    }
    setBusy(true);
    Promise.resolve(onSubmit(text)).then(
      () => {
        setText("");
        setBusy(false);
      },
      () => setBusy(false),
    );
  };
  const pick = (person) => {
    const r = insertMention(text, q, person.slug);
    setText(r.text);
    setCaret(r.caret);
    setActive(0);
    setTimeout(() => {
      if (area.current) {
        area.current.focus();
        area.current.setSelectionRange(r.caret, r.caret);
      }
    }, 0);
  };
  return (
    <div className="bpb-note-composer">
      <div className="bpb-mention">
        {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
        <textarea
          ref={area}
          className="bpb-input"
          rows={2}
          value={text}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-label={placeholder}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? uid.current : undefined}
          aria-activedescendant={
            open ? uid.current + "-" + Math.min(active, matches.length - 1) : undefined
          }
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart || 0);
            setClosed(false);
            setActive(0);
          }}
          onSelect={(e) => setCaret(e.target.selectionStart || 0)}
          onBlur={() => setTimeout(() => setClosed(true), 150)}
          onFocus={() => setClosed(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (open) {
              if ("ArrowDown" === e.key || "ArrowUp" === e.key) {
                e.preventDefault();
                const n = matches.length;
                setActive((a) => (Math.min(a, n - 1) + ("ArrowDown" === e.key ? 1 : -1) + n) % n);
                return;
              }
              if (("Enter" === e.key && !e.metaKey && !e.ctrlKey) || "Tab" === e.key) {
                e.preventDefault();
                pick(matches[Math.min(active, matches.length - 1)]);
                return;
              }
              if ("Escape" === e.key) {
                e.preventDefault();
                setClosed(true);
                return;
              }
            }
            if ("Enter" === e.key && (e.metaKey || e.ctrlKey)) {
              send();
            }
          }}
        />
        {open && (
          <ul
            className="bpb-mention__list"
            role="listbox"
            id={uid.current}
            aria-label={__("People who can edit this page", "blueprint-builder")}
          >
            {matches.map((p, i) => (
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={p.id}
                id={uid.current + "-" + i}
                role="option"
                aria-selected={i === Math.min(active, matches.length - 1)}
                className={i === Math.min(active, matches.length - 1) ? "is-active" : ""}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(p)}
                onMouseMove={() => setActive(i)}
              >
                {p.avatar && <img src={p.avatar} alt="" width="20" height="20" />}
                <span className="bpb-mention__name">{p.name}</span>
                <span className="bpb-mention__slug">@{p.slug}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="bpb-note-composer__foot">
        {children}
        <Button
          variant="primary"
          className="bpb-btn--sm"
          onClick={send}
          disabled={busy || !text.trim()}
        >
          {submitLabel || __("Add note", "blueprint-builder")}
        </Button>
      </div>
    </div>
  );
}

/** Note text with @mentions picked out. */
function NoteText({ text, people }) {
  return (
    <p>
      {splitMentions(text, people).map((part, i) =>
        part.person ? (
          <span key={i} className="bpb-note__mention" title={"@" + part.person.slug}>
            @{part.person.name}
          </span>
        ) : (
          part.text
        ),
      )}
    </p>
  );
}

function NoteCard({ note, onChange, elements, focused, people, number }) {
  const { dispatch } = useStore();
  const [replying, setReplying] = useState(false);
  const exists = note.el && tree.find(elements, note.el);
  const call = (p, m, d) => notesApi(p, m, d).then(onChange);
  return (
    <li
      className={
        "bpb-note" + (note.resolved ? " is-resolved" : "") + (focused ? " is-focused" : "")
      }
      data-note={note.id}
    >
      <div className="bpb-note__target">
        {exists ? (
          <button
            type="button"
            className="bpb-link-btn"
            onClick={() => dispatch({ type: "SELECT", id: note.el })}
          >
            {note.pin ? (
              <span className="bpb-note__pinno" aria-hidden="true">
                {number}
              </span>
            ) : (
              <Icon name="box" size={12} />
            )}{" "}
            {titleOf(exists.el || exists)}
            {note.pin && (
              <span className="screen-reader-text">
                {sprintf(__("(pinned, pin %d)", "blueprint-builder"), number)}
              </span>
            )}
          </button>
        ) : (
          <span>
            {note.el
              ? __("Element was removed", "blueprint-builder")
              : __("Whole page", "blueprint-builder")}
          </span>
        )}
        <button
          type="button"
          className={"bpb-note__resolve" + (note.resolved ? " is-on" : "")}
          onClick={() => call("/" + note.id, "POST", { resolved: !note.resolved })}
          title={
            note.resolved
              ? __("Reopen", "blueprint-builder")
              : __("Mark as resolved", "blueprint-builder")
          }
        >
          <Icon name="check" size={13} />{" "}
          {note.resolved ? __("Resolved", "blueprint-builder") : __("Resolve", "blueprint-builder")}
        </button>
      </div>
      {[note, ...(note.replies || [])].map((m, i) => (
        <div className={"bpb-note__msg" + (i ? " is-reply" : "")} key={m.id}>
          <div className="bpb-note__meta">
            <strong>{m.authorName}</strong> <span>{ago(m.time)}</span>
            {m.canEdit && (
              <button
                type="button"
                className="bpb-icon-btn bpb-icon-btn--danger"
                aria-label={__("Delete", "blueprint-builder")}
                onClick={() => {
                  // eslint-disable-next-line no-alert
                  if (
                    window.confirm(
                      i
                        ? __("Delete this reply?", "blueprint-builder")
                        : __("Delete this note and its replies?", "blueprint-builder"),
                    )
                  ) {
                    call("/" + m.id, "DELETE");
                  }
                }}
              >
                <Icon name="trash" size={12} />
              </button>
            )}
          </div>
          <NoteText text={m.text} people={people} />
        </div>
      ))}
      {replying ? (
        <Composer
          autoFocus
          people={people}
          placeholder={__("Reply… (type @ to mention someone)", "blueprint-builder")}
          submitLabel={__("Reply", "blueprint-builder")}
          onSubmit={(text) =>
            call("", "POST", { parent: note.id, text }).then(() => setReplying(false))
          }
        />
      ) : (
        <button
          type="button"
          className="bpb-link-btn bpb-note__reply"
          onClick={() => setReplying(true)}
        >
          {__("Reply", "blueprint-builder")}
        </button>
      )}
    </li>
  );
}

/**
 * @param {Object}   props
 * @param {Array}    props.notes
 * @param {Function} props.setNotes
 * @param {string}   props.focusEl
 * @param {Function} props.canvasDoc Returns the canvas document (for pins).
 */
export function NotesPanel({ notes, setNotes, focusEl, canvasDoc }) {
  const { state, dispatch } = useStore();
  const [filter, setFilter] = useState("open");
  const [err, setErr] = useState("");
  const [people, setPeople] = useState([]);
  const [pin, setPin] = useState(null); // { el, x, y } for the next note.
  const [picking, setPicking] = useState(false);
  const [emails, setEmails] = useState(
    () => !(config.notesPrefs && false === config.notesPrefs.emails),
  );
  const listRef = useRef(null);
  useEffect(() => {
    notesApi()
      .then(setNotes)
      .catch(() => {});
    notesApi("/people")
      .then((list) => setPeople(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);
  const sel = state.selectedId ? tree.find(state.elements, state.selectedId) : null;
  const target = sel ? sel.el || sel : null;
  // A pin belongs to the element it was placed on.
  const pinNow = pin && target && pin.el === target.id ? pin : null;
  const shown = notes
    .filter((n) => ("open" === filter ? !n.resolved : "resolved" === filter ? n.resolved : true))
    .filter((n) => !focusEl || n.el === focusEl);
  const openCount = notes.filter((n) => !n.resolved).length;
  // Pins are numbered in note order, open notes only.
  const pinned = notes.filter((n) => !n.resolved && n.pin && n.el);
  const numberOf = (n) => pinned.indexOf(n) + 1;

  // Draw the pins on the canvas while this panel is open.
  const pinKey = JSON.stringify([pinned.map((n) => [n.id, n.el, n.pin]), pinNow, state.selectedId]);
  useEffect(() => {
    const doc = canvasDoc && canvasDoc();
    if (!doc) {
      return undefined;
    }
    const list = pinned.map((n) => ({
      id: n.id,
      el: n.el,
      pin: n.pin,
      active: n.el === state.selectedId,
      /* translators: 1: pin number, 2: author, 3: note text */
      label: sprintf(
        __("Note %1$d by %2$s: %3$s", "blueprint-builder"),
        numberOf(n),
        n.authorName,
        String(n.text || "").slice(0, 80),
      ),
    }));
    if (pinNow) {
      list.push({
        id: "new",
        el: pinNow.el,
        pin: pinNow,
        isNew: true,
        label: __("Your new note goes here", "blueprint-builder"),
      });
    }
    return drawPins(doc, list, (p) => {
      dispatch({ type: "SELECT", id: p.el });
      setFilter("open");
      setTimeout(() => {
        const card = listRef.current && listRef.current.querySelector('[data-note="' + p.id + '"]');
        if (card) {
          card.scrollIntoView({ block: "nearest" });
          const b = card.querySelector("button");
          if (b) {
            b.focus();
          }
        }
      }, 50);
    });
  }, [pinKey]);

  const startPick = () => {
    const doc = canvasDoc && canvasDoc();
    if (!doc || !target) {
      return;
    }
    setPicking(true);
    pickPoint(doc, target.id).then((p) => {
      setPicking(false);
      if (p) {
        setPin({ el: target.id, x: p.x, y: p.y });
      }
    });
  };
  const add = (text) =>
    notesApi("", "POST", {
      text,
      el: target ? target.id : "",
      elLabel: target ? titleOf(target) : "",
      pin: pinNow ? { x: pinNow.x, y: pinNow.y } : undefined,
    })
      .then((list) => {
        setErr("");
        setNotes(list);
        setFilter("open");
        setPin(null);
      })
      .catch((e) => setErr((e && e.message) || __("Could not add the note.", "blueprint-builder")));
  const toggleEmails = (on) => {
    setEmails(on);
    wp.apiFetch({ path: "/bpb/v1/notes/prefs", method: "POST", data: { emails: on } })
      .then((r) => {
        config.notesPrefs = { emails: !!r.emails };
      })
      .catch(() => setEmails(!on));
  };
  return (
    <div className="bpb-notes">
      <div className="bpb-notes__new">
        <p className="bpb-field__help">
          {target
            ? /* translators: %s: element name */
              sprintf(__("New note on the selected %s:", "blueprint-builder"), titleOf(target))
            : __(
                "New note on the whole page (select an element first to pin a note to it):",
                "blueprint-builder",
              )}
        </p>
        <Composer
          people={people}
          placeholder={__(
            "Write a note… Type @ to mention someone (Ctrl+Enter to add)",
            "blueprint-builder",
          )}
          onSubmit={add}
        >
          {target && (
            <span className="bpb-note-pinpick">
              {pinNow ? (
                <>
                  <span className="bpb-note-pinpick__at">
                    <Icon name="pin" size={13} /> {__("Pinned to a spot", "blueprint-builder")}
                  </span>
                  <button type="button" className="bpb-link-btn" onClick={() => setPin(null)}>
                    {__("Remove pin", "blueprint-builder")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="bpb-link-btn"
                  onClick={startPick}
                  aria-pressed={picking}
                  disabled={picking}
                  title={__(
                    "Click the spot on the element. Enter pins to its middle, Escape cancels.",
                    "blueprint-builder",
                  )}
                >
                  <Icon name="pin" size={13} />{" "}
                  {picking
                    ? __("Click a spot on the element…", "blueprint-builder")
                    : __("Pin to a spot", "blueprint-builder")}
                </button>
              )}
            </span>
          )}
        </Composer>
        {picking && (
          <p className="bpb-field__help" role="status">
            {__(
              "Click the spot on the highlighted element. Enter pins it to the middle; Escape cancels.",
              "blueprint-builder",
            )}
          </p>
        )}
        {err && (
          <p className="bpb-field__help bpb-field__help--error" role="alert">
            {err}
          </p>
        )}
      </div>
      <div className="bpb-seg" role="group" aria-label={__("Show", "blueprint-builder")}>
        {[
          ["open", sprintf(__("Open (%d)", "blueprint-builder"), openCount)],
          ["resolved", __("Resolved", "blueprint-builder")],
          ["all", __("All", "blueprint-builder")],
        ].map(([k, l]) => (
          <button
            key={k}
            type="button"
            className={filter === k ? "is-active" : ""}
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
          >
            {l}
          </button>
        ))}
      </div>
      {focusEl && (
        <p className="bpb-field__help">
          {__("Showing notes for the selected element.", "blueprint-builder")}
        </p>
      )}
      <ul className="bpb-notes__list" ref={listRef}>
        {shown.length ? (
          shown
            .slice()
            .reverse()
            .map((n) => (
              <NoteCard
                key={n.id}
                note={n}
                number={numberOf(n)}
                people={people}
                onChange={setNotes}
                elements={state.elements}
                focused={n.el && n.el === state.selectedId}
              />
            ))
        ) : (
          <li className="bpb-empty-note">
            {"open" === filter
              ? __("No open notes. Nice.", "blueprint-builder")
              : __("No notes here.", "blueprint-builder")}
          </li>
        )}
      </ul>
      <label className="bpb-notes__emails">
        <input type="checkbox" checked={emails} onChange={(e) => toggleEmails(e.target.checked)} />
        <span>{__("Email me when someone mentions me in a note", "blueprint-builder")}</span>
      </label>
    </div>
  );
}
