/**
 * The address space a worker thread's compiled code may use, in MB. V8
 * otherwise reserves about 512 MB for each thread before it runs a line, and
 * shared hosting can refuse that; the refusal ends the whole process, not
 * just the thread, so one PDF stopped every background job on SiteGround
 * (2026-12-23). These workers' code needs a small part of this.
 */
export const WORKER_CODE_RANGE_MB = 32;

/**
 * The most one WebAssembly memory may take, in 64 KB pages: 128 MB (S-1001,
 * D-982), for the background jobs themselves. Node reserves it whole, once
 * for a helper of its own and again for each thread's WebAssembly.
 */
export const JOBS_WASM_PAGES = 2048;

/**
 * The same for a process that reads one page (S-1002): 384 MB. At 1 GB the
 * host refuses the engine its memory and it answers with no words; at 128 MB
 * it can't open a color page at 600 dpi. At this it reads one, in 1.5 GB of
 * address space.
 */
export const READER_WASM_PAGES = 6144;
