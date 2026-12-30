// What one request's log leaves to the background job (D-225, S-3373).
import { afterEach, expect, it, vi } from "vitest";
import { cgiLog } from "./cgi.js";

afterEach(() => {
  vi.restoreAllMocks();
});

it("leaves warnings that last to the background job, and says the rest", () => {
  const said: string[] = [];
  const keep = (line: unknown): boolean => {
    said.push(String(line));
    return true;
  };
  vi.spyOn(console, "error").mockImplementation(keep);
  vi.spyOn(console, "log").mockImplementation(keep);
  vi.spyOn(process.stderr, "write").mockImplementation(keep);
  vi.spyOn(process.stdout, "write").mockImplementation(keep);
  cgiLog({ event: "startup_warning", code: "files_not_scanned" });
  cgiLog({ event: "startup_warning", code: "files_shared_or_restored" });
  const quiet = said.length;
  cgiLog({ event: "startup_warning", code: "files_identity_changed" });
  vi.restoreAllMocks();
  expect(quiet).toBe(0);
  expect(said.join("")).toContain("files_identity_changed");
});
