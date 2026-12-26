/**
 * Marking what a standard page always keeps (S-1030): on a page the site
 * made itself nothing says which element is, say, its contact details, so
 * the chosen element's panel asks, by the names not used yet. A mark is
 * saved with the page and can be taken back until it is published. Ours;
 * panels.jsx calls it.
 */
import { keptNow } from "./kept";
import { config } from "./store";

/** The note on an element the page keeps, or the question about one that could be. */
export function KeepAs({ el, state, dispatch, several }) {
  const { kept, toKeep = [], keepAsk, templateType } = config.post;
  const mine = keptNow(kept, state.elements).find((k) => k.id === el.id);
  const mark = (name) => {
    config.post = config.keep(config.post, state.elements, el.id, name);
    // The page has something to save, as after any change.
    dispatch({ type: "SET_TITLE", title: state.title });
  };
  if (mine) {
    return (
      <div className="bpb-lock-note" role="note">
        <span aria-hidden="true">🔒</span>
        <span>
          {mine.why}
          {mine.undo && (
            <button type="button" className="bpb-keep__undo" onClick={() => mark()}>
              {mine.undo}
            </button>
          )}
        </span>
      </div>
    );
  }
  // Not for a header or footer opened in place, nor several elements at once.
  if (!toKeep.length || !config.keep || templateType || several) {
    return null;
  }
  return (
    <div className="bpb-keep" role="group" aria-labelledby="bpb-keep-ask">
      <p id="bpb-keep-ask">{keepAsk}</p>
      {toKeep.map((part) => (
        <button
          key={part.name}
          type="button"
          className="bpb-btn bpb-btn--secondary"
          onClick={() => mark(part.name)}
        >
          {part.label}
        </button>
      ))}
    </div>
  );
}
