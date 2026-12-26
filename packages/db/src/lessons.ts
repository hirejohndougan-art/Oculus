/**
 * The Lessons list (T-209d): a site's published pages that are lessons, for
 * the public page. Only what is live is read, so a draft, a page taken down
 * and an exhibit's page before the exhibit is published are never here.
 * Loaded with `import("@oculus/db/lessons")` where used, never at start-up.
 */
import { isOrganizationId, isSiteId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export interface ListedLesson {
  readonly title: string;
  readonly address: string;
  readonly from: number;
  readonly to: number;
  readonly subject: string;
  readonly time: string | null;
}

export interface LessonsFound {
  readonly lessons: readonly ListedLesson[];
  readonly total: number;
  /** Every grade and subject the site has a lesson for, whatever was chosen. */
  readonly grades: readonly number[];
  readonly subjects: readonly string[];
}

export async function listPublishedLessons(
  db: Queryable,
  organizationId: string,
  siteId: string,
  asked: {
    readonly grade?: number | undefined;
    readonly subject?: string | undefined;
    readonly offset: number;
    readonly limit: number;
  },
): Promise<LessonsFound> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) throw new TypeError("not an ID");
  // The index holds just these (1111). One whose lesson isn't as core writes it is left out.
  const all = sql`
    SELECT p.live_name AS title, p.live_address AS address,
           (p.live -> 'lesson' -> 'grades' ->> 'from')::integer AS from_grade,
           (p.live -> 'lesson' -> 'grades' ->> 'to')::integer AS to_grade,
           p.live -> 'lesson' ->> 'subject' AS subject, p.live -> 'lesson' ->> 'time' AS time
    FROM public.site_page_parts p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.kind = 'page' AND p.live ? 'lesson' AND p.live_address IS NOT NULL
      AND p.live -> 'lesson' -> 'grades' ->> 'from' ~ '^[0-9]{1,2}$'
      AND p.live -> 'lesson' -> 'grades' ->> 'to' ~ '^[0-9]{1,2}$'
      AND p.live -> 'lesson' ->> 'subject' IS NOT NULL`;
  const grade = asked.grade ?? null;
  const subject = asked.subject ?? null;
  const chosen = sql`
    (${grade}::integer IS NULL OR ${grade}::integer BETWEEN l.from_grade AND l.to_grade)
    AND (${subject}::text IS NULL OR lower(l.subject) = lower(${subject}::text))`;
  const lessons = await db.rows<ListedLesson>(sql`
    SELECT l.title, l.address, l.from_grade AS "from", l.to_grade AS "to", l.subject, l.time
    FROM (${all}) l WHERE ${chosen}
    ORDER BY l.from_grade, l.to_grade, lower(l.title), l.address
    OFFSET ${asked.offset} LIMIT ${asked.limit}`);
  const [sums] = await db.rows<{
    total: number;
    grades: number[] | null;
    subjects: string[] | null;
  }>(sql`
    WITH l AS (${all})
    SELECT (SELECT count(*)::integer FROM l WHERE ${chosen}) AS total,
           (SELECT array_agg(DISTINCT g ORDER BY g)
            FROM l, generate_series(l.from_grade, l.to_grade) AS g) AS grades,
           (SELECT array_agg(s.subject ORDER BY lower(s.subject))
            FROM (SELECT DISTINCT ON (lower(subject)) subject FROM l
                  ORDER BY lower(subject), subject) s) AS subjects`);
  return Object.freeze({
    lessons: Object.freeze(lessons),
    total: sums?.total ?? 0,
    grades: Object.freeze(sums?.grades ?? []),
    subjects: Object.freeze(sums?.subjects ?? []),
  });
}
