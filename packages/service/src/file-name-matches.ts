/**
 * Which records a batch upload's files belong to (T-114, D-233).
 *
 * For each file name, core's `identifierCandidates` lists the numbers the
 * name seems to hold; each is looked up (once per batch, whatever its case)
 * with `lookup`, which the service runs as staff search's identifier lookup
 * on the records the person may see on the working site. The first number
 * that one record holds is the file's match; a number more than one record
 * holds stops there and is reported as `ambiguous`, so a file is never put
 * on a record by a guess. A file whose numbers all find nothing has no
 * match and becomes a new draft unless the person says otherwise.
 *
 * Only names are read. Nothing is written: the plan goes back to the person,
 * who confirms it, and each step after that is an ordinary call the server
 * checks as it always does.
 */
import {
  identifierCandidates,
  titleFromFileName,
  type FileNameCandidate,
  type FileNameMatchers,
  type RecordId,
} from "@oculus/core";

/** The most file names one call may ask about. */
export const MAX_FILE_NAMES = 500;
/** The longest file name accepted (a browser's folder path included). */
export const MAX_FILE_NAME_LENGTH = 1024;
/** The most different numbers one call looks up. */
export const MAX_LOOKUPS = 500;

/** A record a number found, as the plan shows it. */
export interface MatchedRecord {
  readonly recordId: RecordId;
  readonly title: string;
  readonly kind: string;
  readonly state: string;
  readonly version: number;
}

/** What Oculus found for one file name. */
export interface FileNameMatch {
  readonly fileName: string;
  /** The title a new draft made from the file gets (its name, tidied). */
  readonly title: string;
  /** The numbers the name seems to hold, in order. */
  readonly candidates: readonly FileNameCandidate[];
  /** The record the first number held by exactly one record belongs to. */
  readonly match?: {
    readonly value: string;
    readonly typeKey: string;
    readonly record: MatchedRecord;
  };
  /** A number more than one record holds (now or formerly): nothing is matched. */
  readonly ambiguous?: { readonly value: string; readonly records: number };
  /** Some numbers weren't looked up: the batch asked about too many. */
  readonly unchecked?: true;
}

/** Looks up one number among the records the person may see (identifier matches only). */
export type NumberLookup = (value: string) => Promise<readonly MatchedRecord[]>;

/** The plan for every name, in the order given. */
export async function matchFileNames(
  fileNames: readonly string[],
  matchers: FileNameMatchers,
  lookup: NumberLookup,
  maxLookups: number = MAX_LOOKUPS,
): Promise<readonly FileNameMatch[]> {
  const cache = new Map<string, readonly MatchedRecord[]>();
  const out: FileNameMatch[] = [];
  for (const fileName of fileNames) {
    const candidates = identifierCandidates(fileName, matchers);
    let match: FileNameMatch["match"];
    let ambiguous: FileNameMatch["ambiguous"];
    let unchecked = false;
    for (const candidate of candidates) {
      const key = candidate.value.toUpperCase();
      let found = cache.get(key);
      if (found === undefined) {
        if (cache.size >= maxLookups) {
          unchecked = true;
          break;
        }
        found = await lookup(candidate.value);
        cache.set(key, found);
      }
      if (found.length === 1 && found[0] !== undefined) {
        match = { value: candidate.value, typeKey: candidate.typeKey, record: found[0] };
        break;
      }
      if (found.length > 1) {
        ambiguous = { value: candidate.value, records: found.length };
        break;
      }
    }
    out.push(
      Object.freeze({
        fileName,
        title: titleFromFileName(fileName),
        candidates,
        ...(match === undefined ? {} : { match: Object.freeze(match) }),
        ...(ambiguous === undefined ? {} : { ambiguous: Object.freeze(ambiguous) }),
        ...(unchecked ? { unchecked: true as const } : {}),
      }),
    );
  }
  return Object.freeze(out);
}
