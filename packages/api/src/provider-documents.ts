/**
 * What a sign-in provider publishes, kept in the database for about an hour
 * (S-443, D-741), so on a shared host, where nothing stays in memory between
 * requests, a sign-in fetches only the token exchange. Kept values are
 * checked again as they are read. The keys are fetched again when a token
 * names one that isn't kept (the provider changed its keys) or doesn't match
 * the kept one, once per sign-in; the addresses after a token exchange that
 * failed. A database that can't keep or give them changes nothing: they are
 * fetched, as before.
 */
import type { Queryable } from "@oculus/db";
import {
  forgetProviderDocuments,
  keepProviderKeys,
  keepProviderMetadata,
  readProviderDocuments,
} from "@oculus/db/on-demand";
import {
  discoverProvider,
  fetchKeys,
  keptMetadata,
  type Jwk,
  type ProviderMetadata,
  type ProviderResult,
} from "./openid-connect.js";

export interface ProviderDocuments {
  readonly metadata: (issuer: string) => Promise<ProviderResult<ProviderMetadata>>;
  /** Runs `check` with the keys: the kept ones, then, if they don't do, new ones. */
  readonly withKeys: <T>(
    metadata: ProviderMetadata,
    check: (keys: readonly Jwk[]) => ProviderResult<T>,
  ) => Promise<ProviderResult<T>>;
  readonly forget: (issuer: string) => Promise<void>;
}

export function providerDocuments(
  db: Queryable,
  fetcher: typeof fetch,
  onError: (operation: string) => (error: unknown) => void,
): ProviderDocuments {
  async function quietly<T>(operation: string, run: () => Promise<T>): Promise<T | undefined> {
    try {
      return await run();
    } catch (error) {
      onError(operation)(error);
      return undefined;
    }
  }
  const read = (issuer: string) =>
    quietly("readProviderDocuments", () => readProviderDocuments(db, issuer));

  return {
    async metadata(issuer) {
      const kept = keptMetadata((await read(issuer))?.metadata, issuer);
      if (kept !== undefined) return { ok: true, value: kept };
      const found = await discoverProvider(fetcher, issuer);
      if (found.ok) {
        await quietly("keepProviderMetadata", () => keepProviderMetadata(db, issuer, found.value));
      }
      return found;
    },
    async withKeys(metadata, check) {
      const kept = (await read(metadata.issuer))?.keys;
      if (kept !== undefined) {
        const checked = check(
          kept.filter((k): k is Jwk => typeof k === "object" && k !== null && !Array.isArray(k)),
        );
        if (
          checked.ok ||
          (checked.reason !== "token_key_unknown" && checked.reason !== "token_signature")
        ) {
          return checked;
        }
      }
      const keys = await fetchKeys(fetcher, metadata);
      if (!keys.ok) return keys;
      const checked = check(keys.value);
      // Kept only once they have checked a token: never a set that did nothing.
      if (checked.ok) {
        await quietly("keepProviderKeys", () => keepProviderKeys(db, metadata.issuer, keys.value));
      }
      return checked;
    },
    async forget(issuer) {
      await quietly("forgetProviderDocuments", () => forgetProviderDocuments(db, issuer));
    },
  };
}
