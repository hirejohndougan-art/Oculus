// The days a deleted record can be restored, as a System setting (S-556a, D-586).
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SYSTEM_SETTINGS,
  deletedRecordDaysOf,
  readsPageText,
  validateSystemSettings,
} from "./system-settings.js";

describe("deletedRecordDays (S-556a)", () => {
  it("is 30 when not set, and a whole number of days from 1 to 365 when set", () => {
    expect(deletedRecordDaysOf(DEFAULT_SYSTEM_SETTINGS)).toBe(30);
    for (const days of [1, 30, 365]) {
      const read = validateSystemSettings({ ...DEFAULT_SYSTEM_SETTINGS, deletedRecordDays: days });
      expect(read.ok && deletedRecordDaysOf(read.value)).toBe(days);
    }
    for (const days of [0, 366, 2.5, "30", null]) {
      const read = validateSystemSettings({ ...DEFAULT_SYSTEM_SETTINGS, deletedRecordDays: days });
      expect(read.ok ? [] : read.issues.map((i) => [i.path, i.code])).toEqual([
        [["deletedRecordDays"], "invalid_setting"],
      ]);
    }
  });
});

describe("readPageText (S-1002)", () => {
  it("is on when not set, and a plain true or false when set", () => {
    expect(readsPageText(DEFAULT_SYSTEM_SETTINGS)).toBe(true);
    for (const on of [true, false]) {
      const read = validateSystemSettings({ ...DEFAULT_SYSTEM_SETTINGS, readPageText: on });
      expect(read.ok && readsPageText(read.value)).toBe(on);
    }
    for (const on of ["off", 0, null]) {
      const read = validateSystemSettings({ ...DEFAULT_SYSTEM_SETTINGS, readPageText: on });
      expect(read.ok ? [] : read.issues.map((i) => [i.path, i.code])).toEqual([
        [["readPageText"], "invalid_setting"],
      ]);
    }
  });
});
