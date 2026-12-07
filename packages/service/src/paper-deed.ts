/**
 * An approved deed of gift template as a paper form for staff to print or
 * hand to a donor (T-073c3b, D-214, on T-069g's `blankDeedPdf`, D-143).
 *
 * **Which template.** Only an approved one, at its approved version: what
 * donors are sent (D-145). A draft, a retired template, or one approved
 * and then edited prints its approved version, never the newer draft. A
 * stored version that no longer passes core's check is refused, never
 * drawn (`blankDeedPdf` checks it again).
 *
 * **Who.** As reading templates: `donors.view` from a whole-catalog grant
 * (site managers and Donor relations). With an accession, the person must
 * also be able to read that accession (S-059a's site rule, D-148): one out
 * of their sites, of another organization, or missing answers alike
 * (`unknown_accession`).
 *
 * **What is filled in.** The organization's name always. From the
 * accession: the donor's name (its source agent's label), the day it was
 * received (`gift.date`), what arrived (`gift.description`, left blank
 * when longer than a merge value prints, never cut short) and its
 * number (`accession.number`, a staff-only field, which the blank PDF
 * never prints: it leaves staff-only sections out). **Never the donor's
 * email, phone or address, the accession's restrictions or notes, or
 * anything else staff-only**: those fields stay blanks to write on.
 * `today` and `site.name` are left blank too: a paper form may be signed
 * days later, and an accession has no site of its own (D-114).
 *
 * Nothing is stored or logged as a change: this only reads.
 */
import { issue, type Accession, type OrganizationId } from "@oculus/core";
import {
  readAccession,
  readDeedTemplateRow,
  readDeedTemplateVersion,
  readOrganization,
  type Queryable,
} from "@oculus/db";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { accessionConnected, donorSites, holdsDonorPermission } from "./accessions.js";
import { own, type Runner } from "./admin.js";
import {
  MAX_VALUE_LENGTH,
  blankDeedPdf,
  type DeedPdf,
  type DeedPdfValues,
} from "./deed-pdf-load.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A paper form, ready to send as a file. */
export interface PaperDeedForm {
  readonly pdf: Uint8Array;
  readonly pages: number;
  /** Characters the fonts can't print, printed as "?" (D-143). */
  readonly replaced: number;
  /** Those characters, each once, at most 20 (S-123). */
  readonly unprintable: readonly string[];
  /** The font the form is drawn with. */
  readonly font: DeedPdf["font"];
  /** A name for the download (never a path; the file reply cleans it again). */
  readonly fileName: string;
  /** The template version printed: the approved one. */
  readonly templateVersion: number;
}

export interface PaperDeedOperations {
  /**
   * The approved template `templateId` as a printable PDF, filled from the
   * accession `options.accessionId` when one is given (see the module
   * header for what is filled and who may).
   */
  paperDeedForm(
    context: unknown,
    templateId: unknown,
    options?: {
      readonly accessionId?: unknown;
      /** The countersignature's heading in the template's language (S-152, `DeedPdfOptions`). */
      readonly acceptedForOrganization?: (language: string) => string;
    },
  ): Promise<ServiceResult<PaperDeedForm>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_TEMPLATE = (): Refusal =>
  refusal(["templateId"], "unknown_deed_template", "There is no such deed template here.");
const UNKNOWN_ACCESSION = (): Refusal =>
  refusal(["accessionId"], "unknown_accession", "There is no such accession here.");
const NOT_APPROVED = (): Refusal =>
  refusal(
    ["templateId"],
    "not_approved",
    "Only an approved deed of gift template can be printed for a donor. Approve it under Deed templates first.",
  );
const UNREADABLE = (): Refusal =>
  refusal(["template"], "unreadable_deed_template", "This stored template can't be read now.");

/** A plain ASCII file name from the accession number, e.g. `deed-of-gift-2026.001.pdf`. */
export function paperDeedFileName(accessionNumber?: string): string {
  const part = (accessionNumber ?? "")
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9.-]+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 60);
  return part === "" ? "deed-of-gift.pdf" : `deed-of-gift-${part}.pdf`;
}

/** The merge values a paper form takes from an accession (never contact details). */
export function accessionDeedValues(accession: Accession): DeedPdfValues {
  return {
    "donor.name": accession.sourceAgent.label,
    "gift.date": accession.receivedOn,
    // A description longer than a merge value prints would be cut short on a
    // document the donor signs: left as a blank to write on instead.
    ...(accession.materials.trim().length <= MAX_VALUE_LENGTH
      ? { "gift.description": accession.materials }
      : {}),
    "accession.number": accession.number.value,
  };
}

export function paperDeedOperations(run: Runner): PaperDeedOperations {
  async function accessionFor(
    tx: Queryable,
    org: OrganizationId,
    access: Parameters<typeof donorSites>[0],
    id: unknown,
  ): Promise<{ ok: true; accession: Accession } | Refusal> {
    if (typeof id !== "string") return UNKNOWN_ACCESSION();
    const row = await readAccession(tx, org, id);
    if (row === undefined) return UNKNOWN_ACCESSION();
    // S-059a (D-148): an accession out of the person's sites is as missing.
    if (!(await accessionConnected(tx, org, donorSites(access, "donors.view"), row.definition))) {
      return UNKNOWN_ACCESSION();
    }
    return { ok: true, accession: row.definition as Accession };
  }

  return {
    paperDeedForm(context, templateId, options = {}) {
      return run("paperDeedForm", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!holdsDonorPermission(access.value, "donors.view")) return NOT_PERMITTED();
        if (typeof templateId !== "string") return UNKNOWN_TEMPLATE();
        const row = await readDeedTemplateRow(tx, who.organizationId, templateId);
        if (row === undefined) return UNKNOWN_TEMPLATE();
        if (row.status !== "approved" || row.approvedVersion === null) return NOT_APPROVED();

        const values: Record<string, string> = {};
        const asked = own(options, "accessionId");
        let accessionNumber: string | undefined;
        if (asked !== undefined) {
          const found = await accessionFor(tx, who.organizationId, access.value, asked);
          if (!found.ok) return found;
          Object.assign(values, accessionDeedValues(found.accession));
          accessionNumber = found.accession.number.value;
        }
        const organization = await readOrganization(tx, who.organizationId);
        if (organization?.ok === true) values["organization.name"] = organization.value.name;

        const stored = await readDeedTemplateVersion(
          tx,
          who.organizationId,
          row.id,
          row.approvedVersion,
        );
        if (stored === undefined) return UNREADABLE();
        const made = await blankDeedPdf(
          stored,
          values,
          options.acceptedForOrganization === undefined
            ? {}
            : { acceptedForOrganization: options.acceptedForOrganization },
        );
        if (!made.ok) return UNREADABLE();
        return {
          ok: true,
          value: Object.freeze({
            pdf: made.value.pdf,
            pages: made.value.pages,
            replaced: made.value.replaced,
            unprintable: made.value.unprintable,
            font: made.value.font,
            fileName: paperDeedFileName(accessionNumber),
            templateVersion: row.approvedVersion,
          }),
        };
      });
    },
  };
}
