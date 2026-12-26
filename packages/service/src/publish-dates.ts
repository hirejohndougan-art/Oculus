/**
 * Publishing on a set date and time (T-207m, D-1081). A site manager sets it
 * on the organization's own clocks, for one exhibit or for the site's
 * design. Setting it goes through every check a publish has, there and then,
 * and undoes it: what would be refused is said while someone is there to put
 * it right. When the date comes the background job publishes, as the person
 * who set it and only if they still may, with every check again.
 *
 * What goes live is the draft as it was when the date was set, or nothing: a
 * draft changed since, by anyone, waits for a site manager to look at it, as
 * a publish by hand does (D-423). Loaded on demand; what is here runs inside
 * the caller's transaction, after the caller has checked who asks.
 */
import { issue, type OrganizationId, type SiteId, type UserId } from "@oculus/core";
import type { Queryable } from "@oculus/db";
import {
  MAX_PUBLISH_DAYS_AHEAD,
  cancelPublishDate,
  keepPublishDate,
  readPublishDate,
  setPublishDate,
  type PublishClock,
} from "@oculus/db/on-demand";
import type { ServiceRefusal, ServiceResult } from "./service.js";

interface Where {
  readonly tx: Queryable;
  readonly org: OrganizationId;
  readonly site: SiteId;
  readonly by: UserId;
}

/** How a publish is being made, when a person isn't making it by hand: a trial, or a date that came. */
export type PublishHow = { readonly trial: true } | { readonly dateId: string };
const TRIED = "publish_tried";
/** Whether a refusal is only a trial's way of undoing itself: every check passed. */
export const wasTried = (result: ServiceResult<unknown>): boolean =>
  !result.ok && result.issues[0]?.code === TRIED;

const refusal = (path: string, code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue([path], code, message)],
});

/** The last step of a publish, by hand or not: what it does to the owner's date. */
export async function datedPublish(
  { tx, org, site }: Omit<Where, "by">,
  owner: string,
  how: PublishHow | undefined,
): Promise<{ readonly ok: true } | ServiceRefusal> {
  if (how === undefined) {
    await cancelPublishDate(tx, org, site, owner);
    return { ok: true };
  }
  if ("trial" in how) return refusal("at", TRIED, "Every check passed.");
  return (await keepPublishDate(tx, how.dateId))
    ? { ok: true }
    : refusal("at", "date_gone", "The date was changed or taken away meanwhile.");
}

/** A date as its screen shows it. */
export interface PublishDateView {
  readonly timeZone: string;
  /** Now on the organization's clocks, `YYYY-MM-DDTHH:MM`. */
  readonly now: string;
  readonly date: {
    readonly state: "waiting" | "failed";
    readonly local: string;
    readonly at: string;
    readonly by: string;
    readonly reason?: string;
    /** The draft was changed since: it won't be published unless the date is set again. */
    readonly changedSince: boolean;
  } | null;
}

const view = ({ timeZone, now, date }: PublishClock, tag: string): PublishDateView =>
  Object.freeze({
    timeZone,
    now,
    date:
      date === undefined
        ? null
        : Object.freeze({
            state: date.state,
            local: date.local,
            at: date.at,
            by: date.by,
            ...(date.reason === undefined ? {} : { reason: date.reason }),
            changedSince: date.state === "waiting" && date.tag !== tag,
          }),
  });

export async function readDate(
  { tx, org, site }: Omit<Where, "by">,
  owner: string,
  tag: string,
): Promise<{ readonly ok: true; readonly value: PublishDateView }> {
  return { ok: true, value: view(await readPublishDate(tx, org, site, owner), tag) };
}

/** `YYYY-MM-DDTHH:MM`, a day there is; undefined for anything else. */
export function readLocalTime(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!/^\d{4}-(?:0[1-9]|1[0-2])-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return undefined;
  const day = new Date(`${value}:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value) ? value : undefined;
}

export const BAD_TIME = (): ServiceRefusal =>
  refusal("at", "invalid_publish_time", "Choose a day and a time to publish.");

/** Sets the owner's date for its draft as it is (`tag`); the publish has been tried already. */
export async function setDate(
  { tx, org, site, by }: Where,
  owner: string,
  asked: { readonly at: string; readonly tag: string; readonly confirm: unknown },
): Promise<{ readonly ok: true; readonly value: PublishDateView } | ServiceRefusal> {
  const kept = await setPublishDate(tx, org, site, owner, {
    local: asked.at,
    tag: asked.tag,
    confirmed: Array.isArray(asked.confirm) ? (asked.confirm as object[]) : [],
    by,
  });
  if (!kept) {
    return refusal(
      "at",
      "invalid_publish_time",
      `Choose a time still to come, within ${String(MAX_PUBLISH_DAYS_AHEAD)} days.`,
    );
  }
  return readDate({ tx, org, site }, owner, asked.tag);
}

/** Takes the owner's date away; nothing is published. */
export async function dropDate(
  { tx, org, site }: Omit<Where, "by">,
  owner: string,
  tag: string,
): Promise<{ readonly ok: true; readonly value: PublishDateView }> {
  await cancelPublishDate(tx, org, site, owner);
  return readDate({ tx, org, site }, owner, tag);
}
