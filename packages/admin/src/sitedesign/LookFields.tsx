/**
 * The colours and fonts a look is changed with: the theme's for the site
 * (T-079b), and the site's for an exhibit of its own (T-207h). An empty
 * field leaves what is under it, whose value stands beside it.
 */
import { ApiError } from "../api";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { issuesOf } from "../settings/templateForm";
import { Swatch } from "./Swatch";
import styles from "./SiteDesign.module.css";
import {
  COLOR_LABELS,
  COLOR_ROLES,
  FONT_LABELS,
  FONT_USES,
  FONTS,
  isColor,
  type ColorRole,
  type FontUse,
} from "./types";

export type TypedColors = Partial<Record<ColorRole, string>>;
export type TypedFonts = Partial<Record<FontUse, string>>;

/** A colour's name as its field has it. */
export function labelOf(role: string): string {
  return (COLOR_ROLES as readonly string[]).includes(role) ? COLOR_LABELS[role as ColorRole] : role;
}

/** Core names each pair with its colours; the service, by their roles alone. */
const CONTRAST_MESSAGE =
  /^"(\w+)"(?: \(#[0-9a-fA-F]{6}\))? on "(\w+)"(?: \(#[0-9a-fA-F]{6}\))? has a contrast of ([\d.]+):1; it needs at least ([\d.]+):1/;

/**
 * The contrast check's refusals by the colour each is about (T-084a2a):
 * the server names the pair by its roles; here each goes on its own field,
 * in the fields' words. `undefined` when the refusal holds anything else
 * (then the general wording shows all of it).
 */
export function contrastRefusals(
  error: unknown,
): ReadonlyMap<ColorRole, readonly string[]> | undefined {
  if (!(error instanceof ApiError) || error.code !== "invalid") return undefined;
  const issues = issuesOf(error.body);
  if (issues.length === 0) return undefined;
  const byRole = new Map<ColorRole, string[]>();
  for (const issue of issues) {
    const role = issue.path.at(-1);
    if (issue.code !== "low_contrast" || !(COLOR_ROLES as readonly unknown[]).includes(role)) {
      return undefined;
    }
    const m = CONTRAST_MESSAGE.exec(issue.message);
    const line =
      m === null
        ? issue.message
        : t("admin.sitedesign.site_design.too_little_contrast_on_label_of", {
            labelOf: labelOf(m[2] ?? ""),
            value: m[3] ?? "",
            value2: m[4] ?? "",
          });
    byRole.set(role as ColorRole, [...(byRole.get(role as ColorRole) ?? []), line]);
  }
  return byRole;
}

/** The colours typed that aren't written as one. */
export const badColors = (colors: TypedColors): readonly ColorRole[] =>
  COLOR_ROLES.filter((r) => {
    const v = colors[r];
    return v !== undefined && v !== "" && !isColor(v);
  });

/** What is typed, as the server takes it: only what isn't empty. */
export function pickedLook(colors: TypedColors, fonts: TypedFonts) {
  const filled = (typed: Readonly<Record<string, string | undefined>>) =>
    Object.fromEntries(
      Object.entries(typed).flatMap(([key, v]) =>
        v === undefined || v === "" ? [] : [[key, v.toLowerCase()]],
      ),
    );
  const [picked, used] = [filled(colors), filled(fonts)];
  return {
    ...(Object.keys(picked).length > 0 ? { colors: picked } : {}),
    ...(Object.keys(used).length > 0 ? { fonts: used } : {}),
  };
}

export function LookFields(props: {
  readonly roles: readonly ColorRole[];
  readonly colors: TypedColors;
  readonly fonts: TypedFonts;
  readonly onColor: (role: ColorRole, value: string) => void;
  readonly onFont: (use: FontUse, value: string) => void;
  readonly disabled: boolean;
  /** The colour an empty field gives, "" when it isn't known. */
  readonly under: (role: ColorRole) => string;
  readonly colorHelp: (role: ColorRole) => string;
  /** What the choice that leaves a font as it is says. */
  readonly fontUnder: (use: FontUse) => string;
  readonly errors: (role: ColorRole) => readonly string[];
}) {
  const { colors, fonts } = props;
  return (
    <>
      {/* Nothing is typed into a save on its way: the form starts again from its answer. */}
      <fieldset className={records.fieldset} disabled={props.disabled}>
        <legend className={records.legend}>{t("admin.sitedesign.site_design.colours")}</legend>
        <div className={styles.colorGrid}>
          {props.roles.map((role) => (
            <div key={role} className={styles.colorRow}>
              <Swatch color={isColor(colors[role]) ? colors[role] : props.under(role)} />
              <TextInput
                className={styles.colorInput}
                label={COLOR_LABELS[role]}
                value={colors[role] ?? ""}
                onChange={(value) => {
                  props.onColor(role, value.trim());
                }}
                // Room for a pasted value's spaces, which are trimmed.
                maxLength={20}
                help={props.colorHelp(role)}
                errors={[...props.errors(role)]}
              />
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset className={records.fieldset} disabled={props.disabled}>
        <legend className={records.legend}>{t("admin.sitedesign.site_design.fonts")}</legend>
        <div className={records.grid}>
          {FONT_USES.map((use) => (
            <Choice
              key={use}
              label={FONT_LABELS[use]}
              value={fonts[use] ?? ""}
              options={[
                { id: "", label: props.fontUnder(use) },
                ...Object.entries(FONTS).map(([id, label]) => ({ id, label })),
              ]}
              onChange={(value) => {
                props.onFont(use, value);
              }}
            />
          ))}
        </div>
      </fieldset>
    </>
  );
}
