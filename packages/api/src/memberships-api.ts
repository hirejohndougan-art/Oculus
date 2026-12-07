/**
 * Membership levels and memberships over HTTP (T-142b, D-338). The service
 * says who may do what (memberships.ts there): levels are read with
 * `donors.view` (their dues only with `finances.view`) and changed by system
 * managers; an agent's memberships are read with `donors.view` and saved
 * with `donors.edit`, where the agent is within the person's donor sites.
 * An agent or membership out of reach, another organization's and a missing
 * one all answer `404` when read or changed; making a membership for such an
 * agent answers `422` `unknown_agent`, the same for each.
 *
 * - `GET /api/membership-levels`: `{ levels }`, each `{ level, version, updatedAt }`.
 * - `POST /api/membership-levels` `{ key, level }`: a new level. `201`, `ETag: "v1"`.
 * - `PUT /api/membership-levels/:key` `{ level }` with `If-Match`: the whole
 *   level again. A stale version is `412`.
 * - `GET /api/records/:id/memberships`: `{ memberships }`, an agent's, newest
 *   joined first.
 * - `POST /api/memberships` `{ membership }`: a new one. `201`, `ETag: "v1"`,
 *   `Location`.
 * - `PUT /api/memberships/:id` `{ membership }` with `If-Match`: the whole
 *   membership again (its member never changes).
 * - `GET /api/memberships/:id/history`: `{ versions }`, oldest first.
 *
 * STAFF ONLY. Every value in a reply is data: nothing here is rendered as markup.
 */
import { normalizeEmail } from "@oculus/core";
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { MAX_REMINDER_NOTE, type MembershipReminderMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  ifMatchVersion,
  objectBody,
  onlyKeys,
  refused,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

interface Shared {
  readonly service: RecordService;
  /** Queues a renewal reminder (T-142g2); absent when Oculus has no mail set up. */
  readonly remind?: ((message: MembershipReminderMailInput) => Promise<void>) | undefined;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

const tag = (version: number): string => `"v${String(version)}"`;

export function membershipApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/membership-levels",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listMembershipLevels(context);
        return result.ok ? { levels: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/membership-levels",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["key", "level"], reply);
        if (extra) return extra;
        const result = await service.saveMembershipLevel(context, body.key, body.level, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/membership-levels/:key",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["level"], reply);
        if (extra) return extra;
        const result = await service.saveMembershipLevel(
          context,
          request.params.key ?? "",
          body.level,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/memberships",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listMemberships(context, idOf(request));
        return result.ok ? { memberships: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/memberships",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["membership"], reply);
        if (extra) return extra;
        const result = await service.saveMembership(context, null, body.membership, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/memberships/${result.value.membership.id}`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/memberships/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["membership"], reply);
        if (extra) return extra;
        const result = await service.saveMembership(context, idOf(request), body.membership, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/mailing-list",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const who = (request.query as Record<string, unknown>).who ?? "members";
        const result = await service.mailingList(context, who);
        return result.ok ? { people: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/gifts/by-year",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.giftsByYear(context);
        return result.ok ? { years: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/membership-reminders",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.reminderBatches(context);
        return result.ok ? { batches: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/memberships/due",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const days = Number((request.query as Record<string, unknown>).days ?? "30");
        const result = await service.membershipsDue(context, days);
        return result.ok ? { due: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/membership-reminders",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["membershipIds", "note"], reply);
        if (extra) return extra;
        const note = body.note;
        if (note !== undefined && (typeof note !== "string" || note.length > MAX_REMINDER_NOTE)) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              {
                path: ["note"],
                code: "invalid_note",
                message: `The note is text of at most ${String(MAX_REMINDER_NOTE)} characters.`,
              },
            ],
          };
        }
        if (shared.remind === undefined) throw new Refusal(409, "mail_not_set_up");
        const result = await service.reminderRecipients(context, body.membershipIds);
        if (!result.ok) return refused(result, reply, log);
        let sent = 0;
        const skipped: { membershipId: string; why: string }[] = [];
        const queued: string[] = [];
        // One reminder per address a request, however many memberships share it.
        const reached = new Set<string>();
        for (const r of result.value.recipients) {
          if ("skipped" in r) {
            skipped.push({ membershipId: r.membershipId, why: r.skipped });
            continue;
          }
          const email = normalizeEmail(r.email);
          if (email === undefined) {
            skipped.push({ membershipId: r.membershipId, why: "bad_email" });
            continue;
          }
          if (reached.has(email)) {
            skipped.push({ membershipId: r.membershipId, why: "same_address" });
            continue;
          }
          reached.add(email);
          try {
            await shared.remind({
              email,
              organizationName: result.value.organizationName,
              levelName: r.levelName,
              expiresOn: r.expiresOn,
              ...(typeof note === "string" && note.trim() !== "" ? { note } : {}),
            });
            sent += 1;
            queued.push(r.membershipId);
          } catch {
            skipped.push({ membershipId: r.membershipId, why: "not_sent" });
          }
        }
        // Who sent which (S-303): the memberships reminded now, never the note.
        if (queued.length > 0) {
          const recorded = await service.recordReminders(context, queued);
          if (!recorded.ok) return refused(recorded, reply, log);
        }
        return { sent, skipped };
      }),
    },
    {
      method: "GET",
      path: "/api/memberships/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.membershipHistory(context, idOf(request));
        return result.ok ? { versions: result.value } : refused(result, reply, log);
      }),
    },
  ];
}

/**
 * Gifts, funds and campaigns over HTTP (T-142c, D-338). The service says who
 * may do what (gifts.ts there): funds and campaigns read with `donors.view`
 * (a campaign's goal only with `finances.view`, totals only for people who
 * see every amount) and changed with `finances.edit`; an agent's gifts read
 * with `donors.view` (amounts with `finances.view`) and saved with
 * `donors.edit` and `finances.edit`, where the agent is within reach. A gift
 * or an agent out of reach, another organization's and a missing one answer
 * `404` when read or changed; recording a gift for such an agent answers
 * `422` `unknown_agent`, the same for each.
 *
 * - `GET /api/gift-funds`, `GET /api/gift-campaigns`: `{ funds }` / `{ campaigns }`.
 * - `POST /api/gift-funds` / `/api/gift-campaigns` `{ key, fund | campaign }`; `PUT
 *   /api/gift-funds/:key` / `/api/gift-campaigns/:key` with `If-Match`.
 * - `GET /api/records/:id/gifts`: `{ gifts }`, an agent's, newest first.
 * - `POST /api/gifts` `{ gift }`; `PUT /api/gifts/:id` `{ gift }` with `If-Match`.
 * - `GET /api/gifts/:id/history`: `{ versions }`.
 * - Pledges (T-142d): `GET /api/records/:id/pledges` (`{ pledges }`, each with
 *   its standing where amounts may be seen), `POST /api/pledges` `{ pledge }`,
 *   `PUT /api/pledges/:id` with `If-Match`, `GET /api/pledges/:id/history`.
 */
export function giftApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  const designations = (
    [
      ["fund", "/api/gift-funds", "funds"],
      ["campaign", "/api/gift-campaigns", "campaigns"],
    ] as const
  ).flatMap(([kind, path, plural]): OculusRoute[] => [
    {
      method: "GET",
      path,
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listGiftDesignations(context, kind);
        return result.ok ? { [plural]: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["key", kind], reply);
        if (extra) return extra;
        const result = await service.saveGiftDesignation(context, kind, body.key, body[kind], {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: `${path}/:key`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, [kind], reply);
        if (extra) return extra;
        const result = await service.saveGiftDesignation(
          context,
          kind,
          request.params.key ?? "",
          body[kind],
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
  ]);
  return [
    ...designations,
    {
      method: "GET",
      path: "/api/records/:id/gifts",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listGifts(context, idOf(request));
        return result.ok ? { gifts: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/gifts",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["gift"], reply);
        if (extra) return extra;
        const result = await service.saveGift(context, null, body.gift, { expectedVersion: 0 });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/gifts/${result.value.gift.id}`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/gifts/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["gift"], reply);
        if (extra) return extra;
        const result = await service.saveGift(context, idOf(request), body.gift, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/pledges",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listPledges(context, idOf(request));
        return result.ok ? { pledges: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "POST",
      path: "/api/pledges",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["pledge"], reply);
        if (extra) return extra;
        const result = await service.savePledge(context, null, body.pledge, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply
          .status(201)
          .header("etag", tag(result.value.version))
          .header("location", `/api/pledges/${result.value.pledge.id}`);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/pledges/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["pledge"], reply);
        if (extra) return extra;
        const result = await service.savePledge(context, idOf(request), body.pledge, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/pledges/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.pledgeHistory(context, idOf(request));
        return result.ok ? { versions: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "GET",
      path: "/api/gifts/:id/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.giftHistory(context, idOf(request));
        return result.ok ? { versions: result.value } : refused(result, reply, log);
      }),
    },
  ];
}

/**
 * Volunteers and their hours over HTTP (T-142e, D-338): read with
 * `donors.view` and saved with `donors.edit` where the agent is within reach;
 * an agent or entry out of reach, another organization's and a missing one
 * answer `404`; the organization's hours by year only for people holding
 * `donors.view` on every site.
 *
 * - `GET /api/records/:id/volunteer`: `{ profile?, hours, totalHours }`.
 * - `PUT /api/records/:id/volunteer` `{ volunteer }` (`If-Match`, or none for a new one).
 * - `POST /api/volunteer-hours` `{ entry }`; `PUT /api/volunteer-hours/:id` with `If-Match`.
 * - `GET /api/volunteer-hours/by-year`: `{ years }`.
 */
export function volunteerApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  const idOf = (request: OculusRequest): string => request.params.id ?? "";
  return [
    {
      method: "GET",
      path: "/api/records/:id/volunteer",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readVolunteer(context, idOf(request));
        if (!result.ok) return refused(result, reply, log);
        if (result.value.profile !== undefined)
          reply.header("etag", tag(result.value.profile.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/volunteer",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion =
          request.headers["if-match"] === undefined ? 0 : ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["volunteer"], reply);
        if (extra) return extra;
        const result = await service.saveVolunteer(context, idOf(request), body.volunteer, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "POST",
      path: "/api/volunteer-hours",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["entry"], reply);
        if (extra) return extra;
        const result = await service.saveVolunteerHours(context, null, body.entry, {
          expectedVersion: 0,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.status(201).header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/volunteer-hours/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["entry"], reply);
        if (extra) return extra;
        const result = await service.saveVolunteerHours(context, idOf(request), body.entry, {
          expectedVersion,
        });
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", tag(result.value.version));
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/volunteer-hours/by-year",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.volunteerTotals(context);
        return result.ok ? { years: result.value } : refused(result, reply, log);
      }),
    },
  ];
}

/** Every route of this module: loaded on first use (staff-api.ts `GIVING_ROUTES`, D-273). */
export function givingApiRoutes(shared: Shared): OculusRoute[] {
  return [...membershipApiRoutes(shared), ...giftApiRoutes(shared), ...volunteerApiRoutes(shared)];
}
