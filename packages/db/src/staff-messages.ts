/**
 * Messages between the people who sign in, in storage (S-3300, D-1501;
 * migration 1501). Every read takes the person who asks, and gives only the
 * conversations they are in. Loaded through `@oculus/db/on-demand`.
 */
import type { OrganizationId, RecordId, UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

const STAMP = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
/** The most conversations listed at once: the newest. */
export const MAX_CONVERSATIONS = 200;
/** The most messages read at once: the newest before the one asked for. */
export const MAX_MESSAGES = 100;

export interface ConversationPerson {
  readonly userId: UserId;
  readonly displayName: string;
  readonly photo: string | null;
  /** The last message they have opened. */
  readonly readThrough: number;
}

export interface ConversationRow {
  readonly id: string;
  readonly name: string;
  readonly people: readonly ConversationPerson[];
  readonly lastAt: string;
  readonly last: {
    readonly author: UserId;
    readonly body: string;
    readonly attached: number;
  } | null;
  readonly unread: number;
}

export interface MessageRow {
  readonly seq: number;
  readonly author: UserId;
  readonly body: string;
  /** Each item, and the site it is on; null once it is gone. */
  readonly records: readonly { readonly recordId: RecordId; readonly siteId: string | null }[];
  readonly files: readonly { readonly id: string; readonly name: string; readonly size: number }[];
  readonly sentAt: string;
}

/** The conversations someone is in, newest first; `find`: by a person's name, the group's or words said. */
export async function listConversations(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  options: { readonly find?: string; readonly id?: string } = {},
): Promise<readonly ConversationRow[]> {
  const like = `%${(options.find ?? "").replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await db.rows<{
    id: string;
    name: string;
    people: ConversationPerson[];
    last_at: string;
    last: ConversationRow["last"];
    unread: number;
  }>(sql`
    SELECT c.id::text AS id, c.name,
      to_char(c.last_at AT TIME ZONE 'UTC', ${STAMP}) AS last_at,
      (SELECT jsonb_agg(jsonb_build_object('userId', u.id, 'displayName', u.display_name,
                'photo', f.photo_mark, 'readThrough', p.read_through)
                ORDER BY lower(u.display_name), u.id)
         FROM public.staff_conversation_people p
         JOIN public.users u ON u.id = p.user_id
         LEFT JOIN public.staff_profiles f
           ON f.organization_id = p.organization_id AND f.user_id = p.user_id
         WHERE p.organization_id = c.organization_id AND p.conversation_id = c.id) AS people,
      (SELECT jsonb_build_object('author', m.author_id, 'body', left(m.body, 200),
                'attached', cardinality(m.records) + cardinality(m.files))
         FROM public.staff_messages m
         WHERE m.organization_id = c.organization_id AND m.conversation_id = c.id
           AND m.seq = c.last_seq) AS last,
      (SELECT count(*)::integer FROM public.staff_messages m
         WHERE m.organization_id = c.organization_id AND m.conversation_id = c.id
           AND m.seq > me.read_through AND m.author_id <> me.user_id) AS unread
    FROM public.staff_conversation_people me
    JOIN public.staff_conversations c
      ON c.organization_id = me.organization_id AND c.id = me.conversation_id
    WHERE me.organization_id = ${organizationId}::uuid AND me.user_id = ${userId}::uuid
      AND (${options.id ?? null}::uuid IS NULL OR c.id = ${options.id ?? null}::uuid)
      AND (${options.find === undefined} OR c.name ILIKE ${like}
        OR EXISTS (SELECT 1 FROM public.staff_conversation_people p
             JOIN public.users u ON u.id = p.user_id
             WHERE p.organization_id = c.organization_id AND p.conversation_id = c.id
               AND p.user_id <> me.user_id AND u.display_name ILIKE ${like})
        OR EXISTS (SELECT 1 FROM public.staff_messages m
             WHERE m.organization_id = c.organization_id AND m.conversation_id = c.id
               AND m.body ILIKE ${like}))
    ORDER BY c.last_at DESC, c.id
    LIMIT ${MAX_CONVERSATIONS}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        name: r.name,
        people: r.people,
        lastAt: r.last_at,
        last: r.last,
        unread: r.unread,
      }),
    ),
  );
}

/** How many messages wait for someone, for the number on the icon. */
export async function unreadStaffMessages(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<number> {
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n
    FROM public.staff_conversation_people me
    JOIN public.staff_messages m
      ON m.organization_id = me.organization_id AND m.conversation_id = me.conversation_id
      AND m.seq > me.read_through AND m.author_id <> me.user_id
    WHERE me.organization_id = ${organizationId}::uuid AND me.user_id = ${userId}::uuid`);
  return row?.n ?? 0;
}

/** A conversation's messages, oldest first: the newest, or those before one. Ask `listConversations` first whether the person is in it. */
export async function readMessages(
  db: Queryable,
  organizationId: OrganizationId,
  conversationId: string,
  before: number | null,
): Promise<{ readonly messages: readonly MessageRow[]; readonly more: boolean }> {
  const rows = await db.rows<{
    seq: number;
    author: UserId;
    body: string;
    records: MessageRow["records"];
    files: MessageRow["files"];
    sent_at: string;
  }>(sql`
    SELECT m.seq, m.author_id::text AS author, m.body, 
      coalesce((SELECT jsonb_agg(jsonb_build_object('recordId', x.id, 'siteId', r.site_id)
                  ORDER BY x.n)
         FROM unnest(m.records) WITH ORDINALITY AS x(id, n)
         LEFT JOIN public.records r
           ON r.organization_id = m.organization_id AND r.id = x.id), '[]'::jsonb) AS records,
      coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name,
                  'size', octet_length(f.bytes)) ORDER BY array_position(m.files, f.id))
         FROM public.staff_files f
         WHERE f.organization_id = m.organization_id AND f.id = ANY(m.files)), '[]'::jsonb) AS files,
      to_char(m.sent_at AT TIME ZONE 'UTC', ${STAMP}) AS sent_at
    FROM public.staff_messages m
    WHERE m.organization_id = ${organizationId}::uuid
      AND m.conversation_id = ${conversationId}::uuid
      AND (${before}::integer IS NULL OR m.seq < ${before}::integer)
    ORDER BY m.seq DESC LIMIT ${MAX_MESSAGES + 1}`);
  return Object.freeze({
    more: rows.length > MAX_MESSAGES,
    messages: Object.freeze(
      rows
        .slice(0, MAX_MESSAGES)
        .reverse()
        .map((r) =>
          Object.freeze({
            seq: r.seq,
            author: r.author,
            body: r.body,
            records: r.records,
            files: r.files,
            sentAt: r.sent_at,
          }),
        ),
    ),
  });
}

/** Two people's one conversation, made when there is none; a new one for a group. */
export async function openConversation(
  tx: Queryable,
  organizationId: OrganizationId,
  people: readonly UserId[],
  name: string,
  by: UserId,
): Promise<string> {
  const pair = people.length === 2 ? [...people].sort().join(" ") : null;
  const [made] = await tx.rows<{ id: string }>(sql`
    INSERT INTO public.staff_conversations (organization_id, name, pair, created_by)
    VALUES (${organizationId}::uuid, ${pair === null ? name : ""}, ${pair}::text, ${by}::uuid)
    ON CONFLICT (organization_id, pair) DO UPDATE SET pair = excluded.pair
    RETURNING id::text AS id`);
  if (made === undefined) throw new Error("no conversation");
  await tx.execute(sql`
    INSERT INTO public.staff_conversation_people (organization_id, conversation_id, user_id)
    SELECT ${organizationId}::uuid, ${made.id}::uuid, p
    FROM unnest(${people}::uuid[]) AS p
    ON CONFLICT DO NOTHING`);
  return made.id;
}

/** Sends one, and answers its number. Whoever sends it has read up to it. */
export async function insertStaffMessage(
  tx: Queryable,
  organizationId: OrganizationId,
  conversationId: string,
  author: UserId,
  words: {
    readonly body: string;
    readonly records: readonly string[];
    readonly files: readonly string[];
  },
): Promise<number> {
  const [row] = await tx.rows<{ seq: number }>(sql`
    UPDATE public.staff_conversations SET last_seq = last_seq + 1, last_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${conversationId}::uuid
    RETURNING last_seq AS seq`);
  if (row === undefined) throw new Error("no conversation");
  await tx.execute(sql`
    INSERT INTO public.staff_messages
      (organization_id, conversation_id, seq, author_id, body, records, files)
    VALUES (${organizationId}::uuid, ${conversationId}::uuid, ${row.seq}::integer,
      ${author}::uuid, ${words.body}, ${words.records}::uuid[], ${words.files}::uuid[])`);
  await markConversationRead(tx, organizationId, conversationId, author, row.seq);
  return row.seq;
}

/** Marks read up to a message; never back. */
export async function markConversationRead(
  tx: Queryable,
  organizationId: OrganizationId,
  conversationId: string,
  userId: UserId,
  through: number,
): Promise<void> {
  await tx.execute(sql`
    UPDATE public.staff_conversation_people p
    SET read_through = greatest(p.read_through, least(${through}::integer, c.last_seq))
    FROM public.staff_conversations c
    WHERE c.organization_id = p.organization_id AND c.id = p.conversation_id
      AND p.organization_id = ${organizationId}::uuid
      AND p.conversation_id = ${conversationId}::uuid AND p.user_id = ${userId}::uuid`);
}

/** Of these, the ones this person added and hasn't sent; they count as sent from now. */
export async function useStaffFiles(
  tx: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  ids: readonly string[],
): Promise<number> {
  if (ids.length === 0) return 0;
  return tx.execute(sql`
    UPDATE public.staff_files SET used = true
    WHERE organization_id = ${organizationId}::uuid AND added_by = ${userId}::uuid
      AND NOT used AND id = ANY(${ids}::uuid[])`);
}

/** Keeps a file until it is sent; drops what this person left unsent for a day. Undefined when too many wait. */
export async function insertStaffFile(
  tx: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  file: { readonly name: string; readonly bytes: Uint8Array },
  maxWaiting: number,
): Promise<string | undefined> {
  await tx.execute(sql`
    DELETE FROM public.staff_files
    WHERE organization_id = ${organizationId}::uuid AND added_by = ${userId}::uuid
      AND NOT used AND added_at < clock_timestamp() - interval '1 day'`);
  const [row] = await tx.rows<{ id: string }>(sql`
    INSERT INTO public.staff_files (organization_id, added_by, name, bytes)
    SELECT ${organizationId}::uuid, ${userId}::uuid, ${file.name}, ${file.bytes}::bytea
    WHERE (SELECT count(*) FROM public.staff_files
           WHERE organization_id = ${organizationId}::uuid AND added_by = ${userId}::uuid
             AND NOT used) < ${maxWaiting}
    RETURNING id::text AS id`);
  return row?.id;
}

/** A file's bytes, for whoever added it and for the people of a conversation it was sent in. */
export async function readStaffFile(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  id: string,
): Promise<{ readonly name: string; readonly bytes: Uint8Array } | undefined> {
  const [row] = await db.rows<{ name: string; bytes: string }>(sql`
    SELECT f.name, encode(f.bytes, 'base64') AS bytes
    FROM public.staff_files f
    WHERE f.organization_id = ${organizationId}::uuid AND f.id = ${id}::uuid
      AND (f.added_by = ${userId}::uuid OR EXISTS (
        SELECT 1 FROM public.staff_messages m
        JOIN public.staff_conversation_people p
          ON p.organization_id = m.organization_id AND p.conversation_id = m.conversation_id
        WHERE m.organization_id = f.organization_id AND m.files @> ARRAY[f.id]
          AND p.user_id = ${userId}::uuid)
        -- A ticket's, for whoever sent it and system managers (S-3310).
        OR EXISTS (
        SELECT 1 FROM public.staff_ticket_posts p
        JOIN public.staff_tickets t ON t.organization_id = p.organization_id AND t.number = p.number
        JOIN public.users u ON u.id = ${userId}::uuid
        WHERE p.organization_id = f.organization_id AND p.files @> ARRAY[f.id]
          AND (u.system_admin OR (t.reporter_id = u.id AND p.kind <> 'note'))))`);
  return row === undefined
    ? undefined
    : { name: row.name, bytes: new Uint8Array(Buffer.from(row.bytes, "base64")) };
}

export interface StaffMailChoices {
  readonly messages: boolean;
  readonly tickets: boolean;
}

export async function readStaffMailChoices(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<StaffMailChoices> {
  const [row] = await db.rows<StaffMailChoices>(sql`
    SELECT messages, tickets FROM public.staff_mail_choices
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid`);
  return { messages: row?.messages ?? true, tickets: row?.tickets ?? true };
}

export async function saveStaffMailChoices(
  tx: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  choices: StaffMailChoices,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.staff_mail_choices (organization_id, user_id, messages, tickets)
    VALUES (${organizationId}::uuid, ${userId}::uuid, ${choices.messages}, ${choices.tickets})
    ON CONFLICT (organization_id, user_id) DO UPDATE
    SET messages = excluded.messages, tickets = excluded.tickets`);
}

/** Someone to email, with who wrote to them. */
export interface DueStaffMessageMail {
  readonly email: string;
  readonly from: readonly string[];
  readonly count: number;
}

/**
 * The people with messages unopened for `waitSeconds` and not emailed about,
 * marked emailed as they are taken, so two processes never both send one.
 * Nobody turned off, taken out of the organization or not wanting them.
 */
export async function claimStaffMessageMail(
  tx: Queryable,
  options: { readonly waitSeconds: number; readonly limit: number },
): Promise<readonly DueStaffMessageMail[]> {
  const rows = await tx.rows<{ email: string; authors: string[]; count: number }>(sql`
    WITH due AS (
      SELECT p.organization_id, p.user_id,
        array_agg(DISTINCT a.display_name) AS authors, count(*)::integer AS count
      FROM public.staff_conversation_people p
      JOIN public.staff_messages m
        ON m.organization_id = p.organization_id AND m.conversation_id = p.conversation_id
        AND m.seq > greatest(p.read_through, p.emailed_through) AND m.author_id <> p.user_id
      JOIN public.users a ON a.id = m.author_id
      JOIN public.users u ON u.id = p.user_id AND u.disabled_at IS NULL
      WHERE (u.system_admin OR EXISTS (SELECT 1 FROM public.organization_members g
               WHERE g.organization_id = p.organization_id AND g.user_id = p.user_id))
        AND NOT EXISTS (SELECT 1 FROM public.staff_mail_choices c
               WHERE c.organization_id = p.organization_id AND c.user_id = p.user_id
                 AND NOT c.messages)
      GROUP BY p.organization_id, p.user_id
      HAVING min(m.sent_at) <= clock_timestamp() - make_interval(secs => ${options.waitSeconds})
      ORDER BY min(m.sent_at) LIMIT ${options.limit}
    ), taken AS (
      UPDATE public.staff_conversation_people p SET emailed_through = c.last_seq
      FROM due, public.staff_conversations c
      WHERE p.organization_id = due.organization_id AND p.user_id = due.user_id
        AND c.organization_id = p.organization_id AND c.id = p.conversation_id
        AND c.last_seq > p.emailed_through
      RETURNING p.organization_id, p.user_id
    )
    SELECT u.email, due.authors, due.count FROM due
    JOIN public.users u ON u.id = due.user_id
    WHERE EXISTS (SELECT 1 FROM taken t
      WHERE t.organization_id = due.organization_id AND t.user_id = due.user_id)`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ email: r.email, from: r.authors, count: r.count })),
  );
}
