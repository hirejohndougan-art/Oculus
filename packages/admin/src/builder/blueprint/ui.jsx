/**
 * Small shared UI pieces for the editor.
 */
import { wp } from "./wp";
import { config } from "./store";

const { useState, useEffect, useRef } = wp.element;

/** Icon from the server icon set (trusted markup). */
export function Icon({ name, size = 18, className = "" }) {
  const inner = (config.icons && config.icons[name]) || UI_ICONS[name] || "";
  return (
    <svg
      className={"bpb-ui-icon " + className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
}

/** Editor-only icons. */
export const UI_ICONS = {
  desktop: '<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M8 20h8M12 16v4"/>',
  tablet: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M11 18h2"/>',
  mobile: '<rect x="7" y="3" width="10" height="18" rx="1.5"/><path d="M11 18h2"/>',
  widescreen: '<rect x="2" y="4" width="20" height="12" rx="1"/><path d="M7 20h10M12 16v4"/>',
  laptop: '<rect x="4" y="5" width="16" height="10" rx="1"/><path d="M2 19h20l-2-4H4z"/>',
  tablet_extra: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M18 11v2"/>',
  mobile_extra: '<rect x="3" y="7" width="18" height="10" rx="1.5"/><path d="M18 11v2"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>',
  navigator: '<path d="M4 6h16M8 12h12M12 18h8"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff:
    '<path d="M4 4l16 16"/><path d="M9.9 5.2A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.1 6.9C3.6 8.6 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  expandAll: '<path d="M7 9l5-5 5 5"/><path d="M7 15l5 5 5-5"/>',
  collapseAll: '<path d="M7 4l5 5 5-5"/><path d="M7 20l5-5 5 5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
  drag: '<circle cx="9" cy="6" r="1.3" fill="currentColor"/><circle cx="15" cy="6" r="1.3" fill="currentColor"/><circle cx="9" cy="12" r="1.3" fill="currentColor"/><circle cx="15" cy="12" r="1.3" fill="currentColor"/><circle cx="9" cy="18" r="1.3" fill="currentColor"/><circle cx="15" cy="18" r="1.3" fill="currentColor"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  link2:
    '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
  unlink: '<path d="M10 14a4 4 0 005.7 0l1.5-1.5M14 10a4 4 0 00-5.7 0L6.8 11.5M4 4l16 16"/>',
  eyedropper:
    '<path d="M14.5 4.5l5 5M13 6l5 5-9 9H4v-5z"/><path d="M16 3.5a2.1 2.1 0 013 3l-1.5 1.5-3-3z"/>',
  globe2:
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18"/>',
  sparkle:
    '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  note: '<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M8 9h8M8 12h5"/>',
  page: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  external2: '<path d="M14 5h5v5M19 5l-8 8M18 14v5H5V6h5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  chevronRight: '<path d="M9 6l6 6-6 6"/>',
  chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
  keyboard:
    '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  pin: '<path d="M12 21s-6-5.6-6-11a6 6 0 0112 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  brush: '<path d="M14 4l6 6-8 8H6v-6z"/><path d="M4 20l2-2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  database:
    '<ellipse cx="12" cy="5.5" rx="7.5" ry="3"/><path d="M4.5 5.5v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6M4.5 11.5v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  folder:
    '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>',
  outlines:
    '<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3 2.5"/><rect x="8" y="8" width="8" height="8" rx="1" stroke-dasharray="2.5 2"/>',
  rotate:
    '<rect x="7" y="3" width="10" height="16" rx="1.5" transform="rotate(-30 12 11)"/><path d="M3 15a9 9 0 0 0 7 6M21 9a9 9 0 0 0-7-6"/><path d="M8 21l2 0 0-2M16 3l-2 0 0 2"/>',
  widgets:
    '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
};

export function Button({
  children,
  onClick,
  variant = "secondary",
  label,
  disabled,
  className = "",
  title,
  type = "button",
  pressed,
}) {
  return (
    <button
      type={type}
      className={"bpb-btn bpb-btn--" + variant + " " + className}
      onClick={onClick}
      aria-label={label}
      title={title || label}
      disabled={disabled}
      aria-pressed={undefined === pressed ? undefined : !!pressed}
    >
      {children}
    </button>
  );
}

/*
 * Ribbon buttons can ask for one panel section to open (for example "Global colors"
 * in Site Settings). The section may not be on screen yet, so the request waits
 * until a section with that title mounts.
 */
let pendingSection = null;
export function openSection(title) {
  pendingSection = title;
  window.dispatchEvent(new window.CustomEvent("bpb-open-section", { detail: title }));
}

/** Collapsible panel section. */
export function PanelSection({ title, initialOpen = false, children }) {
  const [open, setOpen] = useState(() => initialOpen || pendingSection === title);
  const ref = useRef(null);
  useEffect(() => {
    const show = () => {
      pendingSection = null;
      setOpen(true);
      window.setTimeout(
        () =>
          ref.current &&
          ref.current.scrollIntoView &&
          ref.current.scrollIntoView({ block: "start", behavior: "smooth" }),
        60,
      );
    };
    if (pendingSection === title) {
      show();
    }
    const h = (e) => e.detail === title && show();
    window.addEventListener("bpb-open-section", h);
    return () => window.removeEventListener("bpb-open-section", h);
  }, [title]);
  return (
    <div ref={ref} className={"bpb-psection" + (open ? " is-open" : "")}>
      <button
        type="button"
        className="bpb-psection__head"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>{title}</span>
        <Icon name={open ? "chevronDown" : "chevronRight"} size={16} />
      </button>
      {open && <div className="bpb-psection__body">{children}</div>}
    </div>
  );
}

/** Closes when clicking outside. */
export function useOutside(ref, onClose, active) {
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    function h(e) {
      if (ref.current && !ref.current.contains(e.target)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [active]);
}

export function Popover({ open, onClose, children, className = "" }) {
  const ref = useRef(null);
  useOutside(ref, onClose, open);
  if (!open) {
    return null;
  }
  return (
    <div className={"bpb-popover " + className} ref={ref} role="dialog">
      {children}
    </div>
  );
}
