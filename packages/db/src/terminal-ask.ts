/**
 * The terminal's questions for the command-line tools (`npm run setup`, the
 * desktop's commands), apart from setup-cli.ts so that `@oculus/db` can
 * export them without loading the setup command with every request in
 * one-request mode (S-188e, D-313).
 */
import { createInterface, type Interface } from "node:readline";
import { Writable } from "node:stream";

/** Asks one question; `secret` answers are not echoed. `undefined` at end of input. */
export type Ask = (question: string, options: { secret: boolean }) => Promise<string | undefined>;

/**
 * Questions on the terminal (or standard input). The prompt is made at the
 * first question, after migrating, so Ctrl+C still stops a migration; it
 * keeps no history (Up can't recall the first password), and on a terminal
 * anything typed before a question (during migration, or a half-typed
 * line between questions) is thrown away rather than taken as the answer,
 * and secret answers are not echoed. Ctrl+C at a question ends the
 * input, so the command stops with nothing saved.
 */
export function terminalAsk(): {
  ask: Ask;
  close: () => void;
  quietWhile: <T>(work: () => Promise<T>) => Promise<T>;
} {
  const tty = process.stdin.isTTY;
  let muted = false;
  let rl: Interface | undefined;
  let settled: Promise<void> = Promise.resolve();
  let settling = false;
  const lines: string[] = [];
  const waiting: ((line: string | undefined) => void)[] = [];
  let ended = false;
  const output = new Writable({
    write(chunk: Buffer | string, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  /** On a terminal, throws away a half-typed line (Ctrl+E, then Ctrl+U). */
  const clearLine = (r: Interface): void => {
    if (!tty) return;
    r.write(null, { ctrl: true, name: "e" });
    r.write(null, { ctrl: true, name: "u" });
  };
  const open = (): Interface => {
    if (rl !== undefined) return rl;
    const made = createInterface({ input: process.stdin, output, terminal: tty, historySize: 0 });
    made.on("line", (line) => {
      if (settling) return; // typed before the first question (during migration)
      const next = waiting.shift();
      if (next !== undefined) next(line);
      else if (!tty) lines.push(line); // piped answers arrive before their questions
    });
    made.on("SIGINT", () => {
      made.close();
    });
    made.on("close", () => {
      ended = true;
      for (const next of waiting.splice(0)) next(undefined);
    });
    if (tty) {
      // Keys pressed while migrating were held by the terminal and arrive
      // now: let them in, unseen, and drop them before the first question.
      settling = true;
      muted = true;
      settled = new Promise((resolve) => {
        setTimeout(() => {
          made.setPrompt("");
          clearLine(made);
          settling = false;
          muted = false;
          resolve();
        }, 200);
      });
    }
    rl = made;
    return made;
  };
  const ask: Ask = async (question, { secret }) => {
    const r = open();
    await settled;
    return new Promise((resolve) => {
      const finish = (line: string | undefined): void => {
        if (muted) process.stdout.write("\n");
        muted = false;
        resolve(line);
      };
      const ready = lines.shift();
      if (ready !== undefined) {
        process.stdout.write(`${question}\n`);
        finish(ready);
        return;
      }
      if (ended) {
        finish(undefined);
        return;
      }
      // A half-typed line between questions is not an answer: drop it unseen.
      muted = true;
      r.setPrompt("");
      clearLine(r);
      muted = false;
      if (secret && tty) {
        process.stdout.write(question);
        muted = true;
        r.setPrompt("");
      } else {
        r.setPrompt(question);
      }
      waiting.push(finish);
      r.prompt();
    });
  };
  /**
   * Runs `work` with a terminal's echo off (S-031): keys pressed meanwhile
   * aren't shown and are thrown away, and Ctrl+C still stops it (as SIGINT,
   * as the terminal itself would send).
   */
  const quietWhile = async <T>(work: () => Promise<T>): Promise<T> => {
    const stdin = process.stdin;
    if (!tty || rl !== undefined || typeof stdin.setRawMode !== "function") return work();
    const onData = (chunk: Buffer | string): void => {
      const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      if (bytes.includes(3)) process.kill(process.pid, "SIGINT");
    };
    stdin.setRawMode(true);
    stdin.on("data", onData);
    stdin.resume();
    try {
      return await work();
    } finally {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
    }
  };
  return {
    ask,
    close: () => {
      rl?.close();
    },
    quietWhile,
  };
}
