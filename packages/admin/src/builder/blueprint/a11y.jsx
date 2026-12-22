/**
 * Accessibility checker panel: runs the canvas audit and lists issues.
 */
import { wp } from "./wp";
import { config, useStore, titleOf } from "./store";
import { Icon, Button } from "./ui";
import * as tree from "./tree";

const { useState, useEffect, useRef } = wp.element;
const { __, sprintf } = wp.i18n;

/** Messages for the canvas audit (also used by the publish check). */
export const A11Y_STRINGS = {
  imgAlt: __(
    "Image has no alt text. Describe it, or mark it decorative (empty alt) in the image settings.",
    "blueprint-builder",
  ),
  imgAltBad: __(
    "Alt text looks like a file name or placeholder. Describe what the image shows.",
    "blueprint-builder",
  ),
  /* translators: 1: previous heading level, 2: this heading level */
  headingSkip: __(
    "Heading level jumps from %1 to %2. Screen reader users navigate by headings; don’t skip levels.",
    "blueprint-builder",
  ),
  headingEmpty: __("Empty heading.", "blueprint-builder"),
  /* translators: %d: number of H1 headings */
  h1Many: __(
    "This page has %d H1 headings. Use one H1 for the page’s main title.",
    "blueprint-builder",
  ),
  h1None: __(
    "No H1 heading on the page. Give the main title the H1 level (or show the page title).",
    "blueprint-builder",
  ),
  linkName: __(
    "Link has no text a screen reader can announce. Add text or an aria-label.",
    "blueprint-builder",
  ),
  buttonName: __("Button has no accessible name. Add text or an aria-label.", "blueprint-builder"),
  /* translators: %s: the link text */
  vague: __(
    "Link text “%s” doesn’t say where it goes. Use words that make sense on their own.",
    "blueprint-builder",
  ),
  blank: __(
    "Opens a new tab. Consider telling visitors (e.g. “opens in a new tab”).",
    "blueprint-builder",
  ),
  label: __("Form field has no label.", "blueprint-builder"),
  autoplay: __(
    "Video autoplays with sound. Mute it or let visitors start it.",
    "blueprint-builder",
  ),
  iframe: __("Embedded frame has no title.", "blueprint-builder"),
  /* translators: 1: contrast ratio, 2: required ratio */
  contrast: __(
    "Low text contrast %1:1 (needs %2:1). Darken the text or lighten the background.",
    "blueprint-builder",
  ),
};

const LEVELS = {
  error: __("Error", "blueprint-builder"),
  warning: __("Warning", "blueprint-builder"),
  notice: __("Tip", "blueprint-builder"),
};

export function A11yPanel({ canvas }) {
  const { state, dispatch } = useStore();
  const [issues, setIssues] = useState(null);
  const stateRef = useRef(state.elements);
  stateRef.current = state.elements;
  const run = () => {
    const api = canvas();
    // Oculus's own check too, the one that decides at publishing; its contrast is by the settings, so the canvas's isn't said twice.
    const own = config.checkElements
      ? config.checkElements(stateRef.current, (config.post || {}).templateType)
      : [];
    const seen = new Set(own.map((i) => i.id));
    const audit = api && api.audit ? api.audit(A11Y_STRINGS) : [];
    setIssues([
      ...own,
      ...audit.filter((i) => "h1-none" !== i.code && !("contrast" === i.code && seen.has(i.id))),
    ]);
  };
  // Re-check after edits settle.
  useEffect(() => {
    const t = setTimeout(run, 900);
    return () => clearTimeout(t);
  }, [state.elements, state.kit, state.renderTick]);

  if (null === issues) {
    return <p className="bpb-empty-note">{__("Checking…", "blueprint-builder")}</p>;
  }
  const counts = { error: 0, warning: 0, notice: 0 };
  issues.forEach((i) => counts[i.level]++);
  const order = { error: 0, warning: 1, notice: 2 };
  return (
    <div className="bpb-a11y">
      <div className="bpb-a11y__sum">
        {Object.keys(counts).map((k) => (
          <span key={k} className={"bpb-a11y__count is-" + k}>
            <strong>{counts[k]}</strong> {LEVELS[k]}
          </span>
        ))}
        <Button variant="ghost" className="bpb-btn--sm" onClick={run}>
          {__("Check again", "blueprint-builder")}
        </Button>
      </div>
      <p className="bpb-field__help">
        {__(
          "Automatic checks catch common problems (alt text, headings, contrast, labels). They can’t catch everything; also try the page with a keyboard and a screen reader.",
          "blueprint-builder",
        )}
      </p>
      {issues.length ? (
        <ul className="bpb-a11y__list">
          {issues
            .slice()
            .sort((a, b) => order[a.level] - order[b.level])
            .map((i, n) => {
              const found = i.id ? tree.find(state.elements, i.id) : null;
              return (
                <li key={n} className={"bpb-a11y__item is-" + i.level}>
                  <span className="bpb-a11y__level">{LEVELS[i.level]}</span>
                  <p>{i.msg}</p>
                  {i.text && <q>{i.text}</q>}
                  {found && (
                    <button
                      type="button"
                      className="bpb-link-btn"
                      onClick={() => dispatch({ type: "SELECT", id: i.id })}
                    >
                      {/* translators: %s: element name */}
                      {sprintf(__("Go to %s", "blueprint-builder"), titleOf(found.el))}
                    </button>
                  )}
                </li>
              );
            })}
        </ul>
      ) : (
        <p className="bpb-a11y__ok">
          <Icon name="check" size={16} />{" "}
          {__("No problems found by the automatic checks.", "blueprint-builder")}
        </p>
      )}
    </div>
  );
}
