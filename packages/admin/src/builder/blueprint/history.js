/**
 * Undo/redo history (pure, no WordPress). Each step keeps a snapshot of the
 * three things the editor can change: the element tree, the Page Settings
 * and the Site Settings (kit). Snapshots share unchanged objects, so they
 * cost little.
 *
 * past entries are { elements, pageSettings, kit, label, time }: the state
 * before a change and the name of the change that followed it.
 *
 * Site Settings are site-wide and have their own save. Saving them is a
 * checkpoint (see kitCheckpoint): what was saved is now live on every page,
 * so Undo no longer steps Site Settings back past it.
 */
import { find } from "./tree";

export const HISTORY_LIMIT = 100;
const COALESCE_MS = 900;
const PARTS = ["elements", "pageSettings", "kit"];

const same = (a, b) => PARTS.every((k) => a[k] === b[k]);
const docChanged = (a, b) => a.elements !== b.elements || a.pageSettings !== b.pageSettings;

function snap(s, label, time) {
  return { elements: s.elements, pageSettings: s.pageSettings, kit: s.kit, label, time };
}

/**
 * Apply a change (any of elements, pageSettings, kit) as one undo step.
 * Changes with the same key within a short time join one step (typing,
 * dragging a slider).
 */
export function record(state, next, key, label, now = Date.now()) {
  const merged = { ...state, ...next };
  if (same(merged, state)) {
    return state;
  }
  // Typing on the canvas is one undo step however long it takes (its key names the editing session).
  const coalesce =
    key &&
    key === state.lastKey &&
    (now - state.lastTime < COALESCE_MS || 0 === key.indexOf("inline:"));
  const past = coalesce
    ? state.past
    : [...state.past, snap(state, label || "Changed layout", now)].slice(-HISTORY_LIMIT);
  const out = { ...merged, past, future: [], lastKey: key || null, lastTime: now };
  if (docChanged(merged, state)) {
    out.dirty = true;
  }
  if (merged.kit !== state.kit) {
    out.kitDirty = merged.kit !== state.kitSaved;
  }
  if (merged.elements !== state.elements) {
    const multi =
      state.multi && state.multi.length ? state.multi.filter((x) => find(merged.elements, x)) : [];
    out.multi = multi.length > 1 ? multi : [];
  }
  if (state.kitCheckpoint && state.kitCheckpoint.at > state.past.length) {
    // A new edit after undoing past the checkpoint drops the redo steps it sat in.
    out.kitCheckpoint = null;
  }
  return out;
}

/** All states in time order, the labels between them and the index of the current one. */
export function timeline(state) {
  const states = [...state.past, state, ...state.future].map((e) => ({
    elements: e.elements,
    pageSettings: e.pageSettings,
    kit: e.kit,
  }));
  const labels = [...state.past.map((e) => e.label), ...state.future.map((e) => e.label)];
  const times = [...state.past.map((e) => e.time), ...state.future.map((e) => e.time)];
  return { states, labels, times, current: state.past.length };
}

function fromTimeline(state, states, labels, times, k) {
  return {
    past: states.slice(0, k).map((s, i) => snap(s, labels[i], times[i])),
    future: states.slice(k + 1).map((s, j) => snap(s, labels[k + j], times[k + j])),
  };
}

/** Jump anywhere in the undo timeline. */
export function jumpTo(state, k) {
  const { states, labels, times, current } = timeline(state);
  if (k < 0 || k >= states.length || k === current) {
    return state;
  }
  const target = states[k];
  const out = {
    ...state,
    ...target,
    ...fromTimeline(state, states, labels, times, k),
    lastKey: null,
    kitDirty: target.kit !== state.kitSaved,
    selectedId: find(target.elements, state.selectedId) ? state.selectedId : null,
  };
  if (docChanged(target, state)) {
    out.dirty = true;
  }
  if (target.elements !== state.elements) {
    const multi = (state.multi || []).filter((x) => find(target.elements, x));
    out.multi = multi.length > 1 ? multi : [];
  }
  return out;
}

/**
 * Put one kit into every step of the history, then drop steps that no
 * longer change anything (they only changed Site Settings). Labels stay
 * with the changes they describe.
 */
export function rebaseKit(state, kit) {
  const { states, labels, times, current } = timeline(state);
  const list = states.map((s, i) => ({ s: { ...s, kit }, label: labels[i], time: times[i] }));
  let k = current;
  for (let i = 0; i < list.length - 1;) {
    if (!same(list[i].s, list[i + 1].s)) {
      i++;
      continue;
    }
    if (i + 1 <= k) {
      // Drop the earlier copy; the change into it now leads to the later one.
      list.splice(i, 1);
      k--;
    } else {
      // Ahead of the current state: drop the later copy and keep the next change's label.
      const nextLabel = list[i + 1].label;
      const nextTime = list[i + 1].time;
      list.splice(i + 1, 1);
      list[i] = { ...list[i], label: nextLabel, time: nextTime };
    }
  }
  return {
    ...state,
    kit,
    ...fromTimeline(
      state,
      list.map((x) => x.s),
      list.map((x) => x.label),
      list.map((x) => x.time),
      k,
    ),
    lastKey: null,
  };
}

/**
 * Site Settings were saved: they are live on every page now. The saved kit
 * becomes the kit of every step, so Undo and Redo only move the page and
 * its Page Settings from here on. The checkpoint is remembered so History
 * can show where it happened.
 */
export function kitCheckpoint(state, savedKit, now = Date.now()) {
  const out = rebaseKit(state, savedKit);
  return {
    ...out,
    kitSaved: savedKit,
    kitDirty: false,
    kitCheckpoint: { at: out.past.length, time: now },
  };
}
