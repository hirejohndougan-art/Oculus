/**
 * Off-site copies' settings (S-594, D-781), for the organization's system
 * managers: where its S3-compatible storage is, what was sent there, and
 * asking for copies kept only there to be deleted. The copying itself is
 * the background job's (packages/api's offsite-pass.ts). The secret is
 * sealed with the server's secret key and never read back. STAFF ONLY.
 */
import { issue, type OrganizationId } from "@oculus/core";
import type { Database, Queryable, SecretKeyring } from "@oculus/db";
import {
  askOffsiteRemoval,
  offsiteLists,
  offsiteSecretContext,
  offsiteSummary,
  readOffsiteConnection,
  readOffsiteSettings,
  readOffsiteState,
  sealSecret,
  sweepFixityDue,
  writeOffsiteSettings,
  type OffsiteConnection,
  type OffsiteListed,
  type OffsiteSettings,
  type OffsiteState,
  type OffsiteSummary,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import type { Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface OffsiteView {
  readonly settings: OffsiteSettings;
  readonly state: OffsiteState;
  /** null until the settings are saved. */
  readonly summary: OffsiteSummary | null;
  /** Files kept only off-site, bags there, and what couldn't be sent. */
  readonly files: readonly OffsiteListed[];
  readonly bags: readonly OffsiteListed[];
  readonly failing: readonly OffsiteListed[];
}

export interface OffsiteSettingsInput {
  readonly enabled: unknown;
  readonly address: unknown;
  readonly region: unknown;
  readonly keyId: unknown;
  /** Left out (undefined) keeps the one saved. */
  readonly secret?: unknown;
  readonly bags: unknown;
  readonly takeOver?: unknown;
  readonly version: unknown;
}

export interface OffsiteOperations {
  /** The settings (never the secret), what the job last found, the totals and the lists. */
  offsiteCopies(context: unknown): Promise<ServiceResult<OffsiteView>>;
  /**
   * Saves the settings when `version` is the one saved now; the secret
   * sealed. `problemWith` is what the server finds wrong with the address,
   * region or keys as typed (a code), if anything.
   */
  saveOffsiteSettings(
    context: unknown,
    input: OffsiteSettingsInput,
    keyring: SecretKeyring,
    problemWith: (given: {
      address: string;
      region: string;
      keyId: string;
      secret: string | undefined;
    }) => string | undefined,
  ): Promise<ServiceResult<OffsiteSettings>>;
  /** The saved settings with the sealed secret, to look at the storage now (the "Check" button). */
  offsiteConnection(context: unknown): Promise<ServiceResult<OffsiteConnection>>;
  /** Asks for copies to be deleted: `"files"` for every file kept only there, or their keys. */
  removeOffsiteCopies(
    context: unknown,
    what: unknown,
  ): Promise<ServiceResult<{ readonly asked: number }>>;
}

const refusal = (path: readonly string[], code: string, message: string): ServiceRefusal => ({
  ok: false,
  issues: [issue([...path], code, message)],
});
const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const NOT_SET = (): ServiceRefusal =>
  refusal([], "offsite_not_set", "Save where the off-site storage is first.");

/** Where each problem with the settings as typed belongs, and its words. */
const PROBLEMS: Readonly<Record<string, readonly [path: string, message: string]>> = {
  bad_address: [
    "address",
    "The address starts with https:// and names the bucket first in its path, such as https://s3.us-west-002.backblazeb2.com/my-bucket/oculus.",
  ],
  not_https: ["address", "The address must start with https://."],
  bad_region: ["region", "The region is small letters, digits and hyphens, such as us-west-002."],
  bad_keys: ["keyId", "The access key's ID or secret isn't in the form a storage service gives."],
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

export function offsiteOperations(db: Database, run: Runner): OffsiteOperations {
  const managed = <T>(
    operation: string,
    context: unknown,
    work: (
      tx: Queryable,
      who: { organizationId: OrganizationId; actor: string },
    ) => Promise<ServiceResult<T>>,
  ) =>
    run(operation, context, async (tx, who) => {
      const access = await readAccess(tx, who.organizationId, who.actor);
      if (!access.ok) return access;
      if (!access.value.systemManager) return NOT_PERMITTED();
      return work(tx, who);
    });

  return {
    async offsiteCopies(context) {
      const may = await managed("offsiteCopies", context, () =>
        Promise.resolve({ ok: true as const, value: null }),
      );
      if (!may.ok) return may;
      // Files attached and removed since the last run, so the numbers are of now.
      await sweepFixityDue(db, { budgetMs: 1_000 });
      return managed("offsiteCopies", context, async (tx, who) => {
        const settings = await readOffsiteSettings(tx, who.organizationId);
        const connection = await readOffsiteConnection(tx, who.organizationId);
        const lists =
          connection === undefined
            ? { files: [], bags: [], failing: [] }
            : await offsiteLists(tx, connection);
        return {
          ok: true,
          value: Object.freeze({
            settings,
            state: await readOffsiteState(tx, who.organizationId),
            summary: connection === undefined ? null : await offsiteSummary(tx, connection),
            ...lists,
          }),
        };
      });
    },

    async saveOffsiteSettings(context, input, keyring, problemWith) {
      return managed("saveOffsiteSettings", context, async (tx, who) => {
        const issues: ReturnType<typeof issue>[] = [];
        for (const name of ["enabled", "bags"] as const) {
          if (typeof input[name] !== "boolean") {
            issues.push(issue([name], "invalid_value", `${name} is true or false.`));
          }
        }
        if (input.takeOver !== undefined && typeof input.takeOver !== "boolean") {
          issues.push(issue(["takeOver"], "invalid_value", "takeOver is true or false."));
        }
        const version = input.version;
        if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
          issues.push(issue(["version"], "invalid_value", "version is the version saved now."));
        }
        const address = text(input.address).replace(/\/+$/, "");
        const region = text(input.region) || "us-east-1";
        const keyId = text(input.keyId);
        const secret = input.secret === undefined ? undefined : text(input.secret);
        const wrong = problemWith({ address, region, keyId, secret });
        if (wrong !== undefined) {
          const [path, message] = PROBLEMS[wrong] ?? ["address", "The address can't be used."];
          issues.push(issue([path], wrong, message));
        }
        if (issues.length > 0) return { ok: false, issues };
        // A saved secret never follows a changed address or key: it is entered again.
        const before = await readOffsiteSettings(tx, who.organizationId);
        if (
          secret === undefined &&
          (before.version === 0 || address !== before.address || keyId !== before.keyId)
        ) {
          return refusal(
            ["secret"],
            "required",
            before.version === 0
              ? "Enter the access key's secret."
              : "Enter the secret again for the new address or key.",
          );
        }
        const saved = await writeOffsiteSettings(
          tx,
          who.organizationId,
          {
            enabled: input.enabled === true,
            address,
            region,
            keyId,
            secret:
              secret === undefined
                ? null
                : {
                    sealed: sealSecret(
                      keyring,
                      Buffer.from(secret, "utf8"),
                      offsiteSecretContext(who.organizationId),
                    ),
                    hint: secret.slice(-4),
                  },
            bags: input.bags === true,
            takeOver: input.takeOver === true,
          },
          version as number,
          who.actor,
        );
        if (saved === "conflict") {
          return refusal(["version"], "conflict", "Someone else saved these settings meanwhile.");
        }
        if (saved === "secret_required") {
          return refusal(["secret"], "required", "Enter the access key's secret.");
        }
        return { ok: true, value: saved };
      });
    },

    async offsiteConnection(context) {
      return managed("offsiteConnection", context, async (tx, who) => {
        const connection = await readOffsiteConnection(tx, who.organizationId);
        return connection === undefined ? NOT_SET() : { ok: true, value: connection };
      });
    },

    async removeOffsiteCopies(context, what) {
      return managed("removeOffsiteCopies", context, async (tx, who) => {
        const keys =
          what === "files"
            ? what
            : Array.isArray(what) &&
                what.length > 0 &&
                what.length <= 500 &&
                what.every((k): k is string => typeof k === "string" && k.length <= 200)
              ? what
              : undefined;
        if (keys === undefined) {
          return refusal(["copies"], "invalid_value", 'copies is "files" or 1 to 500 keys.');
        }
        const connection = await readOffsiteConnection(tx, who.organizationId);
        if (connection === undefined) return NOT_SET();
        return {
          ok: true,
          value: { asked: await askOffsiteRemoval(tx, connection, keys, who.actor) },
        };
      });
    },
  };
}
