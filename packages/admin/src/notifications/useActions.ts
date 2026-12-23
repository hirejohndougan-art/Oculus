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

  async function run(work: () => Promise<{ said: string; undo?: Undo }>): Promise<void> {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      setDone(await work());
    } catch (error) {
      setDone({ said: problemText(error), failed: true });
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
    act: (action: Action, items: readonly StaffNotification[], until?: string): void => {
      if (items.length === 0) return;
      void run(async () => ({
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
      });
    },
  };
}
