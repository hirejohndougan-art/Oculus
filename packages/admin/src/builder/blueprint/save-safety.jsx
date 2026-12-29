/**
 * Saving safety: autosave, a local backup in the browser, the restore
 * prompt, the working draft of a live page, and the save-conflict dialog.
 *
 * App calls useSaveSafety() once and wires its few hooks into its save():
 *   saveData( status, extra )  extra fields for /bpb/v1/save (target, base versions, force)
 *   saved( res, changedSince ) after a successful save
 *   conflict( e, retry )       when the save was refused because the page changed elsewhere
 * and renders `chip` in the ribbon and `ui` (restore bar, conflict dialog) in the app.
 *
 * A header or footer opened in place from a page (App's openDoc) gets the
 * same safety: App calls beforeDoc() before switching, loadDoc( doc ) after
 * fetching it, and leaveDoc() when going back to the page. Each post keeps
 * its own versions, draft, browser backup and autosave.
 */
import { wp } from "./wp";
import { config } from "./store";
import { Button } from "./ui";

const { useState, useEffect, useRef } = wp.element;
const { __, sprintf } = wp.i18n;
const apiFetch = wp.apiFetch;

const LIVE = ["publish", "private"];

/* Browser storage can be blocked or full; every access is guarded. */
function readJSON(key) {
  try {
    return JSON.parse(window.localStorage.getItem(key) || "null");
  } catch (e) {
    return null;
  }
}
function writeJSON(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {}
}
function removeKey(key) {
  try {
    window.localStorage.removeItem(key);
  } catch (e) {}
}

/** "just now", "2 min ago", "3 h ago", or a date. */
export function relTime(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) {
    return __("just now", "blueprint-builder");
  }
  if (s < 3600) {
    /* translators: %d: minutes */
    return sprintf(__("%d min ago", "blueprint-builder"), Math.max(1, Math.round(s / 60)));
  }
  if (s < 86400) {
    /* translators: %d: hours */
    return sprintf(__("%d h ago", "blueprint-builder"), Math.round(s / 3600));
  }
  return new Date(ms).toLocaleDateString();
}

function clock(ms) {
  const d = new Date(ms);
  const today = new Date().toDateString() === d.toDateString();
  const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return today ? t : d.toLocaleDateString() + " " + t;
}

const snapshot = (elements, pageSettings, title) =>
  JSON.stringify([elements || [], pageSettings || {}, title || ""]);

/** Template types that keep a working draft while live (shown around many pages). */
const DRAFT_TEMPLATES = ["header", "footer"];

/**
 * The newest autosave or browser backup worth offering for a post, or null.
 * Worth it: newer than the version opened (made on top of it, or later than
 * its save) and different from it.
 */
export function pickRestore({ autosave, local, base, savedAt, loaded }) {
  const sameBase = (b) => !!b && b.live === base.live && (b.draft || "") === (base.draft || "");
  const candidates = [];
  if (autosave) {
    const a = autosave;
    candidates.push({
      time: Date.parse(a.time) || 0,
      elements: a.elements,
      pageSettings: a.pageSettings,
      title: a.title,
      base: { live: a.baseLive, draft: a.baseDraft },
      from: "server",
    });
  }
  if (local && Array.isArray(local.elements)) {
    candidates.push({ ...local, from: "local" });
  }
  const usable = candidates.filter(
    (c) =>
      (sameBase(c.base) || c.time > savedAt) &&
      snapshot(c.elements, c.pageSettings, c.title) !== loaded,
  );
  usable.sort((a, b) => b.time - a.time);
  return usable.length ? { ...usable[0], changedSince: !sameBase(usable[0].base) } : null;
}

export function useSaveSafety({ state, stateRef, dispatch, toast, docModeRef }) {
  const S = config.saving || {};
  const pageId = (config.post || {}).id;
  const userId = (config.user || {}).id || 0;
  const keyFor = (id) => "bpb-backup:" + id + ":" + userId;

  // Versions each save is based on, per post (a header opened in place has its own).
  const versions = useRef({ [pageId]: { live: "", draft: "", ...(S.versions || {}) } });
  const [draft, setDraft] = useState(S.draft || null);
  const [savedAt, setSavedAt] = useState(() => Date.parse(S.savedAt || "") || 0);
  const [autoAt, setAutoAt] = useState(0);
  const [autoBusy, setAutoBusy] = useState(false);
  const [autoFailed, setAutoFailed] = useState(false);
  // The last save was made by itself (Oculus, S-2950).
  const [byItself, setByItself] = useState(false);
  // The last save was refused.
  const [trouble, setTrouble] = useState(false);
  const refused = () => setTrouble(true);
  const [offer, setOffer] = useState(null);
  const [clash, setClash] = useState(null);
  const [, setTick] = useState(0);
  const lastAuto = useRef("");
  const changedAt = useRef(0);
  const loaded = useRef(snapshot(config.elements, config.pageSettings, (config.post || {}).title));
  // The page's own save state while a header or footer is open in place.
  const pageSaved = useRef(null);

  const inDoc = () => !!(docModeRef && docModeRef.current);
  const postId = () => (config.post || {}).id;
  const base = () => versions.current[postId()] || { live: "", draft: "" };
  /** Pages, posts, headers and footers keep a working draft while live; other templates save straight away. */
  const draftType = () => {
    const tt = (config.post || {}).templateType || "";
    return !tt || DRAFT_TEMPLATES.includes(tt);
  };
  /** On a live page, header or footer, "Save draft" keeps a working copy. */
  const draftsOn = (status) => LIVE.includes(status || stateRef.current.status) && draftType();
  const isPart = () => inDoc() || !!(config.post || {}).templateType;

  /** Offer to restore unsaved changes of the post now open, if there are any. */
  const offerRestore = (id, saving, at) => {
    const o = pickRestore({
      autosave: saving.autosave,
      local: readJSON(keyFor(id)),
      base: versions.current[id] || {},
      savedAt: at,
      loaded: loaded.current,
    });
    if (o) {
      setOffer(o);
    } else {
      setOffer(null);
      removeKey(keyFor(id)); // Nothing new in it.
    }
    if (saving.liveChanged) {
      toast(
        isPart()
          ? __(
              "The live header or footer was changed after this draft was saved. You'll be asked before the draft replaces those changes.",
              "blueprint-builder",
            )
          : __(
              "The live page was changed after this draft was saved. You'll be asked before the draft replaces those changes.",
              "blueprint-builder",
            ),
        "info",
      );
    }
  };

  /* ---- restore prompt, once, when the editor opens ---- */
  useEffect(() => {
    offerRestore(pageId, S, savedAt);
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  /* ---- local backup, written shortly after each change ---- */
  const writeBackup = (id) => {
    const s = stateRef.current;
    if (s.dirty && id === postId()) {
      writeJSON(keyFor(id), {
        time: Date.now(),
        elements: s.elements,
        pageSettings: s.pageSettings,
        title: s.title,
        base: { ...(versions.current[id] || {}) },
      });
    }
  };
  useEffect(() => {
    if (!state.dirty) {
      return;
    }
    changedAt.current = Date.now();
    const id = postId();
    const write = () => writeBackup(id);
    const t = setTimeout(write, 1200);
    // Closing the tab or a crash shouldn't lose the last second of work.
    window.addEventListener("pagehide", write);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pagehide", write);
    };
  }, [state.elements, state.pageSettings, state.title, state.dirty]);

  /* ---- server autosave every ~minute while there are unsaved changes ---- */
  const autosave = () => {
    const s = stateRef.current;
    if (!s.dirty || s.saving) {
      return Promise.resolve(false);
    }
    const snap = snapshot(s.elements, s.pageSettings, s.title);
    if (snap === lastAuto.current) {
      return Promise.resolve(false);
    }
    setAutoBusy(true);
    const id = postId();
    const b = versions.current[id] || {};
    return apiFetch({
      path: "/bpb/v1/autosave",
      method: "POST",
      data: {
        post_id: id,
        elements: s.elements,
        page_settings: s.pageSettings,
        title: s.title,
        base_live: b.live || "",
        base_draft: b.draft || "",
      },
    })
      .then(() => {
        if (id !== postId()) {
          setAutoBusy(false);
          return true; // Went back to the page meanwhile.
        }
        lastAuto.current = snap;
        setAutoAt(Date.now());
        setAutoFailed(false);
        setAutoBusy(false);
        return true;
      })
      .catch(() => {
        setAutoFailed(true);
        setAutoBusy(false);
        return false;
      });
  };
  const autosaveRef = useRef(autosave);
  autosaveRef.current = autosave;
  useEffect(() => {
    const ms = Math.max(15, Number(S.interval) || 60) * 1000;
    const t = setInterval(() => autosaveRef.current(), ms);
    // For tests and support: run an autosave now.
    window.BPBSaveSafety = {
      autosaveNow: () => autosaveRef.current(),
      versions: () => ({ ...base() }),
    };
    return () => clearInterval(t);
  }, []);

  /* ---- hooks for App's save ---- */

  const saveData = (status, extra = {}) => {
    const b = base();
    const toDraft = "draft" === status && draftsOn();
    return {
      status: toDraft ? "" : status || "",
      target: toDraft ? "draft" : "",
      base_live: b.live || "",
      base_draft: b.draft || "",
      ...(extra.force ? { force: 1 } : {}),
    };
  };

  // changedSince: the user kept editing while the save was in flight, so keep
  // the browser backup and let autosave pick up the newer edits.
  const saved = (res, changedSince = false, itself = false) => {
    setByItself(itself);
    setTrouble(false);
    if (res && res.versions) {
      versions.current[postId()] = { ...res.versions };
    }
    setDraft(res && res.draft ? res.draft : null);
    setSavedAt(Date.now());
    lastAuto.current = "";
    setAutoAt(0);
    setAutoFailed(false);
    setOffer(null);
    if (!changedSince) {
      removeKey(keyFor(postId()));
    }
  };

  const savedMessage = (res) => {
    if (res && "draft" === res.target) {
      return isPart()
        ? __(
            "Draft saved. Visitors still see the live header or footer; Preview shows the draft.",
            "blueprint-builder",
          )
        : __("Draft saved. Visitors still see the live page.", "blueprint-builder");
    }
    return null;
  };

  /** Put a server copy ({ elements, pageSettings, title, versions, draft }) into the editor, undoable. */
  const load = (copy, label) => {
    // One undo step for the layout and its page settings (same key joins them).
    const key = "load-copy:" + Date.now();
    // Oculus: what the page keeps is as it is in this copy, and what the server has is never refused.
    if (copy.post) {
      config.post = { ...config.post, ...copy.post };
    }
    dispatch({ type: "SET_ELEMENTS", elements: copy.elements || [], label, key, asSaved: true });
    dispatch({
      type: "REPLACE_PAGE_SETTINGS",
      settings: copy.pageSettings && !Array.isArray(copy.pageSettings) ? copy.pageSettings : {},
      key,
      label,
    });
    if ("string" === typeof copy.title && copy.title) {
      dispatch({ type: "SET_TITLE", title: copy.title });
    }
    if (copy.versions) {
      versions.current[postId()] = { ...copy.versions };
    }
    setDraft(copy.draft || null);
    dispatch({ type: "SAVE_DONE" }); // It matches the server now.
  };

  const isConflict = (e) => !!e && "bpb_conflict" === e.code;

  /** Ask what to do about a conflict. retry() saves again with force. Resolves like a save. */
  const conflict = (e, retry) => new Promise((resolve) => setClash({ e, retry, resolve }));

  const discardDraft = () => {
    // eslint-disable-next-line no-alert
    if (
      !window.confirm(
        __(
          "Discard the draft and go back to the live version? The draft changes will be lost.",
          "blueprint-builder",
        ),
      )
    ) {
      return Promise.resolve(false);
    }
    const b = base();
    const id = postId();
    return apiFetch({
      path: "/bpb/v1/draft?post_id=" + id + "&base_draft=" + encodeURIComponent(b.draft || ""),
      method: "DELETE",
    })
      .then((copy) => {
        load(copy, __("Discarded the draft", "blueprint-builder"));
        setSavedAt(Date.now());
        removeKey(keyFor(id));
        setOffer(null);
        toast(
          __("Draft discarded. You're editing the live version.", "blueprint-builder"),
          "success",
        );
        return true;
      })
      .catch((err) => {
        if (isConflict(err)) {
          return conflict(err, () =>
            apiFetch({ path: "/bpb/v1/draft?post_id=" + id, method: "DELETE" }).then((copy) => {
              load(copy, __("Discarded the draft", "blueprint-builder"));
              return true;
            }),
          );
        }
        toast(
          (err && err.message) || __("Could not discard the draft.", "blueprint-builder"),
          "error",
        );
        return false;
      });
  };

  /** Before a header or footer opens in place: keep the page's unsaved work and save state. */
  const beforeDoc = () => {
    if (inDoc()) {
      return; // Switching from one header or footer to another (already saved or discarded).
    }
    writeBackup(postId());
    pageSaved.current = {
      draft,
      savedAt,
      autoAt,
      lastAuto: lastAuto.current,
      loaded: loaded.current,
      offer,
    };
  };

  /** A header or footer was opened in place: its own versions, draft, and restore prompt. */
  const loadDoc = (doc) => {
    if (!doc || !doc.id) {
      return;
    }
    const sv = doc.saving || {};
    versions.current[doc.id] = { live: "", draft: "", ...(sv.versions || doc.versions || {}) };
    loaded.current = snapshot(doc.elements, doc.pageSettings, doc.title);
    const at = Date.parse(sv.savedAt || "") || 0;
    setDraft(sv.draft || null);
    setSavedAt(at);
    setAutoAt(0);
    setAutoFailed(false);
    lastAuto.current = "";
    offerRestore(doc.id, sv, at);
  };

  /** Back to the page: its save state as it was. */
  const leaveDoc = () => {
    const p = pageSaved.current;
    pageSaved.current = null;
    if (!p) {
      return;
    }
    setDraft(p.draft);
    setSavedAt(p.savedAt);
    setAutoAt(p.autoAt);
    setAutoFailed(false);
    lastAuto.current = p.lastAuto;
    loaded.current = p.loaded;
    setOffer(p.offer);
  };

  /** "Discard" when leaving a header or footer: drop its browser backup and autosave too. */
  const dropUnsaved = () => {
    const id = postId();
    removeKey(keyFor(id));
    setOffer(null);
    apiFetch({ path: "/bpb/v1/autosave?post_id=" + id, method: "DELETE" }).catch(() => {});
  };

  /* ---- what the ribbon shows ---- */

  const live = LIVE.includes(state.status) && draftType();
  const hasDraft = !!draft && live;
  let saveText;
  let saveTip = "";
  if (state.saving || autoBusy) {
    saveText = __("Saving…", "blueprint-builder");
  } else if (state.dirty && autoAt && changedAt.current <= autoAt && !autoFailed) {
    /* translators: %s: how long ago, e.g. "2 min ago" */
    saveText = sprintf(__("Autosaved %s", "blueprint-builder"), relTime(autoAt));
    saveTip = __(
      "A backup of your changes is kept. Save to keep them for good.",
      "blueprint-builder",
    );
  } else if (state.dirty) {
    saveText = config.savesItself && !trouble
      ? __("Saving in a moment…", "blueprint-builder")
      : __("Changes not saved", "blueprint-builder");
    saveTip = autoFailed
      ? __("Autosave failed. Check your connection, then save.", "blueprint-builder")
      : __("Your changes are backed up in this browser until you save.", "blueprint-builder");
  } else if (savedAt && byItself) {
    /* translators: %s: the time, e.g. "8:02 PM" */
    saveText = sprintf(__("Saved by itself, %s", "blueprint-builder"), clock(savedAt));
    saveTip = __("Visitors see nothing of it until you publish.", "blueprint-builder");
  } else if (savedAt) {
    /* translators: %s: how long ago, e.g. "2 min ago" */
    saveText = sprintf(__("Saved %s", "blueprint-builder"), relTime(savedAt));
  } else {
    saveText = "";
  }
  let liveText = "";
  let liveTip = "";
  if (hasDraft) {
    liveText = __("Draft changes not live yet", "blueprint-builder");
    /* translators: 1: user name, 2: time */
    liveTip = sprintf(
      __(
        "Draft saved by %1$s at %2$s. Visitors see the live version until you click Update.",
        "blueprint-builder",
      ),
      draft.name,
      clock(Date.parse(draft.time)),
    );
  } else if (live) {
    liveText = __("Live", "blueprint-builder");
    liveTip = __(
      "Visitors see the last version you published. Save draft keeps changes private until you click Update.",
      "blueprint-builder",
    );
  }

  const chip = (
    <span className="bpb-savestate" aria-live="polite">
      {liveText && (
        <span className={"bpb-savestate__live" + (hasDraft ? " is-draft" : "")} title={liveTip}>
          {liveText}
        </span>
      )}
      {saveText && (
        <span
          className={
            "bpb-savestate__auto" +
            (state.dirty && !autoAt ? " is-unsaved" : "") +
            (autoFailed ? " is-failed" : "")
          }
          title={saveTip}
        >
          {saveText}
        </span>
      )}
    </span>
  );

  /* ---- restore bar and conflict dialog ---- */

  const restore = () => {
    const o = offer;
    setOffer(null);
    // One undo step for the layout and its page settings (same key joins them).
    const key = "restore-unsaved:" + Date.now();
    const label = __("Restored unsaved changes", "blueprint-builder");
    dispatch({ type: "SET_ELEMENTS", elements: o.elements || [], label, key });
    if (o.pageSettings && !Array.isArray(o.pageSettings)) {
      dispatch({ type: "REPLACE_PAGE_SETTINGS", settings: o.pageSettings, key, label });
    }
    if (o.title && o.title !== stateRef.current.title) {
      dispatch({ type: "SET_TITLE", title: o.title });
    }
    toast(
      __("Changes restored. Save to keep them; Undo takes them out again.", "blueprint-builder"),
      "success",
    );
  };

  const discard = () => dropUnsaved();

  const clashTime = clash && clash.e.data && clash.e.data.time ? Date.parse(clash.e.data.time) : 0;
  const ui = (
    <>
      {offer && (
        <div
          className="bpb-restore"
          role="region"
          aria-label={__("Unsaved changes", "blueprint-builder")}
        >
          <div className="bpb-restore__text">
            {/* translators: %s: date and time */}
            <strong>
              {sprintf(
                __("You have unsaved changes from %s. Restore them?", "blueprint-builder"),
                clock(offer.time),
              )}
            </strong>
            {offer.changedSince && (
              <span>
                {__(
                  "The page has been saved since then. If you restore and save, that newer version is replaced.",
                  "blueprint-builder",
                )}
              </span>
            )}
          </div>
          <div className="bpb-restore__btns">
            <Button variant="primary" className="bpb-btn--sm" onClick={restore}>
              {__("Restore", "blueprint-builder")}
            </Button>
            <Button variant="secondary" className="bpb-btn--sm" onClick={discard}>
              {__("Discard", "blueprint-builder")}
            </Button>
          </div>
        </div>
      )}
      {clash && (
        <div className="bpb-modal" role="presentation">
          <div
            className="bpb-modal__box bpb-modal__box--small"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="bpb-clash-title"
            aria-describedby="bpb-clash-text"
          >
            <div className="bpb-modal__head">
              <h2 id="bpb-clash-title">
                {isPart()
                  ? __("This header or footer changed somewhere else", "blueprint-builder")
                  : __("This page changed somewhere else", "blueprint-builder")}
              </h2>
            </div>
            <div className="bpb-modal__body" id="bpb-clash-text">
              <p>
                {clash.e.message}
                {clashTime ? " (" + clock(clashTime) + ")" : ""}
              </p>
              <p>
                {__(
                  "Saving now would replace that version with yours. Load their version to see it first (Undo brings your changes back), or keep yours.",
                  "blueprint-builder",
                )}
              </p>
            </div>
            <div className="bpb-modal__foot">
              <Button
                variant="ghost"
                onClick={() => {
                  clash.resolve(false);
                  setClash(null);
                }}
              >
                {__("Cancel", "blueprint-builder")}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  const c = clash;
                  setClash(null);
                  if (c.e.data && c.e.data.current) {
                    load(c.e.data.current, __("Loaded the newer version", "blueprint-builder"));
                    toast(
                      __(
                        "Loaded their version. Undo brings your changes back.",
                        "blueprint-builder",
                      ),
                      "info",
                    );
                  }
                  c.resolve(false);
                }}
              >
                {__("Reload their version", "blueprint-builder")}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  const c = clash;
                  setClash(null);
                  Promise.resolve(c.retry()).then(c.resolve, () => c.resolve(false));
                }}
              >
                {__("Keep mine and overwrite", "blueprint-builder")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  return {
    saveData,
    saved,
    refused,
    savedMessage,
    isConflict,
    conflict,
    discardDraft,
    beforeDoc,
    loadDoc,
    leaveDoc,
    dropUnsaved,
    draftsOn,
    hasDraft,
    chip,
    ui,
  };
}
