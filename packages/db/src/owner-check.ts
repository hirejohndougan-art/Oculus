/**
 * T-126 (D-308): is this the database's owner, and is the password right?
 * The update run asks this once, as soon as the owner's password typed in
 * the admin's Updates tab reaches it, so a wrong password is said at once
 * instead of after the build. Connects, asks who owns Oculus's migration
 * bookkeeping table, and disconnects. Nothing is printed or kept: the
 * caller holds the connection string only in memory.
 */
import { openSession } from "./client.js";
import { sql } from "./sql.js";

export type OwnerCheck = "ok" | "wrong_password" | "not_owner" | "unreachable";

/** PostgreSQL's codes for a refused sign-in (invalid_password, invalid_authorization_specification). */
const SIGN_IN_REFUSED = new Set(["28P01", "28000"]);

export async function checkOwnerConnection(
  connectionString: string,
  timeoutMs = 10_000,
): Promise<OwnerCheck> {
  let session;
  try {
    session = await openSession(connectionString, "oculus-update-owner-check", timeoutMs);
  } catch (error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" && SIGN_IN_REFUSED.has(code) ? "wrong_password" : "unreachable";
  }
  try {
    const rows = await session.rows<{ owner: boolean }>(
      sql`SELECT tableowner = current_user AS owner FROM pg_catalog.pg_tables
          WHERE schemaname = 'public' AND tablename = 'oculus_migrations'`,
    );
    return rows[0]?.owner === true ? "ok" : "not_owner";
  } catch {
    return "unreachable";
  } finally {
    await session.close().catch(() => undefined);
  }
}
