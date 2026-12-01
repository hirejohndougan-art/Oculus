/**
 * Reading a stream of bytes until a signal says stop (S-094b).
 *
 * `untilAborted` gives `chunks` one by one and gives up as soon as `signal`
 * fires, even while waiting for the next chunk, so whoever writes the chunks
 * out can clean up at once. The source is never closed from here, whether
 * the reader stops early or the signal fires: closing a request's body would
 * destroy its socket before the refusal could be sent (server.ts). A pending
 * read is left to end with its request, and its outcome is ignored.
 *
 * Each wait has its own promise and its own listener, removed when the wait
 * ends. (Racing every read against one promise that lives as long as the
 * transfer keeps every chunk alive until that promise settles: each race
 * leaves a reaction on it that holds the race's result. For an upload that
 * was the whole file in memory; found by S-094b's review.)
 */
export async function* untilAborted(
  chunks: AsyncIterable<Uint8Array>,
  signal: AbortSignal,
  message = "the transfer was stopped",
): AsyncGenerator<Uint8Array, void, undefined> {
  const iterator = chunks[Symbol.asyncIterator]();
  for (;;) {
    const next = await nextUnless(iterator, signal, message);
    if (next.done === true) return;
    yield next.value;
  }
}

/** The iterator's next result, or a rejection once `signal` has fired. */
function nextUnless(
  iterator: AsyncIterator<Uint8Array>,
  signal: AbortSignal,
  message: string,
): Promise<IteratorResult<Uint8Array>> {
  if (signal.aborted) return Promise.reject(new Error(message));
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      reject(new Error(message));
    };
    signal.addEventListener("abort", stop, { once: true });
    iterator.next().then(
      (result) => {
        signal.removeEventListener("abort", stop);
        resolve(result);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", stop);
        reject(error instanceof Error ? error : new Error("the source failed"));
      },
    );
  });
}
