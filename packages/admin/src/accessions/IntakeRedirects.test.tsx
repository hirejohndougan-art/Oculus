// @vitest-environment jsdom
// S-076 (D-198): the older Intake addresses lead to the kept screens, with
// their parameters, and the sidebar offers the two screens moved over from
// Intake. Every person and record here is invented.
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG_A, SITE_1, fakeServer, me, renderAt } from "../testing.fixtures";
import { INTAKE_REDIRECTS } from "./IntakeRedirects";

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
const ACC = "a1111111-1111-4111-8111-111111111111";
const DONOR = "d1111111-1111-4111-8111-111111111111";
const FORM = "f1111111-1111-4111-8111-111111111111";

function server() {
  return fakeServer({
    "GET /api/me": [200, me([A1])],
    "GET /api/working-site": [200, { createKinds: ["object"], review: false }],
    "GET /api/accessions": [200, { accessions: [], next: null }],
    "GET /api/donors": [200, { donors: [], complete: true }],
    "GET /api/deed-form-links": [200, { links: [] }],
    "GET /api/deed-submissions": [200, { submissions: [] }],
  });
}

describe("the older Intake addresses", () => {
  it.each([
    ["/intake", "/accessions"],
    ["/intake/accessions", "/accessions"],
    ["/intake/accessions/new", "/accessions/new"],
    [`/intake/accessions/${ACC}`, `/accessions/${ACC}`],
    ["/intake/deeds", "/deeds"],
    ["/intake/donors", "/donors"],
    [`/intake/donors/${DONOR}`, `/donors/${DONOR}`],
    ["/intake/donor-links", "/donor-links"],
    ["/intake/signed-forms", "/signed-forms"],
    [`/intake/signed-forms/${FORM}`, `/signed-forms/${FORM}`],
  ])("%s goes to %s", async (from, to) => {
    server();
    const { router } = renderAt(from);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(to);
    });
  });

  it("covers every Intake route the older screens had", () => {
    const olds = INTAKE_REDIRECTS.map(([old]) => old);
    for (const old of [
      "intake/accessions",
      "intake/accessions/new",
      "intake/accessions/:accessionId",
      "intake/deeds",
      "intake/donors",
      "intake/donors/:agentId",
      "intake/donor-links",
      "intake/signed-forms",
      "intake/signed-forms/:submissionId",
    ]) {
      expect(olds).toContain(old);
    }
  });

  it("leaves nothing under /intake behind in the history", async () => {
    server();
    const { router } = renderAt("/intake/deeds");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/deeds");
    });
    await router.navigate(-1).catch(() => undefined);
    expect(router.state.location.pathname).not.toBe("/intake/deeds");
  });
});

describe("the Gifts and donors tabs", () => {
  it("offers Donor links and Signed forms", async () => {
    server();
    renderAt("/accessions");
    // The tabs on every page of Gifts and donors (T-204a); Deaccessions follows.
    const nav = await screen.findByRole("navigation", { name: "Gifts and donors" });
    const names = within(nav)
      .getAllByRole("link")
      .map((l) => l.textContent);
    // Intake and Object exit joined the group (T-168c).
    expect(names).toEqual([
      "Accessions",
      "Intake",
      "Object exit",
      "Deeds",
      "Donors",
      "Donor links",
      "Signed forms",
    ]);
  });
});
