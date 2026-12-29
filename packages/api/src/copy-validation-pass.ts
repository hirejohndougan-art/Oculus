/**
 * The background job's check of preservation copies by the operator's JHOVE
 * (S-538, D-774): each preservation TIFF, new ones first, is checked by
 * JHOVE's TIFF module, and its verdict and profile go in the copy's history
 * as a PREMIS `validation` event. A copy JHOVE calls not valid goes on the
 * Problems list: it is a fault in how Oculus wrote it, since Oculus wrote
 * it. Runs right after the copies are made, only when `OCULUS_JHOVE` names
 * the `jhove` command by its full path. Loaded only then (S-188).
 *
 * D-113's rules (operator-tool.ts): a separate program, never bundled; no
 * shell; a fixed argument list and a tiny environment; a time limit and an
 * output cap. JHOVE reads a private temporary copy, deleted afterwards.
 */
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { parseXml, type XmlElement } from "@oculus/core";
import type { Database } from "@oculus/db";
import type { CopyToValidate, CopyVerdict } from "@oculus/db/on-demand";
import type { FileStore } from "@oculus/service";
import { runOperatorTool } from "@oculus/service/operator-tool";

type Env = Readonly<Record<string, string | undefined>>;

export const JHOVE_ENV = "OCULUS_JHOVE";
/** How long one pass may spend (JHOVE takes about a second a file to start). */
export const VALIDATION_PASS_MS = 10_000;
/** How long JHOVE may take for one copy. */
export const JHOVE_TIMEOUT_MS = 60_000;
const JHOVE_MAX_OUTPUT = 16 * 1024 * 1024;
const MIN_LEFT_MS = 2_000;
const BATCH = 20;
/**
 * A run cut off by the job closing after this long is the copy's own
 * slowness: it waits its turn, so it never holds up the others (S-1881).
 */
const SLOW_RUN_MS = 15_000;
/** After this many runs with no verdict in a row, JHOVE rests until the next pass. */
const MAX_FAILURES = 3;

export interface CopyValidationProblem {
  readonly source: "check";
  readonly place: string;
  readonly errorName: string;
  readonly errorCode: string;
}

/** The operator's JHOVE by its full path; undefined when none is set, or not by a full path. */
export function jhoveCommand(env: Env): string | undefined {
  const named = env[JHOVE_ENV]?.trim() ?? "";
  if (named === "" || named.toLowerCase() === "off") return undefined;
  return isAbsolute(named) && !/[\0\r\n]/.test(named) ? named : undefined;
}

/** What JHOVE said of one file. */
export interface JhoveAnswer {
  readonly verdict: CopyVerdict;
  /** "jhove 1.28.0". */
  readonly validator: string;
  /** The verdict in JHOVE's words, the profile, and its first errors. */
  readonly note: string;
}

const kids = (e: XmlElement, name: string): XmlElement[] =>
  e.children.filter((c): c is XmlElement => typeof c !== "string" && c.name === name);
const words = (e: XmlElement | undefined): string =>
  (e?.children ?? [])
    .filter((c) => typeof c === "string")
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/** Reads `jhove -h xml`; undefined when it holds no verdict on one TIFF. */
export function readJhoveAnswer(xml: string): JhoveAnswer | undefined {
  const parsed = parseXml(xml);
  if (!parsed.ok || parsed.value.name !== "jhove") return undefined;
  const release = parsed.value.attributes.find((a) => a.name === "release")?.value ?? "";
  const reports = kids(parsed.value, "repInfo");
  const [report] = reports;
  if (report === undefined || reports.length !== 1) return undefined;
  const status = words(kids(report, "status")[0]);
  const verdict: CopyVerdict | undefined =
    status === "Well-Formed and valid"
      ? "valid"
      : status === "Well-Formed, but not valid"
        ? "not_valid"
        : status === "Not well-formed"
          ? "not_well_formed"
          : undefined;
  if (verdict === undefined) return undefined;
  const profiles = kids(report, "profiles").flatMap((p) => kids(p, "profile").map(words));
  const errors = kids(report, "messages")
    .flatMap((m) => kids(m, "message"))
    .filter((m) => m.attributes.some((a) => a.name === "severity" && a.value === "error"))
    .map(words)
    .filter((text) => text !== "");
  const parts = [
    `JHOVE's TIFF module: ${status}.`,
    profiles.length === 0 ? "No profile named." : `Profile: ${profiles.join(", ")}.`,
    ...(errors.length === 0 ? [] : [`Errors: ${errors.slice(0, 5).join("; ")}.`]),
  ];
  const note = Array.from(parts.join(" "))
    // eslint-disable-next-line no-control-regex -- the event's note is plain text
    .filter((c) => !/[\u0000-\u001f\u007f-\u009f]/.test(c))
    .slice(0, 500)
    .join("");
  return {
    verdict,
    validator: /^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$/.test(release) ? `jhove ${release}` : "jhove",
    note,
  };
}

export interface CopyValidationOptions {
  readonly db: Database;
  readonly store: FileStore;
  readonly env: Env;
  readonly signal?: AbortSignal;
  /** How long the pass may spend (default `VALIDATION_PASS_MS`). */
  readonly budgetMs?: number;
  readonly report?: (problem: CopyValidationProblem) => void;
  /** Tests only: the clock, in milliseconds. */
  readonly now?: () => number;
  /** Tests only: where the temporary folders go. */
  readonly tempRoot?: string;
  /** Tests only: JHOVE's run. */
  readonly run?: typeof runOperatorTool;
}

export interface CopyValidationResult {
  readonly valid: number;
  readonly notValid: number;
  /** Copies JHOVE gave no verdict on (tried again later). */
  readonly notChecked: number;
}

/** Checks the preservation TIFFs waiting for JHOVE, until the budget is spent. */
export async function validateWaitingCopies(
  options: CopyValidationOptions,
): Promise<CopyValidationResult> {
  const { db, signal } = options;
  const totals = { valid: 0, notValid: 0, notChecked: 0 };
  const command = jhoveCommand(options.env);
  if (command === undefined) return totals;
  const now = options.now ?? Date.now;
  const deadline = now() + (options.budgetMs ?? VALIDATION_PASS_MS);
  const { copiesToValidate, dropGoneCopyVerdicts, noteCopyNotValidated, saveCopyVerdict } =
    await import("@oculus/db/on-demand");
  const goOn = (): boolean => signal?.aborted !== true && deadline - now() >= MIN_LEFT_MS;
  await dropGoneCopyVerdicts(db);
  let failures = 0;
  while (goOn()) {
    const batch = await copiesToValidate(db, BATCH);
    if (batch.length === 0) break;
    for (const copy of batch) {
      if (!goOn() || failures >= MAX_FAILURES) return totals;
      const started = now();
      const answer = await askJhove(options, command, copy);
      if (signal?.aborted === true) {
        // Closed in the middle: nothing is said of the copy. One that had
        // long been at it would be first in every run and never finish.
        if (answer === undefined && now() - started >= SLOW_RUN_MS) {
          totals.notChecked++;
          await noteCopyNotValidated(db, copy, "jhove");
        }
        return totals;
      }
      if (answer === undefined) {
        failures++;
        totals.notChecked++;
        await noteCopyNotValidated(db, copy, "jhove");
        continue;
      }
      failures = 0;
      await db.transaction((tx) => saveCopyVerdict(tx, copy, answer));
      if (answer.verdict === "valid") {
        totals.valid++;
        continue;
      }
      totals.notValid++;
      options.report?.({
        source: "check",
        place: `preservation copy: not valid: ${copy.organizationId}`,
        errorName: "failed",
        errorCode:
          answer.verdict === "not_valid"
            ? "preservation_copy_not_valid"
            : "preservation_copy_not_well_formed",
      });
    }
  }
  return totals;
}

/** Copies the TIFF to a private temporary file, asks JHOVE, and deletes it. */
async function askJhove(
  options: CopyValidationOptions,
  command: string,
  copy: CopyToValidate,
): Promise<JhoveAnswer | undefined> {
  const opener = await options.store
    .openContent(copy.organizationId, copy.sha256, copy.bytes)
    .catch(() => undefined);
  if (opener === undefined) return undefined;
  // mkdtemp makes the folder 0700: only Oculus's own user reads the copy.
  const dir = await mkdtemp(join(options.tempRoot ?? tmpdir(), "oculus-jhove-")).catch(
    () => undefined,
  );
  if (dir === undefined) return undefined;
  try {
    const path = join(dir, "copy.tif");
    const handle = await open(path, "wx", 0o600);
    try {
      await pipeline(opener(), handle.createWriteStream());
    } finally {
      await handle.close().catch(() => undefined);
    }
    const output = await (options.run ?? runOperatorTool)(
      command,
      ["-m", "TIFF-hul", "-h", "xml", path],
      options.env,
      // Java keeps its settings and JHOVE looks for its own in the home folder: an empty one.
      { cwd: dir, env: { HOME: dir } },
      {
        timeoutMs: JHOVE_TIMEOUT_MS,
        maxOutput: JHOVE_MAX_OUTPUT,
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      },
    );
    return readJhoveAnswer(output);
  } catch {
    return undefined;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
