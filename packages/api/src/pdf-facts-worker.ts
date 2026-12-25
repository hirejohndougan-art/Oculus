/**
 * A PDF's page count and its own title, author and producer (S-591), read
 * apart from technical-pass.ts by file-job.ts, so a large or hostile file
 * can't hold up or exhaust the background job: the parent caps its time and
 * heap. pdf-lib (MIT) parses the file; nothing is drawn or decrypted.
 * Imports pdf-lib and node built-ins only (from the source, tests run it
 * with type stripping).
 */
import { parentPort, workerData } from "node:worker_threads";
import { PDFDocument } from "pdf-lib";

export type PdfFacts =
  | {
      readonly ok: true;
      readonly pages: number;
      readonly title: string | undefined;
      readonly author: string | undefined;
      readonly producer: string | undefined;
      readonly creator: string | undefined;
      readonly encrypted: boolean;
    }
  | { readonly ok: false };

export async function readPdfFacts(bytes: Uint8Array): Promise<PdfFacts> {
  try {
    const doc = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    // An encrypted file's strings are encrypted too: only its pages are counted.
    const encrypted = doc.isEncrypted;
    const text = (read: () => string | undefined): string | undefined => {
      if (encrypted) return undefined;
      try {
        return read();
      } catch {
        return undefined;
      }
    };
    const pages = doc.getPageCount();
    if (pages < 1) return { ok: false };
    return {
      ok: true,
      pages,
      title: text(() => doc.getTitle()),
      author: text(() => doc.getAuthor()),
      producer: text(() => doc.getProducer()),
      creator: text(() => doc.getCreator()),
      encrypted,
    };
  } catch {
    return { ok: false };
  }
}

/** One PDF's facts, for file-job.ts. */
export function runJob(bytes: Uint8Array): Promise<PdfFacts> {
  return readPdfFacts(bytes);
}

if (parentPort !== null) {
  const port = parentPort;
  void runJob(workerData as Uint8Array).then((facts) => {
    port.postMessage(facts);
  });
}
