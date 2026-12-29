/**
 * An organization's EAD settings (S-071b, D-120, D-110): what every EAD
 * file Oculus writes for it says about who made it. Aggregators such as
 * TARO ask for these in the header.
 *
 * - `agencyCode`: the organization's ISO 15511 code (ISIL), such as
 *   `US-TxAuHRH`: EAD 2002 `eadid/@mainagencycode`, EAD3 `agencycode`.
 * - `countryCode`: its ISO 3166-1 alpha-2 country, such as `US`:
 *   `eadid/@countrycode`, `maintenanceagency/@countrycode`.
 * - `agencyName`: its name as the files give it: the header's publisher
 *   (EAD 2002 `publicationstmt/publisher`, EAD3 `agencyname`, which was
 *   "Unknown" before).
 * - `descriptionLanguage`: the language its descriptions are written in (a
 *   name, an ISO 639-2b code, optionally an ISO 15924 script code).
 *
 * Every one is optional: an organization that has set none gets the files
 * it got before, with the creation statement. The code shapes are the ones
 * `writeEad` checks before writing an attribute (`EAD_CODES`), so a setting
 * that is saved is never left out of a file for its shape.
 *
 * None of it is secret: it is written into the public exports too.
 */
import {
  normalizeEadText,
  type EadDescriptionLanguage,
  type EadHeader,
  type FindingAid,
} from "./ead-model.js";
import { EAD_CODES } from "./ead-write.js";
import { isPlainObject, type Issue, type Validated } from "./issues.js";
import { textProblem } from "./plain-data.js";

export interface EadSettings {
  readonly agencyCode?: string;
  readonly countryCode?: string;
  readonly agencyName?: string;
  readonly descriptionLanguage?: EadDescriptionLanguage;
}

/** The longest agency name or language name, in characters. */
export const MAX_EAD_SETTING_TEXT = 200;

const KEYS = ["agencyCode", "countryCode", "agencyName", "descriptionLanguage"] as const;
const LANGUAGE_KEYS = ["label", "code", "scriptCode"] as const;

/**
 * One line of plain text, trimmed, its spaces single (a file with two in a
 * row is refused by `validateFindingAid`); a problem's words otherwise.
 */
function line(value: unknown): { text: string } | { problem: string } {
  if (typeof value !== "string") return { problem: "This is text." };
  const text = value.trim().replace(/ {2,}/g, " ");
  if (text === "" || text.length > MAX_EAD_SETTING_TEXT) {
    return { problem: `This is 1 to ${String(MAX_EAD_SETTING_TEXT)} characters.` };
  }
  if (/[\p{Cc}\u2028\u2029]/u.test(text) || textProblem(text) !== undefined) {
    return { problem: "This is one line of plain text." };
  }
  return { text };
}

/**
 * Checks settings as sent (`null`, `""` or a missing key clear a setting)
 * and gives them back tidied: trimmed, and only the keys that are set.
 */
export function validateEadSettings(input: unknown): Validated<EadSettings> {
  const issues: Issue[] = [];
  const add = (path: (string | number)[], code: string, message: string): void => {
    issues.push({ path, code, message });
  };
  if (!isPlainObject(input)) {
    return {
      ok: false,
      issues: [
        {
          path: [],
          code: "invalid_settings",
          message:
            "EAD settings are { agencyCode?, countryCode?, agencyName?, descriptionLanguage? }.",
        },
      ],
    };
  }
  for (const key of Object.keys(input)) {
    if (!(KEYS as readonly string[]).includes(key)) {
      add([key], "unknown_setting", "There is no such EAD setting.");
    }
  }
  const given = (from: Record<string, unknown>, key: string): unknown => {
    const value = Object.prototype.hasOwnProperty.call(from, key) ? from[key] : undefined;
    return value === null || value === "" ? undefined : value;
  };
  const out: {
    agencyCode?: string;
    countryCode?: string;
    agencyName?: string;
    descriptionLanguage?: EadDescriptionLanguage;
  } = {};

  const agencyCode = given(input, "agencyCode");
  if (agencyCode !== undefined) {
    // No slash, though ISO 15511 has one: the model takes only an XML name
    // token as a code (`validateFindingAid`), so no file could carry it.
    if (
      typeof agencyCode === "string" &&
      EAD_CODES.agency.test(agencyCode.trim()) &&
      !agencyCode.includes("/")
    ) {
      out.agencyCode = agencyCode.trim();
    } else {
      add(
        ["agencyCode"],
        "invalid_agency_code",
        "An agency code is an ISO 15511 identifier (ISIL): a country or other prefix, a hyphen, then up to 11 letters, digits, colons or hyphens, such as US-TxAuHRH.",
      );
    }
  }
  const countryCode = given(input, "countryCode");
  if (countryCode !== undefined) {
    if (typeof countryCode === "string" && EAD_CODES.country.test(countryCode.trim())) {
      out.countryCode = countryCode.trim();
    } else {
      add(
        ["countryCode"],
        "invalid_country_code",
        "A country code is two capital letters (ISO 3166-1), such as US.",
      );
    }
  }
  const agencyName = given(input, "agencyName");
  if (agencyName !== undefined) {
    const checked = line(agencyName);
    if ("text" in checked) out.agencyName = checked.text;
    else add(["agencyName"], "invalid_agency_name", checked.problem);
  }
  const language = given(input, "descriptionLanguage");
  if (language !== undefined) {
    const at = ["descriptionLanguage"];
    if (!isPlainObject(language)) {
      add(at, "invalid_language", "A language is { label, code?, scriptCode? }.");
    } else {
      for (const key of Object.keys(language)) {
        if (!(LANGUAGE_KEYS as readonly string[]).includes(key)) {
          add([...at, key], "unknown_setting", "A language has a label, a code and a script code.");
        }
      }
      const label = given(language, "label");
      const code = given(language, "code");
      const scriptCode = given(language, "scriptCode");
      if (label === undefined && code === undefined && scriptCode === undefined) {
        // Every part empty: no language set.
      } else {
        const made: { label?: string; code?: string; scriptCode?: string } = {};
        const checked = label === undefined ? undefined : line(label);
        if (checked === undefined) {
          add(
            [...at, "label"],
            "required",
            "Name the language in words, such as English, with its code.",
          );
        } else if ("text" in checked) made.label = checked.text;
        else add([...at, "label"], "invalid_language_name", checked.problem);
        if (code !== undefined) {
          if (typeof code === "string" && EAD_CODES.language.test(code.trim())) {
            made.code = code.trim();
          } else {
            add(
              [...at, "code"],
              "invalid_language_code",
              "A language code is three lowercase letters (ISO 639-2), such as eng or spa.",
            );
          }
        }
        if (scriptCode !== undefined) {
          if (typeof scriptCode === "string" && EAD_CODES.script.test(scriptCode.trim())) {
            made.scriptCode = scriptCode.trim();
          } else {
            add(
              [...at, "scriptCode"],
              "invalid_script_code",
              "A script code is four letters, the first a capital (ISO 15924), such as Latn.",
            );
          }
        }
        if (made.label !== undefined) {
          out.descriptionLanguage = Object.freeze({
            label: made.label,
            ...(made.code === undefined ? {} : { code: made.code }),
            ...(made.scriptCode === undefined ? {} : { scriptCode: made.scriptCode }),
          });
        }
      }
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: Object.freeze(out) };
}

/**
 * How the file was made, for the header (`creation`): Oculus and the time.
 * `generatedAt` is the time `writeEad` is given.
 */
export function eadCreationStatement(generatedAt: string): string {
  return `This finding aid was produced by Oculus on ${generatedAt}.`;
}

/**
 * A finding aid with the organization's settings and the creation
 * statement in its header, ready for `writeEad` (which checks it again).
 * A setting takes the place of what the header had: the agency's name is
 * the publisher, in place of the top unit's repository (that stays in the
 * description itself).
 */
export function withEadSettings(
  aid: FindingAid,
  settings: EadSettings,
  generatedAt: string,
): FindingAid {
  // Tidied here too: a name saved before S-1812 may hold two spaces in a row.
  const { agencyName, descriptionLanguage } = settings;
  const header: EadHeader = {
    ...aid.header,
    ...(agencyName === undefined ? {} : { publisher: normalizeEadText(agencyName) }),
    ...(settings.agencyCode === undefined ? {} : { agencyCode: settings.agencyCode }),
    ...(settings.countryCode === undefined ? {} : { countryCode: settings.countryCode }),
    ...(descriptionLanguage === undefined
      ? {}
      : {
          descriptionLanguage: {
            ...descriptionLanguage,
            label: normalizeEadText(descriptionLanguage.label),
          },
        }),
    creation: eadCreationStatement(generatedAt),
  };
  return { ...aid, header };
}
