// @vitest-environment jsdom
// Settings › API keys (T-162b2, D-350): the keys listed without a secret,
// a new key made with its name and scale and its secret shown once, a key
// revoked, and names shown as text.
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const admin = {
  ...me([
    {
      siteId: SITE_1,
      organizationId: ORG_A,
      siteName: "Invented archive site",
      organizationName: "Invented Archive",
    },
  ]),
  systemAdmin: true,
};
const KEY = {
  id: "12121212-1212-4212-8212-121212121212",
  name: "Invented county portal <img src=x onerror=alert(1)>",
  hint: "AbC1",
  rateScale: 2,
  createdAt: "2026-12-07T10:00:00.000Z",
  revokedAt: null,
};
const SECRET = `ok_${"Q".repeat(39)}AbC1`;

describe("API keys", () => {
  it("lists keys, makes one (its secret shown once) and revokes one", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, admin],
      "GET /api/system/api-keys": [200, { keys: [KEY] }],
      "POST /api/system/api-keys": [201, { key: { ...KEY, id: "x" }, secret: SECRET }],
      [`POST /api/system/api-keys/${KEY.id}/revoke`]: [
        200,
        { key: { ...KEY, revokedAt: "2026-12-07T11:00:00.000Z" } },
      ],
    });
    const user = userEvent.setup();
    const { container } = renderAt("/settings/api-keys");
    expect(await screen.findByText(KEY.name)).toBeTruthy();
    expect(screen.getByText("…AbC1")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    await user.type(
      screen.getByRole("textbox", { name: /Who it is for/ }),
      "Invented school project",
    );
    await user.click(screen.getByRole("button", { name: "Make the key" }));
    expect(await screen.findByText(SECRET)).toBeTruthy();
    const post = sent.find((s) => s.method === "POST" && s.path === "/api/system/api-keys");
    expect(post?.body).toEqual({ name: "Invented school project", rateScale: 1, confirm: true });
    await user.click(screen.getByRole("button", { name: `Revoke the key for ${KEY.name}` }));
    expect(sent.some((s) => s.path === `/api/system/api-keys/${KEY.id}/revoke`)).toBe(true);
  });
});
