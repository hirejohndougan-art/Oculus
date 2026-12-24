/**
 * The address space a worker thread's compiled code may use, in MB. V8
 * otherwise reserves about 512 MB for each thread before it runs a line, and
 * shared hosting can refuse that; the refusal ends the whole process, not
 * just the thread, so one PDF stopped every background job on SiteGround
 * (2026-12-23). These workers' code needs a small part of this.
 */
export const WORKER_CODE_RANGE_MB = 32;
