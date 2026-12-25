/**
 * The program that reads one file for a background job (S-994): started by
 * file-job.ts, it loads the reader it is named, does the one job it is sent
 * and answers. A process of its own, so when the host refuses it memory only
 * this file is lost, never the run that asked.
 *
 * Imports node built-ins only (from the source, tests run it with type
 * stripping). Ends when its parent goes.
 */
const reader = process.argv[2] ?? "";
const send = process.send?.bind(process);

if (send !== undefined && reader !== "") {
  process.on("disconnect", () => process.exit(0));
  const { runJob } = (await import(reader)) as { runJob: (job: unknown) => Promise<unknown> };
  process.once("message", (job: unknown) => {
    runJob(job).then(
      (answer) => send({ answer }),
      () => process.exit(1),
    );
  });
  // The parent measures from here: Node and the reader are loaded.
  send({ ready: true });
}
