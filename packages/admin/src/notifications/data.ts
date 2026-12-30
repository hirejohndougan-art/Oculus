/**
 * The person's notifications (T-202b, D-820): the count the bell shows, the
 * list the panel and the page show, and what a person does with one. The
 * count is a background read (never a use of the session, T-062), asked once
 * for a page load and then every few minutes.
 */
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { NotificationGroup, StaffNotification } from "@oculus/core/notifications";
import { api } from "../api";

export const COUNT_KEY = ["notifications", "count"] as const;
export const LIST_KEY = ["notifications", "list"] as const;
/** How often the bell asks again. */
const EVERY_MS = 5 * 60_000;
/** The most the server changes at once (core's `MAX_NOTIFICATION_CHANGE`). */
const AT_ONCE = 500;

export interface Count {
  readonly unread: number;
  readonly urgent: readonly StaffNotification[];
  /** Messages from others not read yet (S-3300); left out by the list. */
  readonly messages?: number;
}
export interface List extends Count {
  readonly notifications: readonly StaffNotification[];
  readonly muted: readonly NotificationGroup[];
  readonly missing: readonly NotificationGroup[];
}
/** What was there before a change, as the server wants it back. */
export type Undo = readonly unknown[];
export type Action = "read" | "unread" | "clear" | "restore" | "snooze";

export function useNotificationCount() {
  return useQuery({
    queryKey: COUNT_KEY,
    queryFn: () => api<Count>("/api/notifications/count", { background: true }),
    refetchInterval: EVERY_MS,
    staleTime: EVERY_MS,
    retry: false,
  });
}

/** The whole list, read again each time it is opened; the bell takes its count. */
export function useNotifications() {
  const queries = useQueryClient();
  return useQuery({
    queryKey: LIST_KEY,
    queryFn: async () => {
      const list = await api<List>("/api/notifications");
      queries.setQueryData<Count>(COUNT_KEY, (was) => ({
        ...was,
        unread: list.unread,
        urgent: list.urgent,
      }));
      return list;
    },
    staleTime: 0,
    retry: false,
  });
}

/** Reads the list again where it is open (it brings the count), else only the count. */
export async function readAgain(queries: QueryClient): Promise<void> {
  const open = queries.getQueryCache().find({ queryKey: LIST_KEY })?.getObserversCount() ?? 0;
  await queries.invalidateQueries({ queryKey: open > 0 ? LIST_KEY : COUNT_KEY });
}

/** Does `action` to `items` and reads the list again. Answers what undoes it. */
export async function changeNotifications(
  queries: QueryClient,
  action: Action,
  items: readonly StaffNotification[],
  until?: string,
): Promise<Undo> {
  const undo: unknown[] = [];
  try {
    for (let from = 0; from < items.length; from += AT_ONCE) {
      const done = await api<{ undo: Undo }>("/api/notifications/changes", {
        body: {
          action,
          items: items.slice(from, from + AT_ONCE).map(({ key, level }) => ({ key, level })),
          ...(until === undefined
            ? {}
            : { until, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        },
      });
      undo.push(...done.undo);
    }
  } finally {
    // After a failure too: a part of it may have been done (S-2005).
    await readAgain(queries);
  }
  return undo;
}

export async function undoNotifications(queries: QueryClient, undo: Undo): Promise<void> {
  try {
    for (let from = 0; from < undo.length; from += AT_ONCE) {
      await api("/api/notifications/changes", {
        body: { action: "undo", undo: undo.slice(from, from + AT_ONCE) },
      });
    }
  } finally {
    await readAgain(queries);
  }
}
