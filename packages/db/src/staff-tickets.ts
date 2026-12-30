/**
 * Tickets in storage (S-3310, D-1502; migration 1502). Who may read one is
 * the service's: these give whatever is asked for. Loaded through
 * `@oculus/db/on-demand`.
 */
import type { OrganizationId, RecordId, UserId } from "@oculus/core";
import type { TicketKind, TicketState, TicketWeight } from "@oculus/core/staff-tickets";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

const STAMP = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
/** The most tickets listed at once: the ones changed last. */
export const MAX_TICKETS_LISTED = 500;

export interface TicketPerson {
  readonly userId: UserId;
  readonly displayName: string;
  readonly photo: string | null;
}
export interface TicketRow {
  readonly number: number;
  readonly kind: TicketKind;
  readonly title: string;
  readonly state: TicketState;
  readonly weight: TicketWeight | null;
  readonly place: string;
  readonly technical: string;
  readonly reporter: TicketPerson;
  readonly handler: TicketPerson | null;
  readonly lastSeq: number;
  readonly createdAt: string;
  readonly changedAt: string;
  /** Those who said "me too", by name. */
  readonly joined: readonly TicketPerson[];
  /** How far the person who asks has read, or null when it isn't one of theirs. */
  readonly readThrough: number | null;
}
export type TicketPostKind = "words" | "note" | "state" | "handler" | "passed";
export interface TicketPostRow {
  readonly seq: number;
  readonly author: TicketPerson;
  readonly kind: TicketPostKind;
  readonly body: string;
  readonly records: readonly { readonly recordId: RecordId; readonly siteId: string | null }[];
  readonly files: readonly { readonly id: string; readonly name: string; readonly size: number }[];
  /** A state, or the name of whoever was to handle it (empty: nobody). */
  readonly value: string;
  readonly postedAt: string;
}

/** Tickets, changed last first: all, or one; `mine`: only those the person sent, joined or handles. */
export async function listTickets(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  only: {
    readonly number?: number;
    readonly mine?: boolean;
    readonly kinds?: readonly TicketKind[];
    readonly states?: readonly TicketState[];
  } = {},
): Promise<readonly TicketRow[]> {
  const rows = await db.rows<{
    number: number;
    kind: TicketKind;
    title: string;
    state: TicketState;
    weight: TicketWeight | null;
    place: string;
    technical: string;
    reporter: TicketPerson;
    handler: TicketPerson | null;
    last_seq: number;
    created_at: string;
    changed_at: string;
    joined: TicketPerson[];
    read_through: number | null;
  }>(sql`
    WITH person AS (
      SELECT u.id, u.display_name, jsonb_build_object('userId', u.id,
        'displayName', u.display_name, 'photo', f.photo_mark) AS card
      FROM public.users u
      LEFT JOIN public.staff_profiles f
        ON f.organization_id = ${organizationId}::uuid AND f.user_id = u.id
    )
    SELECT t.number, t.kind, t.title, t.state, t.weight, t.place, t.technical,
      (SELECT card FROM person WHERE id = t.reporter_id) AS reporter,
      (SELECT card FROM person WHERE id = t.handler_id) AS handler,
      t.last_seq, to_char(t.created_at AT TIME ZONE 'UTC', ${STAMP}) AS created_at,
      to_char(t.changed_at AT TIME ZONE 'UTC', ${STAMP}) AS changed_at,
      coalesce((SELECT jsonb_agg(p.card ORDER BY lower(p.display_name), p.id)
        FROM public.staff_ticket_people j JOIN person p ON p.id = j.user_id
        WHERE j.organization_id = t.organization_id AND j.number = t.number AND j.joined),
        '[]'::jsonb) AS joined,
      me.read_through
    FROM public.staff_tickets t
    LEFT JOIN public.staff_ticket_people me
      ON me.organization_id = t.organization_id AND me.number = t.number
      AND me.user_id = ${userId}::uuid
    WHERE t.organization_id = ${organizationId}::uuid
      AND (${only.number ?? null}::integer IS NULL OR t.number = ${only.number ?? null}::integer)
      AND (${only.mine !== true} OR me.user_id IS NOT NULL)
      AND (${only.kinds === undefined} OR t.kind = ANY(${only.kinds ?? []}::text[]))
      AND (${only.states === undefined} OR t.state = ANY(${only.states ?? []}::text[]))
    ORDER BY t.changed_at DESC, t.number DESC
    LIMIT ${MAX_TICKETS_LISTED}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        number: r.number,
        kind: r.kind,
        title: r.title,
        state: r.state,
        weight: r.weight,
        place: r.place,
        technical: r.technical,
        reporter: r.reporter,
        handler: r.handler,
        lastSeq: r.last_seq,
        createdAt: r.created_at,
        changedAt: r.changed_at,
        joined: r.joined,
        readThrough: r.read_through,
      }),
    ),
  );
}

export async function readTicketPosts(
  db: Queryable,
  organizationId: OrganizationId,
  number: number,
): Promise<readonly TicketPostRow[]> {
  const rows = await db.rows<Omit<TicketPostRow, "postedAt"> & { posted_at: string }>(sql`
    SELECT p.seq, p.kind, p.body,
      CASE WHEN p.kind = 'handler'
        THEN coalesce((SELECT h.display_name FROM public.users h WHERE h.id::text = p.value), '')
        ELSE p.value END AS value,
      jsonb_build_object('userId', u.id, 'displayName', u.display_name,
        'photo', f.photo_mark) AS author,
      coalesce((SELECT jsonb_agg(jsonb_build_object('recordId', x.id, 'siteId', r.site_id)
                  ORDER BY x.n)
         FROM unnest(p.records) WITH ORDINALITY AS x(id, n)
         LEFT JOIN public.records r
           ON r.organization_id = p.organization_id AND r.id = x.id), '[]'::jsonb) AS records,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name,
                  'size', octet_length(s.bytes)) ORDER BY array_position(p.files, s.id))
         FROM public.staff_files s
         WHERE s.organization_id = p.organization_id AND s.id = ANY(p.files)), '[]'::jsonb) AS files,
      to_char(p.posted_at AT TIME ZONE 'UTC', ${STAMP}) AS posted_at
    FROM public.staff_ticket_posts p
    JOIN public.users u ON u.id = p.author_id
    LEFT JOIN public.staff_profiles f ON f.organization_id = p.organization_id AND f.user_id = u.id
    WHERE p.organization_id = ${organizationId}::uuid AND p.number = ${number}::integer
    ORDER BY p.seq`);
  return Object.freeze(
    rows.map(({ posted_at, ...r }) => Object.freeze({ ...r, postedAt: posted_at })),
  );
}

export interface NewTicket {
  readonly kind: TicketKind;
  readonly title: string;
  readonly weight: TicketWeight | null;
  readonly place: string;
  readonly technical: string;
}

/** Makes one, with the next number, and its sender among its people. */
export async function insertTicket(
  tx: Queryable,
  organizationId: OrganizationId,
  reporter: UserId,
  ticket: NewTicket,
): Promise<number> {
  await tx.rows(sql`
    SELECT pg_advisory_xact_lock(hashtextextended(${`staff-ticket:${organizationId}`}, 0))::text`);
  const [row] = await tx.rows<{ number: number }>(sql`
    INSERT INTO public.staff_tickets
      (organization_id, number, kind, title, weight, place, technical, reporter_id)
    SELECT ${organizationId}::uuid, coalesce(max(t.number), 0) + 1, ${ticket.kind}, ${ticket.title},
      ${ticket.weight}::text, ${ticket.place}, ${ticket.technical}, ${reporter}::uuid
    FROM public.staff_tickets t WHERE t.organization_id = ${organizationId}::uuid
    RETURNING number`);
  if (row === undefined) throw new Error("no ticket");
  await putTicketPerson(tx, organizationId, row.number, reporter);
  return row.number;
}

/** Among a ticket's people, so they hear of what is said in it; `joined` changes "me too". */
export async function putTicketPerson(
  tx: Queryable,
  organizationId: OrganizationId,
  number: number,
  userId: UserId,
  joined?: boolean,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.staff_ticket_people
      (organization_id, number, user_id, joined, read_through, emailed_through)
    SELECT t.organization_id, t.number, ${userId}::uuid, ${joined ?? false}, t.last_seq, t.last_seq
    FROM public.staff_tickets t
    WHERE t.organization_id = ${organizationId}::uuid AND t.number = ${number}::integer
    ON CONFLICT (organization_id, number, user_id) DO UPDATE
    SET joined = CASE WHEN ${joined !== undefined} THEN excluded.joined
                 ELSE staff_ticket_people.joined END`);
}

/** Someone who no longer wants it, and neither sent it nor handles it, hears no more of it. */
export async function dropTicketPerson(
  tx: Queryable,
  organizationId: OrganizationId,
  number: number,
  userId: UserId,
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.staff_ticket_people
    WHERE organization_id = ${organizationId}::uuid AND number = ${number}::integer
      AND user_id = ${userId}::uuid`);
}

export async function changeTicket(
  tx: Queryable,
  organizationId: OrganizationId,
  number: number,
  change: { readonly state?: TicketState; readonly handler?: UserId | null },
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.staff_tickets
    SET state = coalesce(${change.state ?? null}::text, state),
        handler_id = CASE WHEN ${change.handler !== undefined} THEN ${change.handler ?? null}::uuid
                     ELSE handler_id END
    WHERE organization_id = ${organizationId}::uuid AND number = ${number}::integer`);
}

/** Adds what was said or done; its author has read up to it. A note moves the ticket up no list. */
export async function insertTicketPost(
  tx: Queryable,
  organizationId: OrganizationId,
  number: number,
  author: UserId,
  post: {
    readonly kind: TicketPostKind;
    readonly body?: string;
    readonly records?: readonly string[];
    readonly files?: readonly string[];
    readonly value?: string;
  },
): Promise<number> {
  const [row] = await tx.rows<{ seq: number }>(sql`
    UPDATE public.staff_tickets
    SET last_seq = last_seq + 1,
        changed_at = CASE WHEN ${post.kind === "note"} THEN changed_at ELSE clock_timestamp() END
    WHERE organization_id = ${organizationId}::uuid AND number = ${number}::integer
    RETURNING last_seq AS seq`);
  if (row === undefined) throw new Error("no ticket");
  await tx.execute(sql`
    INSERT INTO public.staff_ticket_posts
      (organization_id, number, seq, author_id, kind, body, records, files, value)
    VALUES (${organizationId}::uuid, ${number}::integer, ${row.seq}::integer, ${author}::uuid,
      ${post.kind}, ${post.body ?? ""}, ${post.records ?? []}::uuid[], ${post.files ?? []}::uuid[],
      ${post.value ?? ""})`);
  await markTicketRead(tx, organizationId, number, author);
  return row.seq;
}

/** Marks everything in it read by someone, when they are among its people. */
export async function markTicketRead(
  tx: Queryable,
  organizationId: OrganizationId,
  number: number,
  userId: UserId,
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.staff_ticket_people p SET read_through = t.last_seq
    FROM public.staff_tickets t
    WHERE t.organization_id = p.organization_id AND t.number = p.number
      AND p.organization_id = ${organizationId}::uuid AND p.number = ${number}::integer
      AND p.user_id = ${userId}::uuid AND p.read_through < t.last_seq`);
}

/** What someone is told of in the bell: tickets of theirs with something new, and how many nobody has looked at. */
export async function ticketNews(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<{
  readonly answered: readonly {
    readonly number: number;
    readonly title: string;
    readonly seq: number;
    readonly at: string;
  }[];
  readonly fresh: { readonly count: number; readonly newest: string } | undefined;
}> {
  const answered = await db.rows<{ number: number; title: string; seq: number; at: string }>(sql`
    SELECT t.number, t.title, max(p.seq) AS seq,
      to_char(max(p.posted_at) AT TIME ZONE 'UTC', ${STAMP}) AS at
    FROM public.staff_ticket_people me
    JOIN public.staff_tickets t
      ON t.organization_id = me.organization_id AND t.number = me.number
    JOIN public.staff_ticket_posts p
      ON p.organization_id = t.organization_id AND p.number = t.number
      AND p.seq > me.read_through AND p.author_id <> me.user_id AND p.kind <> 'note'
    WHERE me.organization_id = ${organizationId}::uuid AND me.user_id = ${userId}::uuid
    GROUP BY t.number, t.title ORDER BY max(p.posted_at) DESC LIMIT 50`);
  const [fresh] = await db.rows<{ count: number; newest: string | null }>(sql`
    SELECT count(*)::integer AS count,
      to_char(max(created_at) AT TIME ZONE 'UTC', ${STAMP}) AS newest
    FROM public.staff_tickets
    WHERE organization_id = ${organizationId}::uuid AND state = 'new'
      AND reporter_id <> ${userId}::uuid`);
  return {
    answered,
    fresh:
      fresh === undefined || fresh.newest === null
        ? undefined
        : { count: fresh.count, newest: fresh.newest },
  };
}

/** Someone to email about tickets: numbers only, never a title or a word of one. */
export interface DueTicketMail {
  readonly email: string;
  readonly answered: readonly number[];
  readonly fresh: number;
}

/**
 * Those to email: a ticket of theirs has something new they haven't read for
 * `waitSeconds`, or (system managers) one has come in. Marked as they are
 * taken, as `claimStaffMessageMail` does.
 */
export async function claimTicketMail(
  tx: Queryable,
  options: { readonly waitSeconds: number },
): Promise<readonly DueTicketMail[]> {
  const wants = sql`u.disabled_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.staff_mail_choices c
      WHERE c.organization_id = t.organization_id AND c.user_id = u.id AND NOT c.tickets)`;
  const answered = await tx.rows<{ email: string; number: number }>(sql`
    WITH due AS (
      SELECT me.organization_id, me.number, me.user_id, max(p.seq) AS seq
      FROM public.staff_ticket_people me
      JOIN public.staff_ticket_posts p
        ON p.organization_id = me.organization_id AND p.number = me.number
        AND p.seq > greatest(me.read_through, me.emailed_through)
        AND p.author_id <> me.user_id AND p.kind <> 'note'
      GROUP BY me.organization_id, me.number, me.user_id
      HAVING min(p.posted_at) <= clock_timestamp() - make_interval(secs => ${options.waitSeconds})
      LIMIT 200
    ), taken AS (
      UPDATE public.staff_ticket_people me SET emailed_through = due.seq
      FROM due WHERE me.organization_id = due.organization_id AND me.number = due.number
        AND me.user_id = due.user_id AND me.emailed_through < due.seq
      RETURNING me.organization_id, me.number, me.user_id
    )
    SELECT u.email, t.number FROM taken t JOIN public.users u ON u.id = t.user_id
    WHERE ${wants}
      AND (u.system_admin OR EXISTS (SELECT 1 FROM public.organization_members g
             WHERE g.organization_id = t.organization_id AND g.user_id = u.id))
    ORDER BY u.email, t.number`);
  const fresh = await tx.rows<{ email: string; count: number }>(sql`
    WITH t AS (
      UPDATE public.staff_tickets SET announced = true
      WHERE NOT announced
        AND created_at <= clock_timestamp() - make_interval(secs => ${options.waitSeconds})
      RETURNING organization_id, reporter_id, state
    )
    SELECT u.email, count(*)::integer AS count
    FROM t JOIN public.users u ON u.system_admin AND u.id <> t.reporter_id
    WHERE t.state = 'new' AND ${wants} GROUP BY u.email`);
  const mails = new Map<string, { email: string; answered: number[]; fresh: number }>();
  const of = (email: string) => {
    const mail = mails.get(email) ?? { email, answered: [], fresh: 0 };
    mails.set(email, mail);
    return mail;
  };
  for (const r of answered) of(r.email).answered.push(r.number);
  for (const r of fresh) of(r.email).fresh += r.count;
  return [...mails.values()];
}
