// T-145a (D-300): registering the app's service worker, and emptying what it kept.
import { describe, expect, it, vi } from "vitest";
import { CLEAR_MESSAGE, clearAppCaches, registerServiceWorker } from "./serviceWorker";

describe("registerServiceWorker and clearAppCaches (T-145a)", () => {
  it("registers /sw.js for the whole admin over HTTPS only", () => {
    const register = vi.fn(() => Promise.resolve());
    const nav = { serviceWorker: { register } } as unknown as Navigator;
    const win = {
      isSecureContext: true,
      location: { protocol: "https:" },
      document: { readyState: "complete" },
      addEventListener: vi.fn(),
    } as unknown as Window;
    registerServiceWorker(nav, win);
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
    register.mockClear();
    const insecure = {
      isSecureContext: true,
      location: { protocol: "http:" },
      document: { readyState: "complete" },
      addEventListener: vi.fn(),
    } as unknown as Window;
    registerServiceWorker(nav, insecure);
    expect(register).not.toHaveBeenCalled();
    // No service workers in this browser: nothing happens, nothing throws.
    registerServiceWorker({} as Navigator, win);
  });

  it("tells the worker to empty its caches and empties them from the page too", async () => {
    const postMessage = vi.fn();
    const nav = { serviceWorker: { controller: { postMessage } } } as unknown as Navigator;
    const deleted: string[] = [];
    const store = {
      keys: () => Promise.resolve(["oculus-admin-v1", "old"]),
      delete: (n: string) => {
        deleted.push(n);
        return Promise.resolve(true);
      },
    } as unknown as CacheStorage;
    clearAppCaches(nav, store);
    expect(postMessage).toHaveBeenCalledWith(CLEAR_MESSAGE);
    await new Promise((r) => setTimeout(r, 0));
    expect(deleted).toEqual(["oculus-admin-v1", "old"]);
    // No worker and no Cache API: nothing throws.
    clearAppCaches({} as Navigator);
  });
});
