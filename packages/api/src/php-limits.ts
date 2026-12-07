/**
 * PHP's limits in one-request mode (T-111g, D-245). On shared hosting every
 * request reaches Oculus through deploy/siteground/index.php, so PHP's own
 * limits apply before Oculus sees a byte: a POST body over `post_max_size`
 * is thrown away by PHP. An index.php from before S-199 also held the body
 * in memory several times over (the body, its base64, the JSON request it
 * is written into) within `memory_limit`; since S-199 (D-282) it spools any
 * large body to a file in small pieces and says so (`spoolsBodies`), and
 * `memory_limit` no longer limits uploads. index.php reads its limits with `ini_get` and
 * passes them with the request (`phpLimits`); this turns them into the
 * largest upload that can really arrive, which then becomes the files cap
 * for that request, so staff see the real limit and an upload over it is
 * refused before it is sent, never lost on the way.
 *
 * `upload_max_filesize` applies only to multipart form uploads, which
 * Oculus doesn't use (the admin sends a file as the request's body); it is
 * shown, never used. `max_execution_time` is shown: on Linux it counts the
 * script's own work, not the time a body takes to arrive.
 */

/** PHP's limits as index.php read them; each absent when unknown. */
export interface PhpLimits {
  /** `post_max_size` in bytes; 0 means none. */
  readonly postMaxBytes?: number;
  /** `upload_max_filesize` in bytes (multipart only: shown, not used). */
  readonly uploadMaxBytes?: number;
  /** `memory_limit` in bytes; -1 means none. */
  readonly memoryLimitBytes?: number;
  /** `max_execution_time` in seconds; 0 means none. */
  readonly maxExecutionSeconds?: number;
  /**
   * True when index.php spools large bodies to a file (S-199, D-282): PHP's
   * memory then holds none of an upload, so `memory_limit` caps nothing.
   */
  readonly spoolsBodies?: boolean;
}

/**
 * How many copies of an upload an index.php from before S-199 holds at once
 * (the body, its base64, the JSON request; then base64 of the answer's body
 * is small), and what PHP itself needs besides.
 */
export const PHP_BODY_COPIES = 4;
export const PHP_MEMORY_RESERVE_BYTES = 8 * 1024 * 1024;

/** The most any limit is taken as (1 TiB, the file store's own ceiling). */
const MAX = 1024 ** 4;

function whole(value: unknown, min: number): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= MAX
    ? value
    : undefined;
}

/**
 * The limits from index.php's request, each checked (whole numbers in
 * range; anything else left out). Undefined when none is usable.
 */
export function phpLimitsFrom(value: unknown): PhpLimits | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const post = whole(v.postMaxBytes, 0);
  const upload = whole(v.uploadMaxBytes, 0);
  const memory = v.memoryLimitBytes === -1 ? -1 : whole(v.memoryLimitBytes, 0);
  const seconds = whole(v.maxExecutionSeconds, 0);
  const spools = v.spoolsBodies === true;
  const limits: PhpLimits = {
    ...(post === undefined ? {} : { postMaxBytes: post }),
    ...(upload === undefined ? {} : { uploadMaxBytes: upload }),
    ...(memory === undefined ? {} : { memoryLimitBytes: memory }),
    ...(seconds === undefined ? {} : { maxExecutionSeconds: seconds }),
    ...(spools ? { spoolsBodies: true } : {}),
  };
  return Object.keys(limits).length === 0 ? undefined : Object.freeze(limits);
}

/**
 * The largest request body PHP lets through to Oculus, in bytes; undefined
 * when PHP sets no limit that applies. Never below 1 (a cap of nothing
 * still refuses every upload plainly).
 */
export function phpUploadBytes(limits: PhpLimits | undefined): number | undefined {
  if (limits === undefined) return undefined;
  const caps: number[] = [];
  if (limits.postMaxBytes !== undefined && limits.postMaxBytes > 0) caps.push(limits.postMaxBytes);
  // An older index.php holds the body in memory (S-199): a share of memory_limit.
  if (
    limits.spoolsBodies !== true &&
    limits.memoryLimitBytes !== undefined &&
    limits.memoryLimitBytes >= 0
  ) {
    caps.push(Math.floor((limits.memoryLimitBytes - PHP_MEMORY_RESERVE_BYTES) / PHP_BODY_COPIES));
  }
  if (caps.length === 0) return undefined;
  return Math.max(1, Math.min(...caps));
}

/** Bytes as people read them ("8 MiB", "512 KiB"). */
export function bytesText(bytes: number): string {
  const mib = bytes / (1024 * 1024);
  if (mib >= 1) return `${String(Math.floor(mib * 10) / 10)} MiB`;
  return `${String(Math.max(0, Math.floor(bytes / 1024)))} KiB`;
}
