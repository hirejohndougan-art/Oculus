/**
 * Staff notifications over HTTP (T-202a, D-820), for every signed-in
 * person: their own only, worked out through the checks of each thing's own
 * screen when asked. Loaded on first use (staff-api.ts
 * `NOTIFICATION_ROUTES`).
 *
 * - `GET /api/notifications/count`: `{ unread, urgent }`, asked once for a
 *   page load; kept a few minutes.
 * - `GET /api/notifications`: `{ notifications, unread, urgent, muted,
 *   missing }`: every one, snoozed and cleared included with their marks,
 *   urgent first, then newest first.
 * - `POST /api/notifications/changes` `{ action, items: [{ key, level }],
 *   until?, timeZone? }`: `read`, `unread`, `clear`, `restore` or `snooze`
 *   (`until`: `later_today`, `tomorrow`, `next_week` or a day); answers
 *   `{ undo }`, which `{ action: "undo", undo }` puts back.
 * - `PUT /api/notifications/choices` `{ muted }`: the groups turned off.
 */
import type { RecordService } from "@oculus/service";
import { UPDATE_KINDS, updateFacts, type NotificationUpdates } from "./notification-updates.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import { objectBody, onlyKeys, refused, type ApiLogRecord, type Handler } from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
  /** Where the updates and their job stand, for system managers. */
  readonly updates?: NotificationUpdates;
  /** Whether this server sends email (S-596: a failure nobody was emailed about says so). */
  readonly mailAvailable?: boolean;
  /** Whether a second storage location is set (S-847: files short of copies). */
  readonly secondLocation?: () => Promise<boolean>;
}

export function notificationApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn, updates, mailAvailable, secondLocation } = shared;
  const options = (userId: string) => ({
    ...(mailAvailable === undefined ? {} : { mailAvailable }),
    ...(secondLocation === undefined ? {} : { secondLocation }),
    ...(updates === undefined
      ? {}
      : { system: () => updateFacts(updates, userId), systemKinds: UPDATE_KINDS }),
  });
  return [
    {
      method: "GET",
      path: "/api/notifications/count",
      handler: signedIn("read", false, async (_request, reply, { context, session }) => {
        const result = await service.notificationCount(context, options(session.userId));
        if (!result.ok) return refused(result, reply, log);
        // The messages icon beside the bell (S-3300), in the same request.
        const messages = await service.unreadStaffMessages(context);
        return { ...result.value, messages: messages.ok ? messages.value : 0 };
      }),
    },
    {
      method: "GET",
      path: "/api/notifications",
      handler: signedIn("read", false, async (_request, reply, { context, session }) => {
        const result = await service.listNotifications(context, options(session.userId));
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/notifications/changes",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["action", "items", "until", "timeZone", "undo"], reply);
        if (extra) return extra;
        const result = await service.changeNotifications(context, body);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/notifications/choices",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["muted"], reply);
        if (extra) return extra;
        const result = await service.chooseNotifications(context, body);
        return result.ok ? result.value : refused(result, reply, log);
      }),
    },
  ];
}
