/**
 * The Storage screen (T-133c1, D-290; on T-133b's routes): the
 * organization's rooms, shelves and containers as a tree, each added and
 * changed in place, and its container profiles. A container (a box, a
 * folder, a drawer) has a type, an indicator, a barcode and a profile.
 * Staff-only: the server answers 403 to anyone who can't view records on
 * any site, and decides who may change what. Saving a location sends the
 * whole location as read with the person's changes, so nothing the form
 * doesn't show (an outside location's agent) is lost.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { CareDueLazy } from "../care/lazy";
import frame from "../frame/Frame.module.css";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { EmptyPicture } from "../icons/EmptyPicture";
import { BarcodeFinder, containerPath } from "./Container";
import {
  CONTAINER_TYPES,
  STORAGE_KEY,
  STORAGE_NOT_PERMITTED,
  saveLocation,
  saveProfile,
  sizeText,
  useStorage,
  type ContainerProfile,
  type LocationFields,
  type StorageLocation,
  type StorageView,
} from "./queries";
import { t } from "../i18n";
import { SetLabels } from "./Labels";

/** The server's problems as words: each issue's message, or the general text. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return t("admin.storage.storage.you_may_not_change_storage");
    if (error.status === 412) return t("admin.storage.storage.someone_else_saved_this_since_you");
    const issues = error.body.issues;
    if (Array.isArray(issues)) {
      const words = issues
        .map((i) =>
          typeof i === "object" && i !== null ? (i as { message?: unknown }).message : null,
        )
        .filter((m): m is string => typeof m === "string");
      if (words.length > 0) return words.join(" ");
    }
  }
  return problemText(error);
}

const KIND_LABELS: Readonly<Record<StorageLocation["kind"], string>> = {
  get storage() {
    return t("admin.storage.storage.storage");
  },
  get display() {
    return t("admin.storage.storage.on_display");
  },
  get external() {
    return t("admin.storage.storage.outside_the_organization");
  },
};

type Editing =
  | { readonly mode: "edit"; readonly id: string }
  | { readonly mode: "add"; readonly parentId: string | null }
  | null;

export function StorageScreen() {
  const storage = useStorage();
  const [editing, setEditing] = useState<Editing>(null);
  const view = storage.data;
  const childrenOf = useMemo(() => byParent(view?.locations ?? []), [view]);
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.storage.storage.storage")}</h1>
          <p className={frame.lead}>{t("admin.storage.storage.rooms_shelves_and_the_boxes")}</p>
        </div>
      </div>
      {storage.error === null ? null : (
        <Note tone="amber" alert>
          {storage.error instanceof ApiError && storage.error.status === 403
            ? STORAGE_NOT_PERMITTED()
            : problemText(storage.error)}
        </Note>
      )}
      {view === undefined ? (
        storage.error === null ? (
          <p role="status">{t("admin.storage.storage.loading")}</p>
        ) : null
      ) : (
        <>
          <CareDueLazy />
          <BarcodeFinder />
          <SetLabels />
          <h2 className={styles.sectionTitle}>{t("admin.storage.storage.locations")}</h2>
          {view.locations.length === 0 && editing === null ? (
            <>
              <EmptyPicture icons={["archive-box", "barcode-label", "hourglass"]} />
              <p className={styles.empty}>{t("admin.storage.storage.no_rooms_or_shelves_yet")}</p>
            </>
          ) : null}
          <LocationList
            view={view}
            childrenOf={childrenOf}
            parentId={null}
            editing={editing}
            setEditing={setEditing}
          />
          {editing?.mode === "add" && editing.parentId === null ? (
            <LocationForm
              view={view}
              parentId={null}
              onDone={() => {
                setEditing(null);
              }}
            />
          ) : (
            <div className={styles.actions}>
              <Button
                variant="secondary"
                onPress={() => {
                  setEditing({ mode: "add", parentId: null });
                }}
              >
                {t("admin.storage.storage.add_a_room_or_outside")}
              </Button>
            </div>
          )}
          <Profiles view={view} />
        </>
      )}
    </>
  );
}

function byName(a: StorageLocation, b: StorageLocation): number {
  return a.name.localeCompare(b.name, "en", { numeric: true });
}

/**
 * The locations directly in each place (null: the top), by name: gathered
 * once, so the tree never looks through every location for each one (S-1886).
 */
export function byParent(
  locations: StorageView["locations"],
): ReadonlyMap<string | null, readonly StorageLocation[]> {
  const out = new Map<string | null, StorageLocation[]>();
  for (const { location } of locations) {
    const parent = location.parentId ?? null;
    const there = out.get(parent);
    if (there === undefined) out.set(parent, [location]);
    else there.push(location);
  }
  for (const there of out.values()) there.sort(byName);
  return out;
}

/** "Box · 12 · barcode INV-12 · Hollinger 15 x 10 x 5" for a container. */
export function containerText(location: StorageLocation, view: StorageView): string {
  const parts: string[] = [];
  if (location.containerType !== undefined) parts.push(location.containerType);
  if (location.indicator !== undefined) parts.push(location.indicator);
  if (location.barcode !== undefined)
    parts.push(t("admin.storage.storage.barcode_barcode", { barcode: location.barcode }));
  const profile = view.profiles.find((p) => p.profile.id === location.profileId)?.profile;
  if (profile !== undefined) parts.push(`${profile.name} (${sizeText(profile)})`);
  return parts.join(" · ");
}

function LocationList(props: {
  readonly view: StorageView;
  readonly childrenOf: ReadonlyMap<string | null, readonly StorageLocation[]>;
  readonly parentId: string | null;
  readonly editing: Editing;
  readonly setEditing: (e: Editing) => void;
}) {
  const { view, editing, setEditing } = props;
  const here = props.childrenOf.get(props.parentId) ?? [];
  if (here.length === 0) return null;
  const levels = view.levels.levels;
  return (
    <ul
      className={styles.parts}
      aria-label={props.parentId === null ? t("admin.storage.storage.locations") : undefined}
    >
      {here.map((l) => {
        const level = l.level === undefined ? undefined : levels[l.level];
        const details = l.container === true ? containerText(l, view) : "";
        return (
          <li key={l.id}>
            {editing?.mode === "edit" && editing.id === l.id ? (
              <LocationForm
                view={view}
                existing={l}
                onDone={() => {
                  setEditing(null);
                }}
              />
            ) : (
              <div className={styles.entry}>
                <strong>
                  <TextLink href={containerPath(l.id)}>{l.name}</TextLink>
                </strong>{" "}
                <span className={styles.meta}>
                  {[
                    level ?? KIND_LABELS[l.kind],
                    l.container === true ? "container" : null,
                    details,
                  ]
                    .filter((t) => t !== null && t !== "")
                    .join(" · ")}
                </span>{" "}
                <Button
                  variant="link"
                  onPress={() => {
                    setEditing({ mode: "edit", id: l.id });
                  }}
                >
                  {t("admin.storage.storage.change")}{" "}
                  <span className="visually-hidden">{l.name}</span>
                </Button>
                {l.kind === "external" ? null : (
                  <>
                    {" "}
                    <Button
                      variant="link"
                      onPress={() => {
                        setEditing({ mode: "add", parentId: l.id });
                      }}
                    >
                      {t("admin.storage.storage.add_inside")}{" "}
                      <span className="visually-hidden">{l.name}</span>
                    </Button>
                  </>
                )}
              </div>
            )}
            <LocationList {...props} parentId={l.id} />
            {editing?.mode === "add" && editing.parentId === l.id ? (
              <LocationForm
                view={view}
                parentId={l.id}
                onDone={() => {
                  setEditing(null);
                }}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Form(props: { readonly title: string; readonly children: ReactNode }) {
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{props.title}</legend>
      {props.children}
    </fieldset>
  );
}

/** Text, or undefined when empty (an optional field left out). */
function given(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * The location to send: the one read (so fields the form doesn't show stay),
 * with the form's values; empty ones left out, and a container's own fields
 * only on a container.
 */
export function locationToSave(
  existing: StorageLocation | undefined,
  form: {
    readonly kind: StorageLocation["kind"];
    readonly name: string;
    readonly level: string;
    readonly parentId: string | null;
    readonly container: boolean;
    readonly containerType: string;
    readonly indicator: string;
    readonly barcode: string;
    readonly profileId: string;
    readonly environment: string;
    readonly security: string;
    readonly note: string;
  },
): LocationFields {
  // Fields the form doesn't own (any a later version adds) are kept as read.
  const owned = new Set([
    "id",
    "organizationId",
    "name",
    "level",
    "parentId",
    "container",
    "containerType",
    "indicator",
    "barcode",
    "profileId",
    "environment",
    "security",
    "note",
    "agentId",
  ]);
  const kept: Record<string, unknown> = {};
  if (existing !== undefined) {
    for (const [key, value] of Object.entries(existing)) if (!owned.has(key)) kept[key] = value;
  }
  const out: Record<string, unknown> = { ...kept, kind: form.kind, name: form.name.trim() };
  if (form.kind !== "external") {
    if (form.level !== "") out.level = Number(form.level);
    if (form.parentId !== null) out.parentId = form.parentId;
    if (form.container) {
      out.container = true;
      const fields = {
        containerType: given(form.containerType),
        indicator: given(form.indicator),
        barcode: given(form.barcode),
        profileId: given(form.profileId),
      };
      for (const [key, value] of Object.entries(fields)) if (value !== undefined) out[key] = value;
    }
    // Its keeper's when it is outside, so only on the organization's own places (S-634).
    for (const key of ["environment", "security"] as const) {
      const value = given(form[key]);
      if (value !== undefined) out[key] = value;
    }
  } else if (existing?.agentId !== undefined) {
    out.agentId = existing.agentId;
  }
  const note = given(form.note);
  if (note !== undefined) out.note = note;
  return out as unknown as LocationFields;
}

function LocationForm(props: {
  readonly view: StorageView;
  readonly existing?: StorageLocation;
  readonly parentId?: string | null;
  readonly onDone: () => void;
}) {
  const { view } = props;
  // As it was when the form opened, with the version that goes with it: read
  // again meanwhile (a profile saved below), the newer version with this
  // older text would write over a colleague's change unseen (S-1885).
  const [read] = useState(() => ({
    location: props.existing,
    version: view.locations.find((l) => l.location.id === props.existing?.id)?.version ?? 0,
  }));
  const existing = read.location;
  const queries = useQueryClient();
  const parentId = existing === undefined ? (props.parentId ?? null) : (existing.parentId ?? null);
  const parent = view.locations.find((l) => l.location.id === parentId)?.location;
  const levels = view.levels.levels;
  const lowest = parent?.level === undefined ? 0 : parent.level + 1;
  const levelOptions = levels
    .map((name, i) => ({ id: String(i), label: name }))
    .filter((o) => Number(o.id) >= lowest);
  const [kind, setKind] = useState<StorageLocation["kind"]>(
    existing?.kind ?? parent?.kind ?? "storage",
  );
  const [name, setName] = useState(existing?.name ?? "");
  const [level, setLevel] = useState(
    existing?.level === undefined ? (levelOptions[0]?.id ?? "") : String(existing.level),
  );
  const [container, setContainer] = useState(existing?.container === true);
  const [containerType, setContainerType] = useState(existing?.containerType ?? "");
  const [indicator, setIndicator] = useState(existing?.indicator ?? "");
  const [barcode, setBarcode] = useState(existing?.barcode ?? "");
  const [profileId, setProfileId] = useState(existing?.profileId ?? "");
  const [environment, setEnvironment] = useState(existing?.environment ?? "");
  const [security, setSecurity] = useState(existing?.security ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      const location = locationToSave(existing, {
        kind,
        name,
        level,
        parentId,
        container,
        containerType,
        indicator,
        barcode,
        profileId,
        environment,
        security,
        note,
      });
      await saveLocation(existing?.id ?? null, location, read.version);
      await queries.invalidateQueries({ queryKey: STORAGE_KEY });
      props.onDone();
    } catch (error) {
      setProblem(errorText(error));
      // Opened again, the form then holds what is saved now.
      if (error instanceof ApiError && error.status === 412) {
        await queries.invalidateQueries({ queryKey: STORAGE_KEY });
      }
    } finally {
      setBusy(false);
    }
  }

  const title =
    existing !== undefined
      ? t("admin.storage.storage.change_existing", { existing: existing.name })
      : parent === undefined
        ? t("admin.storage.storage.a_new_room_or_outside_place")
        : t("admin.storage.storage.a_new_place_inside_parent", { parent: parent.name });
  return (
    <Form title={title}>
      {parent === undefined && existing === undefined ? (
        <Choice
          label={t("admin.storage.storage.kind")}
          value={kind}
          options={Object.entries(KIND_LABELS).map(([id, label]) => ({ id, label }))}
          onChange={(v) => {
            setKind(v as StorageLocation["kind"]);
          }}
        />
      ) : null}
      <TextInput
        label={t("admin.storage.storage.name")}
        value={name}
        onChange={setName}
        maxLength={200}
        isRequired
      />
      {kind === "external" ? null : (
        <>
          <Choice
            label={t("admin.storage.storage.level")}
            value={level}
            options={levelOptions}
            onChange={setLevel}
          />
          <Choice
            label={t("admin.storage.storage.can_it_be_moved_as")}
            value={container ? "yes" : "no"}
            options={[
              { id: "no", label: t("admin.storage.storage.no_it_stays_put") },
              { id: "yes", label: t("admin.storage.storage.yes_it_is_a_container") },
            ]}
            onChange={(v) => {
              setContainer(v === "yes");
            }}
          />
        </>
      )}
      {container && kind !== "external" ? (
        <>
          <TextInput
            label={t("admin.storage.storage.container_type")}
            value={containerType}
            onChange={setContainerType}
            maxLength={60}
            help={t("admin.storage.storage.for_example_container_types", {
              CONTAINER_TYPES: CONTAINER_TYPES().join(", "),
            })}
          />
          <TextInput
            label={t("admin.storage.storage.indicator")}
            value={indicator}
            onChange={setIndicator}
            maxLength={60}
            help={t("admin.storage.storage.the_number_or_letter_on")}
          />
          <TextInput
            label={t("admin.storage.storage.barcode")}
            value={barcode}
            onChange={setBarcode}
            maxLength={64}
            help={t("admin.storage.storage.letters_and_digits_with_or")}
          />
          <Choice
            label={t("admin.storage.storage.container_profile")}
            value={profileId}
            options={[
              { id: "", label: t("admin.storage.storage.none") },
              ...view.profiles.map((p) => ({
                id: p.profile.id,
                label: `${p.profile.name} (${sizeText(p.profile)})`,
              })),
            ]}
            onChange={setProfileId}
          />
        </>
      ) : null}
      {kind === "external" ? null : (
        <>
          <TextInput
            label={t("admin.storage.storage.environment")}
            value={environment}
            onChange={setEnvironment}
            multiline
            maxLength={2000}
            help={t("admin.storage.storage.environment_help")}
          />
          <TextInput
            label={t("admin.storage.storage.security")}
            value={security}
            onChange={setSecurity}
            multiline
            maxLength={2000}
            help={t("admin.storage.storage.security_help")}
          />
        </>
      )}
      <TextInput
        label={t("admin.storage.storage.staff_note")}
        value={note}
        onChange={setNote}
        multiline
        maxLength={2000}
      />
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={styles.actions}>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy}>
          {t("admin.storage.storage.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone} isDisabled={busy}>
          {t("admin.storage.storage.cancel")}
        </Button>
      </div>
    </Form>
  );
}

function Profiles(props: { readonly view: StorageView }) {
  const { view } = props;
  const [editing, setEditing] = useState<string | null>(null);
  const sorted = [...view.profiles].sort((a, b) =>
    a.profile.name.localeCompare(b.profile.name, "en", { numeric: true }),
  );
  return (
    <>
      <h2 className={styles.sectionTitle}>{t("admin.storage.storage.container_profiles")}</h2>
      <p className={frame.lead}>{t("admin.storage.storage.sizes_of_box_you_use_measured")}</p>
      {sorted.length === 0 ? (
        <p className={styles.empty}>{t("admin.storage.storage.no_container_profiles_yet")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">{t("admin.storage.storage.name")}</th>
                <th scope="col">{t("admin.storage.storage.inside_size_width_x_height")}</th>
                <th scope="col">
                  <span className="visually-hidden">{t("admin.storage.storage.change")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((p) => (
                <tr key={p.profile.id}>
                  <td>{p.profile.name}</td>
                  <td>{sizeText(p.profile)}</td>
                  <td>
                    <Button
                      variant="link"
                      onPress={() => {
                        setEditing(p.profile.id);
                      }}
                    >
                      {t("admin.storage.storage.change")}{" "}
                      <span className="visually-hidden">{p.profile.name}</span>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing === null ? (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setEditing("new");
            }}
          >
            {t("admin.storage.storage.add_a_container_profile")}
          </Button>
        </div>
      ) : (
        <ProfileForm
          key={editing}
          existing={view.profiles.find((p) => p.profile.id === editing)}
          onDone={() => {
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

function ProfileForm(props: {
  readonly existing: { readonly profile: ContainerProfile; readonly version: number } | undefined;
  readonly onDone: () => void;
}) {
  // As it was when the form opened, version included (S-1885).
  const [read] = useState(props.existing);
  const p = read?.profile;
  const queries = useQueryClient();
  const [name, setName] = useState(p?.name ?? "");
  const [width, setWidth] = useState(p === undefined ? "" : String(p.width));
  const [height, setHeight] = useState(p === undefined ? "" : String(p.height));
  const [depth, setDepth] = useState(p === undefined ? "" : String(p.depth));
  const [unit, setUnit] = useState<"in" | "cm">(p?.unit ?? "in");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      const number = (text: string) => (text.trim() === "" ? Number.NaN : Number(text));
      const sizes = [number(width), number(height), number(depth)];
      if (sizes.some((n) => !Number.isFinite(n))) {
        setProblem(t("admin.storage.storage.give_the_width_height_and_depth"));
        return;
      }
      await saveProfile(
        p?.id ?? null,
        {
          name: name.trim(),
          width: sizes[0] ?? 0,
          height: sizes[1] ?? 0,
          depth: sizes[2] ?? 0,
          unit,
          ...(p?.note === undefined ? {} : { note: p.note }),
        },
        read?.version ?? 0,
      );
      await queries.invalidateQueries({ queryKey: STORAGE_KEY });
      props.onDone();
    } catch (error) {
      setProblem(errorText(error));
      // Opened again, the form then holds what is saved now.
      if (error instanceof ApiError && error.status === 412) {
        await queries.invalidateQueries({ queryKey: STORAGE_KEY });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Form
      title={
        p === undefined
          ? t("admin.storage.storage.a_new_container_profile")
          : t("admin.storage.storage.change_name", { name: p.name })
      }
    >
      <TextInput
        label={t("admin.storage.storage.name")}
        value={name}
        onChange={setName}
        maxLength={200}
        isRequired
        help={t("admin.storage.storage.for_example_hollinger_15_x")}
      />
      <TextInput
        label={t("admin.storage.storage.inside_width")}
        value={width}
        onChange={setWidth}
        maxLength={12}
      />
      <TextInput
        label={t("admin.storage.storage.inside_height")}
        value={height}
        onChange={setHeight}
        maxLength={12}
      />
      <TextInput
        label={t("admin.storage.storage.inside_depth")}
        value={depth}
        onChange={setDepth}
        maxLength={12}
      />
      <Choice
        label={t("admin.storage.storage.measured_in")}
        value={unit}
        options={[
          { id: "in", label: t("admin.storage.storage.inches") },
          { id: "cm", label: t("admin.storage.storage.centimetres") },
        ]}
        onChange={(v) => {
          setUnit(v === "cm" ? "cm" : "in");
        }}
      />
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={styles.actions}>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy}>
          {t("admin.storage.storage.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone} isDisabled={busy}>
          {t("admin.storage.storage.cancel")}
        </Button>
      </div>
    </Form>
  );
}
