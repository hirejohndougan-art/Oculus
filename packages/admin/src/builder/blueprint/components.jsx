/**
 * Components in the editor: the property fields on a Component widget,
 * keeping its slot Boxes in sync, and the panel for defining a
 * component's properties while editing the component itself.
 */
import { wp } from "./wp";
import { config, useStore, titleOf, typeOf, settingsWithDefaults } from "./store";
import { REGISTRY } from "./controls";
import { Icon, Button, PanelSection } from "./ui";
import * as tree from "./tree";

const { useState, useEffect } = wp.element;
const { __, sprintf } = wp.i18n;

const PROP_CONTROL = {
  text: "text",
  textarea: "textarea",
  rich: "wysiwyg",
  image: "media",
  link: "url",
  icon: "icon",
  color: "color",
  toggle: "switch",
};
const PROP_BINDS = {
  text: ["text", "textarea"],
  textarea: ["textarea", "text", "wysiwyg"],
  rich: ["wysiwyg", "textarea"],
  image: ["media"],
  link: ["url"],
  icon: ["icon"],
  color: ["color"],
  toggle: [],
};
const PROP_LABELS = {
  text: __("Text", "blueprint-builder"),
  textarea: __("Long text", "blueprint-builder"),
  rich: __("Rich text", "blueprint-builder"),
  image: __("Image", "blueprint-builder"),
  link: __("Link", "blueprint-builder"),
  icon: __("Icon", "blueprint-builder"),
  color: __("Color", "blueprint-builder"),
  toggle: __("Show / hide", "blueprint-builder"),
};

export function componentsMap() {
  return config.components && !Array.isArray(config.components) ? config.components : {};
}

/** A fill Box for one slot of a component instance. */
export function newFill(name) {
  return {
    id: tree.uid(),
    elType: "container",
    settings: {
      _slot: name,
      content_width: "full",
      padding: { top: 0, right: 0, bottom: 0, left: 0, unit: "px", linked: true },
    },
    elements: [],
  };
}

/** The Properties field of the Component widget. */
export function ComponentPropsControl({ value, onChange, settings, el }) {
  const { state, dispatch } = useStore();
  const comp = componentsMap()[String(settings.component_id || "")];
  const v = value && "object" === typeof value && !Array.isArray(value) ? value : {};

  // Keep one fill Box per slot in the instance.
  const slots = comp ? comp.slots || [] : [];
  useEffect(() => {
    if (!el || !comp) {
      return;
    }
    const live = tree.find(state.elements, el.id);
    if (!live) {
      return;
    }
    const kids = live.el.elements || [];
    const have = kids.map((k) => (k.settings || {})._slot);
    const missing = slots.filter((s) => !have.includes(s));
    if (!missing.length) {
      return;
    }
    const next = tree.update(state.elements, el.id, (e) => ({
      ...e,
      elements: [...(e.elements || []), ...missing.map(newFill)],
    }));
    dispatch({
      type: "SET_ELEMENTS",
      elements: next,
      key: "slots:" + el.id,
      label: __("Set up component slots", "blueprint-builder"),
    });
  }, [el && el.id, settings.component_id, slots.join(",")]);

  if (!comp) {
    return null;
  }
  const set = (id, val) => {
    const next = { ...v };
    if (undefined === val || "" === val) {
      delete next[id];
    } else {
      next[id] = val;
    }
    onChange(Object.keys(next).length ? next : undefined);
  };
  return (
    <div className="bpb-comp-props">
      {(comp.variants || []).length > 0 && (
        <div className="bpb-field">
          <div className="bpb-field__label">
            <label htmlFor="bpb-comp-variant">{__("Variant", "blueprint-builder")}</label>
          </div>
          <div className="bpb-field__control">
            <select
              id="bpb-comp-variant"
              className="bpb-select"
              value={v.__variant || ""}
              onChange={(e) => set("__variant", e.target.value)}
            >
              <option value="">{__("Default", "blueprint-builder")}</option>
              {comp.variants.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </div>
          <p className="bpb-field__help">
            {__(
              "A variant sets several properties at once. Fields you fill in below still win.",
              "blueprint-builder",
            )}
          </p>
        </div>
      )}
      {(comp.props || []).length ? (
        comp.props.map((p) => {
          const Comp = REGISTRY[PROP_CONTROL[p.type]] || REGISTRY.text;
          const fid = "bpb-prop-" + p.id;
          const control = { name: p.id, type: PROP_CONTROL[p.type], label: p.label };
          const val = "toggle" === p.type && undefined === v[p.id] ? p.default : v[p.id];
          return (
            <div
              className={
                "bpb-field" +
                (["switch", "color", "icon"].includes(control.type) ? " bpb-field--inline" : "")
              }
              key={p.id}
            >
              <div className="bpb-field__label">
                <label htmlFor={fid}>{p.label}</label>
              </div>
              <div className="bpb-field__control">
                <Comp
                  id={fid}
                  control={control}
                  value={val}
                  onChange={(x) => set(p.id, "toggle" === p.type ? x || "no" : x)}
                  settings={{}}
                />
              </div>
              {p.help && <p className="bpb-field__help">{p.help}</p>}
            </div>
          );
        })
      ) : (
        <p className="bpb-field__help">
          {__(
            "This component has no editable properties yet. Open it to add some.",
            "blueprint-builder",
          )}
        </p>
      )}
      {slots.length > 0 && (
        <p className="bpb-field__help">
          {/* translators: %s: list of slot names */}
          {sprintf(
            __(
              "Slots: %s. Drag widgets into the dashed areas on the page to fill them.",
              "blueprint-builder",
            ),
            slots.join(", "),
          )}
        </p>
      )}
      <a className="bpb-link-btn" href={comp.editUrl} target="_blank" rel="noopener noreferrer">
        {__("Edit the component design", "blueprint-builder")}
      </a>
    </div>
  );
}

// The Component widget's Properties field.
REGISTRY.component_props = ComponentPropsControl;

/** The Component panel shown while editing a component's design. */
export function ComponentDesignPanel() {
  const { state } = useStore();
  const [props, setProps] = useState(
    Array.isArray(config.componentProps) ? config.componentProps : [],
  );
  const [variants, setVariants] = useState(
    Array.isArray(config.componentVariants) ? config.componentVariants : [],
  );
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  // Every widget in the design, with the fields a property can bind to.
  const targets = [];
  tree.walk(state.elements, (el) => {
    const t = typeOf(el);
    if (!t) {
      return;
    }
    const s = settingsWithDefaults(el);
    const sn = String(s.title || s.text || s.editor || s.button_text || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 30);
    targets.push({
      el,
      label: titleOf(el) + (sn ? " — " + sn : ""),
      controls: (t.controls || []).filter((c) => c.tab !== "advanced" && !c.responsive_of),
    });
  });
  const slots = [];
  tree.walk(state.elements, (el) => {
    const n = "container" === el.elType && (el.settings || {})._slot;
    if (n && !slots.includes(n)) {
      slots.push(n);
    }
  });

  const update = (i, patch) => {
    const next = props.slice();
    next[i] = { ...next[i], ...patch };
    setProps(next);
    setDirty(true);
  };
  const save = () => {
    setBusy(true);
    wp.apiFetch({
      path: "/bpb/v1/components/" + config.post.id + "/props",
      method: "POST",
      data: { props, variants },
    })
      .then((res) => {
        setBusy(false);
        setDirty(false);
        setProps(res.props);
        setVariants(res.variants || []);
        config.componentProps = res.props;
        config.componentVariants = res.variants || [];
        config.components = res.components;
        setMsg(__("Properties saved.", "blueprint-builder"));
      })
      .catch((e) => {
        setBusy(false);
        setMsg((e && e.message) || __("Could not save.", "blueprint-builder"));
      });
  };

  return (
    <div className="bpb-comp-design">
      <p className="bpb-field__help bpb-comp-design__intro">
        {__(
          "This is a component. Design it here; every page that uses it updates when you save. Properties let each use change chosen fields (like a title or link) without touching the design.",
          "blueprint-builder",
        )}
      </p>
      <PanelSection
        title={sprintf(__("Properties (%d)", "blueprint-builder"), props.length)}
        initialOpen
      >
        {props.map((p, i) => {
          const target = targets.find((t) => t.el.id === p.el);
          const fields = target
            ? target.controls.filter((c) => (PROP_BINDS[p.type] || []).includes(c.type))
            : [];
          return (
            <div className="bpb-var-row" key={p.id || i}>
              <div className="bpb-var-row__head">
                <input
                  className="bpb-input"
                  value={p.label}
                  onChange={(e) => update(i, { label: e.target.value })}
                  aria-label={__("Property name", "blueprint-builder")}
                  placeholder={__("Name shown to editors", "blueprint-builder")}
                />
                <button
                  type="button"
                  className="bpb-icon-btn bpb-icon-btn--danger"
                  aria-label={__("Remove property", "blueprint-builder")}
                  onClick={() => {
                    setProps(props.filter((_, j) => j !== i));
                    setDirty(true);
                  }}
                >
                  <Icon name="trash" size={13} />
                </button>
              </div>
              <div className="bpb-comp-design__grid">
                <label>
                  {__("Type", "blueprint-builder")}
                  <select
                    className="bpb-select"
                    value={p.type}
                    onChange={(e) => update(i, { type: e.target.value, setting: "" })}
                  >
                    {Object.keys(PROP_LABELS).map((k) => (
                      <option key={k} value={k}>
                        {PROP_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {__("Element", "blueprint-builder")}
                  <select
                    className="bpb-select"
                    value={p.el || ""}
                    onChange={(e) => update(i, { el: e.target.value, setting: "" })}
                  >
                    <option value="">{__("— Choose —", "blueprint-builder")}</option>
                    {targets.map((t) => (
                      <option key={t.el.id} value={t.el.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                {"toggle" !== p.type ? (
                  <label>
                    {__("Field", "blueprint-builder")}
                    <select
                      className="bpb-select"
                      value={p.setting || ""}
                      onChange={(e) => update(i, { setting: e.target.value })}
                      disabled={!target}
                    >
                      <option value="">
                        {fields.length || !target
                          ? __("— Choose —", "blueprint-builder")
                          : __("No matching fields", "blueprint-builder")}
                      </option>
                      {fields.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.label || c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="bpb-comp-design__check">
                    <input
                      type="checkbox"
                      checked={"yes" === p.default}
                      onChange={(e) => update(i, { default: e.target.checked ? "yes" : "" })}
                    />{" "}
                    {__("Shown by default", "blueprint-builder")}
                  </label>
                )}
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className="bpb-btn bpb-btn--secondary bpb-btn--sm"
          onClick={() => {
            const sel = state.selectedId ? tree.find(state.elements, state.selectedId) : null;
            setProps([
              ...props,
              {
                id: "p" + tree.uid().toLowerCase(),
                label: "",
                type: "text",
                el: sel && "widget" === sel.el.elType ? sel.el.id : "",
                setting: "",
                default: "yes",
              },
            ]);
            setDirty(true);
          }}
        >
          + {__("Add property", "blueprint-builder")}
        </button>
        <p className="bpb-field__help">
          {__(
            "Tip: select a widget on the canvas first and the new property points at it.",
            "blueprint-builder",
          )}
        </p>
        <div className="bpb-var-actions">
          <Button
            variant="primary"
            className="bpb-btn--sm"
            onClick={save}
            disabled={busy || !dirty}
          >
            {busy ? __("Saving…", "blueprint-builder") : __("Save properties", "blueprint-builder")}
          </Button>
          {msg && (
            <span className="bpb-field__help" role="status">
              {msg}
            </span>
          )}
        </div>
      </PanelSection>
      <PanelSection
        title={sprintf(__("Variants (%d)", "blueprint-builder"), variants.length)}
        initialOpen={variants.length > 0}
      >
        <p className="bpb-field__help">
          {__(
            "A variant is a named set of property values, like Primary and Secondary. Each page that uses the component can pick one.",
            "blueprint-builder",
          )}
        </p>
        {variants.map((vr, i) => {
          const setV = (patch) => {
            const next = variants.slice();
            next[i] = { ...next[i], ...patch };
            setVariants(next);
            setDirty(true);
          };
          const vals = vr.values && !Array.isArray(vr.values) ? vr.values : {};
          return (
            <div className="bpb-var-row" key={vr.id || i}>
              <div className="bpb-var-row__head">
                <input
                  className="bpb-input"
                  value={vr.name}
                  onChange={(e) => setV({ name: e.target.value })}
                  aria-label={__("Variant name", "blueprint-builder")}
                  placeholder={__("Variant name", "blueprint-builder")}
                />
                <button
                  type="button"
                  className="bpb-icon-btn bpb-icon-btn--danger"
                  aria-label={__("Remove variant", "blueprint-builder")}
                  onClick={() => {
                    setVariants(variants.filter((_, j) => j !== i));
                    setDirty(true);
                  }}
                >
                  <Icon name="trash" size={13} />
                </button>
              </div>
              {props
                .filter((p) => p.label)
                .map((p) => {
                  const Comp = REGISTRY[PROP_CONTROL[p.type]] || REGISTRY.text;
                  const control = { name: p.id, type: PROP_CONTROL[p.type], label: p.label };
                  const fid = "bpb-vr-" + i + "-" + p.id;
                  return (
                    <div
                      className={
                        "bpb-field" +
                        (["switch", "color", "icon"].includes(control.type)
                          ? " bpb-field--inline"
                          : "")
                      }
                      key={p.id}
                    >
                      <div className="bpb-field__label">
                        <label htmlFor={fid}>{p.label}</label>
                      </div>
                      <div className="bpb-field__control">
                        <Comp
                          id={fid}
                          control={control}
                          value={vals[p.id]}
                          settings={{}}
                          onChange={(x) => {
                            const nv = { ...vals };
                            if (undefined === x || "" === x) {
                              delete nv[p.id];
                            } else {
                              nv[p.id] = x;
                            }
                            setV({ values: nv });
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          );
        })}
        <button
          type="button"
          className="bpb-btn bpb-btn--secondary bpb-btn--sm"
          onClick={() => {
            setVariants([
              ...variants,
              { id: "v" + tree.uid().toLowerCase(), name: "", values: {} },
            ]);
            setDirty(true);
          }}
          disabled={!props.length}
        >
          + {__("Add variant", "blueprint-builder")}
        </button>
        {!props.length && (
          <p className="bpb-field__help">{__("Add a property first.", "blueprint-builder")}</p>
        )}
        <div className="bpb-var-actions">
          <Button
            variant="primary"
            className="bpb-btn--sm"
            onClick={save}
            disabled={busy || !dirty}
          >
            {busy ? __("Saving…", "blueprint-builder") : __("Save", "blueprint-builder")}
          </Button>
        </div>
      </PanelSection>
      <PanelSection
        title={sprintf(__("Slots (%d)", "blueprint-builder"), slots.length)}
        initialOpen={slots.length > 0}
      >
        {slots.length ? (
          <ul className="bpb-comp-design__slots">
            {slots.map((s) => (
              <li key={s}>
                <code>{s}</code>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="bpb-field__help">
          {__(
            "To add a slot, select a Box in the design and give it a name under Advanced › Component slot. Each page then fills that Box with its own content; anything in it here is the default.",
            "blueprint-builder",
          )}
        </p>
      </PanelSection>
    </div>
  );
}
