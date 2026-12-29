/**
 * What the panel and the page do with notifications (T-202b, T-202c): one
 * change at a time, what it did said aloud, and Undo for the last one.
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { StaffNotification } from "@oculus/core/notifications";
import { problemText } from "../api";
import { t } from "../i18n";
import { changeNotifications, undoNotifications, type Action, type Undo } from "./data";

export function useNotificationActions(focusAfter: () => void) {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [done, setDone] = useState<{ said: string; undo?: Undo; failed?: true }>();

  async function run(
    work: () => Promise<{ said: string; undo?: Undo }>,
    undoing = false,
  ): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      setDone(await work());
      return true;
    } catch (error) {
      // An undo that failed can be asked for again (S-2005).
      setDone((was) => ({
        said: problemText(error),
        failed: true,
        ...(undoing && was?.undo !== undefined ? { undo: was.undo } : {}),
      }));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
      // The button pressed may be gone with its row: keep the keyboard here.
      focusAfter();
    }
  }

  return {
    busy,
    done,
    /** Answers whether it was done. */
    act: async (
      action: Action,
      items: readonly StaffNotification[],
      until?: string,
    ): Promise<boolean> => {
      if (items.length === 0) return false;
      return run(async () => ({
        said: t(`notifications.done.${action}`, { count: items.length }),
        undo: await changeNotifications(queries, action, items, until),
      }));
    },
    undo: (): void => {
      const was = done?.undo;
      if (was === undefined) return;
      void run(async () => {
        await undoNotifications(queries, was);
        return { said: t("notifications.undone") };
      }, true);
    },
  };
}
