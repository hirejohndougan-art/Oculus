# Developer handbook

For the next maintainer of Oculus. It assumes you can read TypeScript and SQL and have never seen this code.

Two parts:

1. **[How Oculus is put together](how-oculus-is-put-together.md)**: the packages and what each may do, the data model, migrations, the permission checks, and where public output is decided.
2. **[How to change Oculus](how-to-change-oculus.md)**: adding a field, a route and a screen; the gate; how tests are organized; the decisions file; the roadmap and autopilot process; making a release.

Three habits will save you the most time:

- **Trust the code and the tests over any note, this one included.** Every module starts with a long comment that says what it guarantees and why. Read that comment before the code under it.
- **Look up the decision.** Comments and tests cite decisions as `D-123` and tasks as `T-123`, `S-123`, `U-123`. `docs/DECISIONS.md` holds every decision with what was rejected and why; `docs/ROADMAP.md` holds every task. Search for the number.
- **Run the gate before you trust a change.** `npm run gate` is every check a change must pass (see `docs/AUTOPILOT.md`, "The gate").

Other documents: `docs/PLATFORM_PLAN.md` (goals and principles), `docs/DESKTOP.md` (running Oculus on one computer), `design/DESIGN.md` (how every screen must look), `README.md` (the environment settings, in one long paragraph).
