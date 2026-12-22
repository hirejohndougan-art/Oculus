/**
 * "Check before publishing": runs the accessibility audit in the canvas and
 * the server checks (alt text, link and button names, heading order, images
 * over 1 MB), then lists any errors with "Show me" and, when allowed,
 * "Publish anyway".
 */
import { wp } from "./wp";
import { config, useStore, titleOf } from "./store";
import { Button } from "./ui";
import { A11Y_STRINGS } from "./a11y";
import { gateIssues, canPublishAnyway } from "./publish-gate";
import * as tree from "./tree";

const { useEffect, useRef } = wp.element;
const { __, sprintf, _n } = wp.i18n;
const apiFetch = wp.apiFetch;

/**
 * Collect the problems that stop a publish.
 *
 * @param {Object} canvas   Canvas API (may be null, e.g. in the style book).
 * @param {Array}  elements The layout being published.
 * @return {Promise<Array>} Blocking issues (empty when all is well).
 */
export function runPublishCheck(canvas, elements) {
  let audit = [];
  try {
    audit = canvas && canvas.audit ? canvas.audit(A11Y_STRINGS) || [] : [];
  } catch (e) {
    audit = [];
  }
  // What Oculus's own check stops a publish for (the ADA lock), said once: the canvas's contrast is the same finding.
  const own = (
    config.checkElements ? config.checkElements(elements, (config.post || {}).templateType) : []
  )
    .filter((i) => "error" === i.level)
    .map((i) => ({ ...i, stop: true }));
  const said = new Set(own.map((i) => i.id));
  audit = audit.filter((i) => !("contrast" === i.code && said.has(i.id)));
  return (
    apiFetch({
      path: "/bpb/v1/publish-check",
      method: "POST",
      data: { post_id: config.post.id, elements },
    })
      .then((res) => [...own, ...gateIssues(audit, (res && res.issues) || [])])
      // If the server check can't run, the canvas checks still count.
      .catch(() => [...own, ...gateIssues(audit, [])])
  );
}

const MAX_SHOWN = 40;

/**
 * @param {Object}   props
 * @param {Array}    props.issues   Blocking issues.
 * @param {boolean}  props.blocked  The server refused the publish (no "Publish anyway").
 * @param {string}   props.label    "Publish" or "Update".
 * @param {Function} props.onAnyway Publish anyway.
 * @param {Function} props.onCancel Go back to editing.
 */
export function PublishCheckDialog({ issues, blocked, label, onAnyway, onCancel }) {
  const { state, dispatch } = useStore();
  const box = useRef(null);
  const first = useRef(null);
  const may = !blocked && canPublishAnyway(config);
  useEffect(() => {
    const prev = document.activeElement;
    if (first.current) {
      first.current.focus();
    }
    const key = (e) => {
      if ("Escape" === e.key) {
        e.stopPropagation();
        onCancel();
      } else if ("Tab" === e.key && box.current) {
        // Keep keyboard focus inside the dialog.
        const f = box.current.querySelectorAll("button:not([disabled]), a[href]");
        if (f.length && e.shiftKey && document.activeElement === f[0]) {
          e.preventDefault();
          f[f.length - 1].focus();
        } else if (f.length && !e.shiftKey && document.activeElement === f[f.length - 1]) {
          e.preventDefault();
          f[0].focus();
        }
      }
    };
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      if (prev && prev.focus && document.body.contains(prev)) {
        prev.focus();
      }
    };
  }, []);

  const showMe = (id) => {
    onCancel();
    dispatch({ type: "SELECT", id });
  };
  const n = issues.length;
  return (
    <div className="bpb-modal" role="presentation">
      <div
        className="bpb-modal__box bpb-pubcheck"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="bpb-pubcheck-title"
        aria-describedby="bpb-pubcheck-desc"
        ref={box}
      >
        <div className="bpb-modal__head">
          <h2 id="bpb-pubcheck-title">
            {/* translators: %d: number of problems */}
            {sprintf(
              _n(
                "%d problem to fix before publishing",
                "%d problems to fix before publishing",
                n,
                "blueprint-builder",
              ),
              n,
            )}
          </h2>
        </div>
        <div className="bpb-modal__body">
          <p id="bpb-pubcheck-desc" className="bpb-pubcheck__intro">
            {may
              ? __(
                  "Look at these before publishing. Fix them first, or publish anyway.",
                  "blueprint-builder",
                )
              : __("These have to be fixed before this can be published.", "blueprint-builder")}
          </p>
          <ul className="bpb-pubcheck__list">
            {issues.slice(0, MAX_SHOWN).map((i, k) => {
              const found = i.id ? tree.find(state.elements, i.id) : null;
              return (
                <li key={k} className="bpb-pubcheck__item">
                  <div>
                    {found && <strong>{titleOf(found.el)}</strong>}
                    <p>{i.msg}</p>
                    {i.text && <q>{i.text}</q>}
                  </div>
                  {found && (
                    /* translators: %s: element name */
                    <Button
                      variant="ghost"
                      className="bpb-btn--sm"
                      onClick={() => showMe(i.id)}
                      label={sprintf(__("Show me the %s", "blueprint-builder"), titleOf(found.el))}
                    >
                      {__("Show me", "blueprint-builder")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {n > MAX_SHOWN && (
            <p className="bpb-field__help">
              {sprintf(
                __(
                  "+ %d more. Open Review › Accessibility for the full list.",
                  "blueprint-builder",
                ),
                n - MAX_SHOWN,
              )}
            </p>
          )}
        </div>
        <div className="bpb-modal__foot">
          <button type="button" ref={first} className="bpb-btn bpb-btn--primary" onClick={onCancel}>
            {__("Go back and fix", "blueprint-builder")}
          </button>
          {may && (
            /* translators: %s: "Publish" or "Update" */
            <Button variant="secondary" onClick={onAnyway} disabled={state.saving}>
              {sprintf(__("%s anyway", "blueprint-builder"), label)}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
