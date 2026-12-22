/**
 * Copy and paste through the system clipboard, so elements copied in one
 * site's editor can be pasted into another's.
 *
 * Copy writes the element as Blueprint JSON (with a marker) to the system
 * clipboard, besides this browser's own copy. Paste reads the system
 * clipboard on a user gesture: the browser's paste event for Ctrl+V (no
 * permission prompt), or the async clipboard API for the Paste button and
 * menu item. A copy from this site pastes straight away; one from another
 * site goes to the server first (clipboard/import), which checks every
 * setting, drops widgets this site doesn't have and copies the images into
 * the media library. Without a Blueprint copy on the system clipboard the
 * browser's own copy is pasted, as before.
 */
import { wp } from "./wp";
import { config } from "./store";
import { toClipboardText, parseClipboardText } from "./clipboard-data";

export { MARKER, toClipboardText, parseClipboardText } from "./clipboard-data";

const { useRef, useEffect } = wp.element;
const { __, sprintf, _n } = wp.i18n;

const TIME_KEY = "bpb-clipboard-t";
const COPY_KEY = "bpb-clipboard-k";

/*
 * A random key this browser writes into its own copies. The "site" in pasted
 * text is only a claim anyone can write, so a paste skips the server's checks
 * (clipboard/import) only when it also carries this browser's key.
 */
function copyKey(create) {
  try {
    let k = window.localStorage.getItem(COPY_KEY) || "";
    if (!k && create && window.crypto && window.crypto.getRandomValues) {
      const a = new Uint32Array(4);
      window.crypto.getRandomValues(a);
      k = Array.from(a, (n) => n.toString(36)).join("");
      window.localStorage.setItem(COPY_KEY, k);
    }
    return k;
  } catch (e) {
    return "";
  }
}

export function siteId() {
  return String(
    (config.clipboard && config.clipboard.site) || window.location.origin || "",
  ).replace(/\/+$/, "");
}

function localTime() {
  try {
    return Number(window.localStorage.getItem(TIME_KEY)) || 0;
  } catch (e) {
    return 0;
  }
}

/** Write text to the system clipboard (async API, or the older copy command). */
export function writeText(text) {
  const legacy = () => {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    const back = document.activeElement;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {}
    ta.remove();
    if (back && back.focus) {
      back.focus();
    }
    return ok ? Promise.resolve() : Promise.reject(new Error("copy"));
  };
  if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
    return navigator.clipboard.writeText(text).catch(legacy);
  }
  return legacy();
}

/**
 * The paste bridge used by the editor.
 *
 * @param {Object}   o
 * @param {Function} o.paste Paste one element (id of the target, element) or this browser's copy (no element).
 * @param {Function} o.toast
 */
export function usePasteBridge(o) {
  const opts = useRef(o);
  opts.current = o;
  const pending = useRef(null);
  const watched = useRef(typeof WeakSet === "function" ? new WeakSet() : null);

  const insert = (id, list) => {
    // Each paste goes after the target, so paste the last first to keep their order.
    list
      .slice()
      .reverse()
      .forEach((el) => opts.current.paste(id, el));
  };

  const importForeign = (id, data) => {
    const { toast } = opts.current;
    toast(__("Pasting from another site…", "blueprint-builder"));
    return wp
      .apiFetch({
        path: "/bpb/v1/clipboard/import",
        method: "POST",
        data: { post_id: (config.post || {}).id, site: data.site, elements: data.elements },
      })
      .then((res) => {
        const els = (res && res.elements) || [];
        if (!els.length) {
          toast(
            __("Nothing to paste: this site has none of the copied widgets.", "blueprint-builder"),
            "error",
          );
          return;
        }
        insert(id, els);
        const notes = [];
        const dropped = (res && res.dropped) || [];
        if (dropped.length) {
          /* translators: 1: number of widgets, 2: their names */
          notes.push(
            sprintf(
              _n(
                "Left out %1$d widget this site doesn’t have (%2$s).",
                "Left out %1$d widgets this site doesn’t have (%2$s).",
                dropped.length,
                "blueprint-builder",
              ),
              dropped.length,
              Array.from(new Set(dropped)).join(", "),
            ),
          );
        }
        const img = (res && res.images) || {};
        if (img.added) {
          /* translators: %d: number of images */
          notes.push(
            sprintf(
              _n(
                "%d image added to the media library.",
                "%d images added to the media library.",
                img.added,
                "blueprint-builder",
              ),
              img.added,
            ),
          );
        }
        if (img.linked) {
          /* translators: %d: number of images */
          notes.push(
            sprintf(
              _n(
                "%d image still loads from the other site.",
                "%d images still load from the other site.",
                img.linked,
                "blueprint-builder",
              ),
              img.linked,
            ),
          );
        }
        toast(
          (dropped.length ? "" : __("Pasted from another site.", "blueprint-builder") + " ") +
            notes.join(" "),
          dropped.length ? "info" : "success",
        );
      })
      .catch((e) =>
        toast(
          (e && e.message) || __("Could not paste from the other site.", "blueprint-builder"),
          "error",
        ),
      );
  };

  const handleText = (id, text) => {
    const data = parseClipboardText(text);
    // Not a Blueprint copy, or older than this browser's own copy: paste that.
    if (!data || (data.t && data.t < localTime() - 1000)) {
      opts.current.paste(id);
      return;
    }
    const key = copyKey(false);
    if (data.site && data.site === siteId() && key && data.k === key) {
      insert(id, data.elements);
      return;
    }
    importForeign(id, data);
  };

  const onPaste = (e) => {
    const p = pending.current;
    if (!p) {
      return;
    }
    pending.current = null;
    clearTimeout(p.timer);
    e.preventDefault();
    const cd = e.clipboardData || window.clipboardData;
    handleText(p.id, cd ? cd.getData("text/plain") || cd.getData("text") : "");
  };

  const watch = (doc) => {
    if (!doc || (watched.current && watched.current.has(doc))) {
      return;
    }
    if (watched.current) {
      watched.current.add(doc);
    }
    doc.addEventListener("paste", onPaste);
  };

  useEffect(() => {
    watch(document);
  }, []);

  return {
    /** Copy elements to the system clipboard too. */
    copy(el) {
      const now = Date.now();
      try {
        window.localStorage.setItem(TIME_KEY, String(now));
      } catch (e) {}
      return writeText(toClipboardText([el], siteId(), now, copyKey(true))).catch(() => {});
    },
    /** Ctrl+V: wait for the browser's paste event (system clipboard); without one, paste this browser's copy. */
    fromKey(id) {
      if (pending.current) {
        clearTimeout(pending.current.timer);
      }
      const p = { id };
      p.timer = setTimeout(() => {
        if (pending.current === p) {
          pending.current = null;
          opts.current.paste(id);
        }
      }, 250);
      pending.current = p;
    },
    /** The Paste button or menu item: read the system clipboard (the browser may ask once). */
    fromButton(id) {
      if (!navigator.clipboard || !navigator.clipboard.readText || !window.isSecureContext) {
        opts.current.paste(id);
        return;
      }
      navigator.clipboard.readText().then(
        (t) => handleText(id, t),
        () => opts.current.paste(id),
      );
    },
    watch,
    handleText,
  };
}
