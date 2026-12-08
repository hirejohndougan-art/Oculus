// @vitest-environment jsdom
// Intake and exit in the admin (T-168c): the lists, a new intake sent without
// the service's own keys, a saved one sent whole with its version, "Accession
// this" with the intake's version, and the printable receipt. Every name here
// is invented.
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { movementBody } from "./Movements";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const A1 = {
  siteId: SITE_1,
  organizationId: ORG_A,
  siteName: "Invented archive site",
  organizationName: "Invented Archive",
};
const IN1 = "a1111111-1111-4111-8111-111111111111";
const EX1 = "b1111111-1111-4111-8111-111111111111";
const intake = {
  id: IN1,
  organizationId: ORG_A,
  siteId: SITE_1,
  number: "E-2026-1 <b>",
  status: "open",
  enteredOn: "2026-12-01",
  reason: "deposit",
  owner: { name: "Pat Invented" },
  objects: [{ description: "A tin lantern", condition: "Dented" }],
  returnBy: "2027-01-01",
};
const intakeView = { intake, version: 2, updatedAt: "2026-12-01T00:00:00.000Z", overdue: false };

describe("intake and exit (T-168c)", () => {
  it("saves a stored movement whole, without the keys the service sets", () => {
    const body = movementBody(
      "intake",
      {
        siteId: SITE_1,
        number: "E-1",
        status: "open",
        day: "2026-12-01",
        exitedOn: "",
        reason: "deposit",
        method: "",
        first: "Pat",
        second: "",
        returnBy: "",
        returnedOn: "",
        receiptAcceptedOn: "",
        authorisedOn: "",
        notes: "",
        objects: [{ description: "Lantern" }, { description: "  " }],
      },
      { ...intake, accessionId: "d1111111-1111-4111-8111-111111111111" },
      "2026-12-08",
    );
    expect(body).toEqual({
      siteId: SITE_1,
      number: "E-1",
      status: "open",
      enteredOn: "2026-12-01",
      reason: "deposit",
      owner: { name: "Pat" },
      objects: [{ description: "Lantern" }],
    });
  });

  it("lists intakes as text and enters a new one", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/intakes": [200, { intakes: [intakeView] }],
      "POST /api/intakes": [201, intakeView],
      [`GET /api/intakes/${IN1}`]: [200, intakeView],
    });
    const { container } = renderAt("/intakes");
    expect(await screen.findByRole("link", { name: "E-2026-1 <b>" })).toBeTruthy();
    expect(container.querySelector("tbody b")).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "New intake" }));
    await userEvent.type(await screen.findByLabelText("Entry number"), "E-9");
    await userEvent.type(screen.getByLabelText("Object 1"), "A brass bell");
    await userEvent.click(screen.getByRole("button", { name: "Enter intake" }));
    await waitFor(() => {
      expect(sent.some((s) => s.method === "POST" && s.path === "/api/intakes")).toBe(true);
    });
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toMatchObject({
      intake: {
        siteId: SITE_1,
        number: "E-9",
        status: "open",
        objects: [{ description: "A brass bell" }],
      },
    });
  });

  it("accessions an open intake at the version read", async () => {
    const sent = fakeServer({
      "GET /api/me": [200, me([A1])],
      [`GET /api/intakes/${IN1}`]: [200, intakeView],
      [`POST /api/intakes/${IN1}/accession`]: [201, { accession: { id: "x" }, intakeVersion: 3 }],
    });
    renderAt(`/intakes/${IN1}`);
    await userEvent.click(await screen.findByRole("button", { name: "Accession this" }));
    await userEvent.type(screen.getByLabelText("Accession number"), "2026.1");
    await userEvent.click(screen.getByRole("button", { name: "Make the accession" }));
    await waitFor(() => {
      expect(sent.some((s) => s.path === `/api/intakes/${IN1}/accession`)).toBe(true);
    });
    expect(sent.find((s) => s.method === "POST")?.body).toEqual({
      accession: { number: { value: "2026.1" } },
      intakeVersion: 2,
    });
  });

  it("draws the receipt for the owner, and one for an exit's recipient", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      [`GET /api/intakes/${IN1}`]: [200, intakeView],
      [`GET /api/exits/${EX1}`]: [
        200,
        {
          exit: {
            id: EX1,
            siteId: SITE_1,
            number: "X-1",
            status: "done",
            reason: "return_to_owner",
            exitedOn: "2026-12-05",
            recipient: { name: "Sam Invented" },
            objects: [{ description: "A tin lantern", count: 2 }],
          },
          version: 1,
          overdue: false,
        },
      ],
    });
    renderAt(`/intakes/${IN1}/receipt`);
    expect(await screen.findByText("Receipt for objects received")).toBeTruthy();
    expect(screen.getByText("Pat Invented")).toBeTruthy();
    expect(screen.getByText("Dented")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Print the receipt" })).toBeTruthy();
    cleanup();
    renderAt(`/exits/${EX1}/receipt`);
    expect(await screen.findByText("Receipt for objects released")).toBeTruthy();
    expect(screen.getByText("Sam Invented")).toBeTruthy();
  });

  it("says so when the person may not see intakes", async () => {
    fakeServer({
      "GET /api/me": [200, me([A1])],
      "GET /api/intakes": [403, { error: "not_permitted" }],
    });
    renderAt("/intakes");
    expect(await screen.findByText(/it needs Donor relations/)).toBeTruthy();
  });
});
