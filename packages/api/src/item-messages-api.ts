/**
 * Messages from the public about an item over HTTP (T-196a), for a site's
 * managers: `GET /api/sites/:siteId/item-messages`
 * (`?state=&kind=&record=&before=&limit=`: `{ messages, next }`, urgent first,
 * then newest; `before` is the `next` given, as JSON), `GET`, `PUT`
 * (`{ state?, note?, junk? }`) and `DELETE /api/sites/:siteId/item-messages/:id`,
 * and `GET /api/records/:id/item-messages/count` (`{ all, unread }` over the
 * sites the person manages or reads). A site or message out of reach
 * answers 404. The people a site's managers choose to read them besides
 * themselves (T-196c5): `GET /api/sites/:siteId/item-message-readers`
 * (`{ readers, candidates }`), `PUT` and `DELETE …/item-message-readers/:userId`
 * (the list again); and `GET /api/sites/:siteId/item-message-access`
 * (`{ read, manage }`) for the admin's menu. The email to the managers when
 * messages arrive (T-196c3): `GET` and `PUT /api/sites/:siteId/item-message-alerts`
 * (`{ emailManagers }`). A photo or document sent with a message (T-196c2):
 * `GET /api/sites/:siteId/item-messages/:id/file`, always as a download,
 * for the message's readers; a scan the server won't send is refused as
 * files are, and a message without a file answers 404.
 * In Messages (S-3360): `GET /api/item-messages?junk=&state=&find=&before=&limit=`
 * is every site the person reads, `{ sites, messages, next, unread, junk,
 * urgentJunk, mail }` (`mail`: whether a reply can be emailed); `PUT` takes
 * `junk` too, and `POST /api/sites/:siteId/item-messages/:id/replies`
 * `{ body }` answers the visitor by email (`409 mail_not_set_up` without a
 * mail sender, `502 mail_failed` when it won't take it, nothing kept).
 * Loaded on first use (staff-api.ts `ITEM_MESSAGE_ROUTES`). Visitors send
 * through the public host (`/site/messages/:recordId`), never these routes.
 *
 * STAFF ONLY. Every value in a reply is data; a sender's contact details are
 * only ever in these replies.
 */
import type { RecordService } from "@oculus/service";
import { Refusal } from "./errors.js";
import { fileReply } from "./file-replies.js";
import type { VisitorReplyMailInput } from "./mail-messages.js";
import type { RateBucket } from "./rate-limit.js";
import type { OculusReply, OculusRequest, OculusRoute } from "./routes.js";
import {
  fileRefusal,
  objectBody,
  onlyKeys,
  queryNumber,
  queryText,
  refused,
  redactedError,
  type ApiLogRecord,
  type Handler,
} from "./staff-api.js";

interface Shared {
  /** Emails a visitor a reply (S-3360): the mailer's, when email really goes out. */
  readonly reply?: ((mail: VisitorReplyMailInput) => Promise<void>) | undefined;
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}

/** A message out of reach answers as a missing one: 404. */
function missing(result: {
  readonly ok: false;
  readonly issues: readonly { code: string }[];
}): void {
  if (result.issues.length > 0 && result.issues.every((i) => i.code === "unknown_message")) {
    throw new Refusal(404, "not_found");
  }
}

/** `before` as the list gave it (JSON), or a value the service refuses. */
function cursorOf(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  if (text.length > 200) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}

export function itemMessageApiRoutes(shared: Shared): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/item-messages",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const state = queryText(request, "state");
        const find = queryText(request, "find");
        const before = cursorOf(queryText(request, "before"));
        const limit = queryNumber(request, "limit", 100);
        const result = await service.visitorMessages(context, {
          junk: queryText(request, "junk") === "true",
          ...(state === undefined ? {} : { state }),
          ...(find === undefined ? {} : { find }),
          ...(before === undefined ? {} : { before }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) return refused(result, reply, log);
        return { ...result.value, mail: shared.reply !== undefined };
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:siteId/item-messages/:id/replies",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["body"], reply);
        if (extra) return extra;
        const send = shared.reply;
        if (send === undefined) throw new Refusal(409, "mail_not_set_up");
        const result = await service.replyToItemMessage(
          context,
          request.params.siteId ?? "",
          request.params.id ?? "",
          body,
          async (mail) => {
            try {
              await send(mail);
            } catch (error) {
              log({ event: "service_error", operation: "visitorReply", ...redactedError(error) });
              throw new Refusal(502, "mail_failed");
            }
          },
        );
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(201);
        return { message: result.value };
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/item-messages",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const state = queryText(request, "state");
        const kind = queryText(request, "kind");
        const record = queryText(request, "record");
        const before = cursorOf(queryText(request, "before"));
        const limit = queryNumber(request, "limit", 100);
        const result = await service.listItemMessages(context, request.params.siteId ?? "", {
          ...(state === undefined ? {} : { state }),
          ...(kind === undefined ? {} : { kind }),
          ...(record === undefined ? {} : { recordId: record }),
          ...(before === undefined ? {} : { before }),
          ...(limit === undefined ? {} : { limit }),
        });
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/item-messages/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readItemMessage(
          context,
          request.params.siteId ?? "",
          request.params.id ?? "",
        );
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { message: result.value };
      }),
    },
    {
      // A visitor's file (T-196c2): always a download, never shown in the page.
      method: "GET",
      path: "/api/sites/:siteId/item-messages/:id/file",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.itemMessageFileContent(
          context,
          request.params.siteId ?? "",
          request.params.id ?? "",
        );
        if (!result.ok) {
          if (result.issues.every((i) => i.code === "unknown_file")) {
            throw new Refusal(404, "not_found");
          }
          missing(result);
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        const { file, open } = result.value;
        return fileReply({
          body: open,
          size: file.size,
          mediaType: file.mediaType,
          fileName: file.originalName,
          disposition: "attachment",
        });
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:siteId/item-messages/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["state", "note", "junk"], reply);
        if (extra) return extra;
        const result = await service.updateItemMessage(
          context,
          request.params.siteId ?? "",
          request.params.id ?? "",
          body,
        );
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        return { message: result.value };
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:siteId/item-messages/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.deleteItemMessage(
          context,
          request.params.siteId ?? "",
          request.params.id ?? "",
        );
        if (!result.ok) {
          missing(result);
          return refused(result, reply, log);
        }
        reply.status(204);
        return undefined;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/item-message-access",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.itemMessageAccess(context, request.params.siteId ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/item-message-readers",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listItemMessageReaders(context, request.params.siteId ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:siteId/item-message-readers/:userId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.addItemMessageReader(
          context,
          request.params.siteId ?? "",
          request.params.userId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:siteId/item-message-readers/:userId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.removeItemMessageReader(
          context,
          request.params.siteId ?? "",
          request.params.userId ?? "",
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/item-message-alerts",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.itemMessageAlertSetting(context, request.params.siteId ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:siteId/item-message-alerts",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["emailManagers"], reply);
        if (extra) return extra;
        const result = await service.setItemMessageAlertSetting(
          context,
          request.params.siteId ?? "",
          body,
        );
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/item-messages/count",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.itemMessageCount(context, request.params.id ?? "");
        if (!result.ok) return refused(result, reply, log);
        return result.value;
      }),
    },
  ];
}
