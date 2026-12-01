/**
 * An organization's EAD settings in the database (S-071b; migration 0195):
 * its agency and country codes, its name as EAD files give it and the
 * language of its descriptions, on its own row, with a version that goes up
 * by one on every change. Every change goes in `ead_settings_events`,
 * written by the database. Changing them is a System settings change: the
 * service lets only system managers make it (D-072). The exports read them
 * (`readEadSettings`); nothing of them is secret.
 */
import {
  isOrganizationId,
  validateEadSettings,
  type EadSettings,
  type OrganizationId,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The settings as stored, with their version and who changed them last. */
export interface StoredEadSettings {
  readonly settings: EadSettings;
  /** 0 before the first change. */
  readonly version: number;
  readonly changedBy: string | null;
  readonly changedAt: string | null;
}

interface Row {
  agency_code: string | null;
  country_code: string | null;
  agency_name: string | null;
  language_name: string | null;
  language_code: string | null;
  script_code: string | null;
  version: number;
  changed_by: string | null;
  changed_at: string | null;
}

const COLUMNS = sql`
  ead_agency_code AS agency_code, ead_country_code AS country_code,
  ead_agency_name AS agency_name, ead_language_name AS language_name,
  ead_language_code AS language_code, ead_script_code AS script_code,
  ead_settings_version AS version, ead_settings_changed_by::text AS changed_by,
  to_char(ead_settings_changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
    AS changed_at`;

function fromRow(row: Row): StoredEadSettings {
  // Checked again on the way out: a row changed by hand into something the
  // rules don't know gives no settings rather than a file that can't be written.
  const checked = validateEadSettings({
    agencyCode: row.agency_code,
    countryCode: row.country_code,
    agencyName: row.agency_name,
    descriptionLanguage:
      row.language_name === null
        ? null
        : { label: row.language_name, code: row.language_code, scriptCode: row.script_code },
  });
  return Object.freeze({
    settings: checked.ok ? checked.value : Object.freeze({}),
    version: row.version,
    changedBy: row.changed_by,
    changedAt: row.changed_at,
  });
}

/** The organization's EAD settings; `undefined` for an unknown organization. */
export async function readEadSettings(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<StoredEadSettings | undefined> {
  if (!isOrganizationId(organizationId)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.organizations WHERE id = ${organizationId}::uuid`);
  return row === undefined ? undefined : fromRow(row);
}

/**
 * Replaces the organization's EAD settings (already checked by core's
 * `validateEadSettings`) if they are at `expectedVersion`, in the caller's
 * transaction; the database logs the change. Settings equal to the stored
 * ones change nothing and keep the version. `version_conflict` when someone
 * else changed them first.
 */
export async function writeEadSettings(
  db: Queryable,
  organizationId: OrganizationId,
  settings: EadSettings,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<StoredEadSettings>> {
  const unknown = (): Validated<StoredEadSettings> => ({
    ok: false,
    issues: [
      { path: ["organizationId"], code: "unknown_organization", message: "No such organization." },
    ],
  });
  const language = settings.descriptionLanguage;
  // The organization's row is locked first, so two changes go one after the other.
  const [locked] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} FROM public.organizations WHERE id = ${organizationId}::uuid FOR UPDATE`);
  if (locked === undefined) return unknown();
  if (locked.version !== expectedVersion) {
    return {
      ok: false,
      issues: [
        {
          path: ["expectedVersion"],
          code: "version_conflict",
          message: "Someone else changed these settings. Reload them and try again.",
        },
      ],
    };
  }
  const next = {
    agency_code: settings.agencyCode ?? null,
    country_code: settings.countryCode ?? null,
    agency_name: settings.agencyName ?? null,
    language_name: language?.label ?? null,
    language_code: language?.code ?? null,
    script_code: language?.scriptCode ?? null,
  };
  const same = (Object.keys(next) as (keyof typeof next)[]).every((k) => next[k] === locked[k]);
  if (same) return { ok: true, value: fromRow(locked) };
  const [row] = await db.rows<Row>(sql`
    UPDATE public.organizations
    SET ead_agency_code = ${next.agency_code}, ead_country_code = ${next.country_code},
        ead_agency_name = ${next.agency_name}, ead_language_name = ${next.language_name},
        ead_language_code = ${next.language_code}, ead_script_code = ${next.script_code},
        ead_settings_version = ead_settings_version + 1,
        ead_settings_changed_by = ${changedBy}::uuid,
        ead_settings_changed_at = clock_timestamp()
    WHERE id = ${organizationId}::uuid
    RETURNING ${COLUMNS}`);
  return row === undefined ? unknown() : { ok: true, value: fromRow(row) };
}
