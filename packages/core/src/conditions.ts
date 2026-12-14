/**
 * The condition scale (T-018; mockup record "Condition"): the words only, so
 * a module that needs the scale (collection assessments, T-134) can use it
 * without importing the staff-only condition checks, which only the package
 * index may import (loans.attacks.test.ts; S-545).
 *
 * `good` and `fair` are fit to move unless the checker says otherwise;
 * `needs_conservation` is not.
 */
export const CONDITIONS = ["good", "fair", "needs_conservation"] as const;
export type Condition = (typeof CONDITIONS)[number];
