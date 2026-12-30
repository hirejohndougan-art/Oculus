/** The guides a person may read, read once and kept (S-3320). */
import { useEffect, useState } from "react";
import { readGuides, type Guide } from "./guides";

let staff: Promise<readonly Guide[]> | undefined;
let managers: Promise<readonly Guide[]> | undefined;

async function load(manager: boolean): Promise<readonly Guide[]> {
  staff ??= import("./staffGuides").then((m) => readGuides("staff", m.default));
  if (manager) managers ??= import("./managerGuides").then((m) => readGuides("admin", m.default));
  try {
    return (await Promise.all([staff, manager ? managers : undefined])).flatMap((g) => g ?? []);
  } catch (error) {
    // Asked for again next time: the connection may be back.
    staff = undefined;
    managers = undefined;
    throw error;
  }
}

/** Undefined while they are fetched; `failed` when they couldn't be. */
export function useGuides(manager: boolean): {
  readonly guides: readonly Guide[] | undefined;
  readonly failed: boolean;
} {
  const [guides, setGuides] = useState<readonly Guide[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let here = true;
    load(manager).then(
      (found) => {
        if (here) setGuides(found);
      },
      () => {
        if (here) setFailed(true);
      },
    );
    return () => {
      here = false;
    };
  }, [manager]);
  return { guides, failed };
}
