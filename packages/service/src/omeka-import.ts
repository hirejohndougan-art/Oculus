/**
 * Carrying out an Omeka S import plan (T-093b, D-526).
 *
 * `runOmekaImport` takes `planOmekaImport`'s plan and makes it real through
 * an `OmekaImportPort`: the operations it needs, each of which the real
 * port does through the ordinary service operations as the admin who
 * started the import (so every permission, check, lock and the approval
 * step apply, and the change log names them). The order:
 *
 * 1. the setup: the mapping's new fields on the template, the `omeka_id`
 *    identifier type ("Former Omeka ID", staff only) if missing;
 * 2. collections (item sets), then items filed in them, then digital assets
 *    representing the items, each with its original attached (the normal
 *    upload path: virus scan, checksums, thumbnails, tiles), in the item's
 *    order; then each item's files are put in Omeka's order (S-878), unless
 *    the item has an order already (one staff set since is kept);
 * 3. links between records (made once both exist);
 * 4. publishing what the plan publishes; a record the publish check
 *    refuses stays a draft and is reported;
 * 5. the old links' redirects (T-098) for what is published.
 *
 * **Re-running** (and resuming a stopped run) finds each record by its
 * `omeka_id` identifier. A record found is updated only when the plan's
 * title or values differ from it: the plan's fields are laid over the
 * record's own, so fields the import doesn't fill (ones staff added in
 * Oculus) are kept. A record filed somewhere stays there: staff may have
 * arranged it since (S-1823). Nothing is made twice. A record already
 * published is never withdrawn by an import, and one staff withdrew is never
 * published again (reported as `withdrawn_here`).
 *
 * **Copied by hand before** (S-1005): a record a person confirmed is an Omeka
 * item is left exactly as it is, never updated, filed, linked or published
 * here. The item's files it has already aren't added again; others are, as
 * scans of it; links to it and its old addresses' redirects are made.
 *
 * **Stopping**: the signal is checked before each record; a stopped run
 * answers what it did, and running again goes on from there.
 *
 * A record that fails is reported with its refusal's code and the run goes
 * on (an item whose collection failed is made unfiled; an asset whose item
 * failed is skipped).
 */
import type { JsonValue } from "@oculus/core";
import {
  MAX_OMEKA_REPORT_ENTRIES,
  OMEKA_ID_TYPE,
  planOmekaRedirects,
  type OmekaAssetPlan,
  type OmekaImported,
  type OmekaImportPlan,
  type OmekaKnownRecords,
  type OmekaRecordPlan,
} from "@oculus/core/omeka";

/** A record the port found by its `omeka_id`. */
export interface OmekaFoundRecord {
  readonly recordId: string;
  readonly version: number;
  readonly title: string;
  readonly fields: Readonly<Record<string, JsonValue>>;
  readonly parentId?: string;
  readonly represents?: string;
  readonly published: boolean;
  /** Staff took it off the public site. */
  readonly withdrawn?: boolean;
  /** Digital assets: the file it holds, if any. */
  readonly fileId?: string;
}

/** What a port operation answers: a value, or a refusal's code. */
export type PortResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: string };

/** A new or changed record, as the service's record draft has it. */
export interface OmekaRecordDraft {
  readonly kind: "archival_unit" | "object" | "digital_asset";
  readonly title: string;
  readonly templateKey: string;
  readonly fields: Readonly<Record<string, JsonValue>>;
  readonly level?: "collection";
  readonly parentId?: string;
  readonly represents?: string;
  readonly mediaType?: string;
}

/** The operations the import needs; the real one goes through the service. */
export interface OmekaImportPort {
  /** Adds the template's new fields and the identifier type when missing. */
  prepare(plan: OmekaImportPlan): Promise<PortResult<void>>;
  findByOmekaId(omekaId: number): Promise<PortResult<OmekaFoundRecord | undefined>>;
  /** Reads one record a person confirmed is the Omeka item (S-1005). */
  read(recordId: string): Promise<PortResult<OmekaFoundRecord>>;
  create(
    draft: OmekaRecordDraft,
    omekaId: number,
  ): Promise<PortResult<{ readonly recordId: string; readonly version: number }>>;
  update(
    recordId: string,
    version: number,
    draft: OmekaRecordDraft,
  ): Promise<PortResult<{ readonly version: number }>>;
  /** Attaches the original kept at `file.path` in the snapshot to the asset. */
  attach(
    recordId: string,
    version: number,
    file: OmekaAssetPlan["file"],
  ): Promise<PortResult<{ readonly fileId: string; readonly version: number }>>;
  publish(recordId: string, version: number): Promise<PortResult<{ readonly version: number }>>;
  /**
   * Puts the item's scans in this order (S-878), unless the item has an
   * order already; answers whether it changed anything.
   */
  orderScans(itemId: string, scanIds: readonly string[]): Promise<PortResult<boolean>>;
  /** Saves the site's redirects; answers how many the site had before. */
  redirectsBefore(): Promise<PortResult<number>>;
  saveRedirects(
    redirects: readonly { readonly from: string; readonly to: string }[],
  ): Promise<PortResult<number>>;
}

export interface OmekaImportOptions {
  /** The template the records use (the plan's, by key). */
  readonly templateKey: string;
  /** The Omeka installation's path for old links (`omekaBasePath(manifest.source)`). */
  readonly basePath: string;
  /** Every Omeka site's slug, for item sets' old links. */
  readonly siteSlugs: readonly string[];
  /** Records already here, by Omeka ID, each confirmed by a person (S-1005). */
  readonly known?: OmekaKnownRecords;
  readonly signal?: AbortSignal;
  readonly onProgress?: (done: number, total: number) => void;
}

export interface OmekaImportFailure {
  readonly omekaId: number;
  readonly step: "find" | "create" | "update" | "attach" | "order" | "link" | "publish";
  readonly code: string;
}

export interface OmekaImportResult {
  readonly stopped: boolean;
  /** The setup failed: nothing else was tried. */
  readonly prepareFailed?: string;
  readonly created: number;
  readonly updated: number;
  readonly unchanged: number;
  /** Items, item sets and files already here, copied by hand, left as they are (S-1005). */
  readonly alreadyHere: number;
  readonly filesAttached: number;
  readonly linked: number;
  readonly published: number;
  readonly failures: readonly OmekaImportFailure[];
  readonly failureCount: number;
  readonly redirects: number;
  readonly redirectsOverLimit: number;
  readonly redirectsFailed?: string;
}

/** JSON with object keys sorted, to compare values. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** The record a link value names, or its JSON when it is something else. */
function linkedId(value: JsonValue): string {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    const id = (value as Readonly<Record<string, JsonValue>>).recordId;
    if (typeof id === "string") return id;
  }
  return canonical(value);
}

/** Runs the plan (see the module's comment). Never throws for a refusal. */
export async function runOmekaImport(
  plan: OmekaImportPlan,
  port: OmekaImportPort,
  options: OmekaImportOptions,
): Promise<OmekaImportResult> {
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  let alreadyHere = 0;
  let filesAttached = 0;
  let linked = 0;
  let published = 0;
  let failureCount = 0;
  const failures: OmekaImportFailure[] = [];
  const fail = (omekaId: number, step: OmekaImportFailure["step"], code: string): void => {
    failureCount += 1;
    if (failures.length < MAX_OMEKA_REPORT_ENTRIES) failures.push({ omekaId, step, code });
  };
  const result = (stopped: boolean, extra: Partial<OmekaImportResult> = {}): OmekaImportResult => ({
    stopped,
    created,
    updated,
    unchanged,
    alreadyHere,
    filesAttached,
    linked,
    published,
    failures,
    failureCount,
    redirects: 0,
    redirectsOverLimit: 0,
    ...extra,
  });
  const prepared = await port.prepare(plan);
  if (!prepared.ok) return result(false, { prepareFailed: prepared.code });

  const total = plan.collections.length + plan.items.length + plan.assets.length;
  let done = 0;
  const made = new Map<
    number,
    {
      recordId: string;
      version: number;
      published: boolean;
      title: string;
      fields: Readonly<Record<string, JsonValue>>;
    }
  >();
  /** Records staff withdrew since an earlier run, by Omeka ID. */
  const withdrawn = new Set<number>();
  const stopped = (): boolean => options.signal?.aborted === true;

  /** Makes or updates one record; answers it, or undefined when it failed. */
  const upsert = async (
    p: OmekaRecordPlan,
    draft: OmekaRecordDraft,
  ): Promise<
    { recordId: string; version: number; published: boolean; fileId?: string } | undefined
  > => {
    const here = options.known?.get(p.omekaId);
    if (here !== undefined) {
      const r = await port.read(here.recordId);
      if (!r.ok) {
        // Not made instead: that would be the second copy this is here to prevent.
        fail(p.omekaId, "find", r.code);
        return undefined;
      }
      alreadyHere += 1;
      const { recordId, version, published, title, fields } = r.value;
      made.set(p.omekaId, { recordId, version, published, title, fields });
      return {
        recordId,
        version,
        published,
        ...(here.fileId === undefined ? {} : { fileId: here.fileId }),
      };
    }
    const found = await port.findByOmekaId(p.omekaId);
    if (!found.ok) {
      fail(p.omekaId, "find", found.code);
      return undefined;
    }
    if (found.value === undefined) {
      const c = await port.create(draft, p.omekaId);
      if (!c.ok) {
        fail(p.omekaId, "create", c.code);
        return undefined;
      }
      created += 1;
      made.set(p.omekaId, {
        ...c.value,
        published: false,
        title: draft.title,
        fields: draft.fields,
      });
      return { ...c.value, published: false };
    }
    const r = found.value;
    if (r.withdrawn === true) withdrawn.add(p.omekaId);
    const parentId = r.parentId ?? draft.parentId;
    // The plan's fields over the record's own: fields the import doesn't fill are kept.
    const fields = { ...r.fields, ...draft.fields };
    const same =
      r.title === draft.title &&
      canonical(fields) === canonical(r.fields) &&
      (parentId ?? null) === (r.parentId ?? null) &&
      (draft.represents ?? null) === (r.represents ?? null);
    if (same) {
      unchanged += 1;
      made.set(p.omekaId, {
        recordId: r.recordId,
        version: r.version,
        published: r.published,
        title: r.title,
        fields: r.fields,
      });
      return {
        recordId: r.recordId,
        version: r.version,
        published: r.published,
        ...(r.fileId === undefined ? {} : { fileId: r.fileId }),
      };
    }
    const u = await port.update(r.recordId, r.version, {
      ...draft,
      fields,
      ...(parentId === undefined ? {} : { parentId }),
    });
    if (!u.ok) {
      fail(p.omekaId, "update", u.code);
      made.set(p.omekaId, {
        recordId: r.recordId,
        version: r.version,
        published: r.published,
        title: r.title,
        fields: r.fields,
      });
      return undefined;
    }
    updated += 1;
    made.set(p.omekaId, {
      recordId: r.recordId,
      version: u.value.version,
      published: r.published,
      title: draft.title,
      fields,
    });
    return {
      recordId: r.recordId,
      version: u.value.version,
      published: r.published,
      ...(r.fileId === undefined ? {} : { fileId: r.fileId }),
    };
  };
  const tick = (): void => {
    done += 1;
    options.onProgress?.(done, total);
  };

  for (const c of plan.collections) {
    if (stopped()) return result(true);
    await upsert(c, {
      kind: "archival_unit",
      level: "collection",
      title: c.title,
      templateKey: options.templateKey,
      fields: c.fields,
    });
    tick();
  }
  for (const i of plan.items) {
    if (stopped()) return result(true);
    const parent =
      i.collectionOmekaId === undefined ? undefined : made.get(i.collectionOmekaId)?.recordId;
    await upsert(i, {
      kind: "object",
      title: i.title,
      templateKey: options.templateKey,
      fields: i.fields,
      ...(parent === undefined ? {} : { parentId: parent }),
    });
    tick();
  }
  const fileIds = new Map<number, string>();
  for (const a of plan.assets) {
    if (stopped()) return result(true);
    const item = made.get(a.itemOmekaId);
    if (item === undefined) {
      fail(a.omekaId, "create", "item_not_imported");
      tick();
      continue;
    }
    const asset = await upsert(a, {
      kind: "digital_asset",
      title: a.title,
      templateKey: options.templateKey,
      fields: a.fields,
      represents: item.recordId,
      mediaType: a.file.mediaType,
    });
    if (asset !== undefined && asset.fileId === undefined) {
      const attached = await port.attach(asset.recordId, asset.version, a.file);
      if (!attached.ok) {
        fail(a.omekaId, "attach", attached.code);
      } else {
        filesAttached += 1;
        fileIds.set(a.omekaId, attached.value.fileId);
        const m = made.get(a.omekaId);
        if (m !== undefined) made.set(a.omekaId, { ...m, version: attached.value.version });
      }
    } else if (asset?.fileId !== undefined) {
      fileIds.set(a.omekaId, asset.fileId);
    }
    tick();
  }

  // Each item's files in Omeka's order (S-878): the plan lists an item's
  // assets in it. An item with one file needs none.
  const scansOf = new Map<number, string[]>();
  for (const a of plan.assets) {
    const m = made.get(a.omekaId);
    if (m === undefined || made.get(a.itemOmekaId) === undefined) continue;
    scansOf.set(a.itemOmekaId, [...(scansOf.get(a.itemOmekaId) ?? []), m.recordId]);
  }
  for (const [itemOmekaId, scans] of scansOf) {
    if (scans.length < 2 || options.known?.has(itemOmekaId) === true) continue;
    if (stopped()) return result(true);
    const item = made.get(itemOmekaId);
    if (item === undefined) continue;
    const ordered = await port.orderScans(item.recordId, scans);
    if (!ordered.ok) fail(itemOmekaId, "order", ordered.code);
  }

  // Links, now that every record exists.
  const everyPlan: readonly (readonly [OmekaRecordPlan, OmekaRecordDraft["kind"]])[] = [
    ...plan.collections.map((c) => [c, "archival_unit"] as const),
    ...plan.items.map((i) => [i, "object"] as const),
    ...plan.assets.map((a) => [a, "digital_asset"] as const),
  ];
  for (const [p, kind] of everyPlan) {
    if (p.links.length === 0 || options.known?.has(p.omekaId) === true) continue;
    if (stopped()) return result(true);
    const m = made.get(p.omekaId);
    if (m === undefined) continue;
    // A record link is `{ recordId, label }`: the label is the target's title.
    const byField = new Map<string, { recordId: string; label: string }[]>();
    for (const link of p.links) {
      const target = made.get(link.omekaId);
      if (target === undefined) continue;
      const list = byField.get(link.field) ?? [];
      list.push({ recordId: target.recordId, label: target.title });
      byField.set(link.field, list);
    }
    const fields: Record<string, JsonValue> = { ...m.fields };
    let changed = false;
    for (const [field, values] of byField) {
      const before = Array.isArray(fields[field]) ? (fields[field] as readonly JsonValue[]) : [];
      // Linked already when a link names the same record, whatever its label.
      const have = new Set(before.map(linkedId));
      const add = values.filter((v) => !have.has(v.recordId));
      if (add.length > 0) {
        fields[field] = [...before, ...add];
        changed = true;
      }
    }
    if (!changed) continue;
    const found = await port.findByOmekaId(p.omekaId);
    if (!found.ok || found.value === undefined) {
      fail(p.omekaId, "link", found.ok ? "not_found" : found.code);
      continue;
    }
    const r = found.value;
    const u = await port.update(r.recordId, r.version, {
      kind,
      title: r.title,
      templateKey: options.templateKey,
      fields,
      ...(kind === "archival_unit" ? { level: "collection" as const } : {}),
      ...(r.parentId === undefined ? {} : { parentId: r.parentId }),
      ...(r.represents === undefined ? {} : { represents: r.represents }),
    });
    if (!u.ok) {
      fail(p.omekaId, "link", u.code);
      continue;
    }
    linked += 1;
    made.set(p.omekaId, { ...m, version: u.value.version, fields });
  }

  // Publishing what Omeka showed and can be shown.
  for (const [p] of everyPlan) {
    if (!p.publish || options.known?.has(p.omekaId) === true) continue;
    if (stopped()) return result(true);
    const m = made.get(p.omekaId);
    if (m === undefined || m.published) continue;
    if (withdrawn.has(p.omekaId)) {
      fail(p.omekaId, "publish", "withdrawn_here");
      continue;
    }
    const r = await port.publish(m.recordId, m.version);
    if (!r.ok) {
      fail(p.omekaId, "publish", r.code);
      continue;
    }
    published += 1;
    made.set(p.omekaId, { ...m, version: r.value.version, published: true });
  }

  // Old links to what is published.
  const imported: OmekaImported[] = [];
  for (const c of plan.collections) {
    const m = made.get(c.omekaId);
    if (m !== undefined)
      imported.push({
        omekaId: c.omekaId,
        kind: "item_set",
        recordId: m.recordId,
        published: m.published,
        siteSlugs: options.siteSlugs,
      });
  }
  for (const i of plan.items) {
    const m = made.get(i.omekaId);
    if (m !== undefined)
      imported.push({
        omekaId: i.omekaId,
        kind: "item",
        recordId: m.recordId,
        published: m.published,
        siteSlugs: i.siteSlugs,
      });
  }
  for (const a of plan.assets) {
    const m = made.get(a.omekaId);
    const fileId = fileIds.get(a.omekaId);
    if (m !== undefined && fileId !== undefined) {
      imported.push({
        omekaId: a.omekaId,
        kind: "media",
        recordId: m.recordId,
        published: m.published,
        fileId,
        ...(a.file.omekaFilename === undefined ? {} : { omekaFilename: a.file.omekaFilename }),
      });
    }
  }
  const before = await port.redirectsBefore();
  if (!before.ok) return result(false, { redirectsFailed: before.code });
  const redirectPlan = planOmekaRedirects(imported, options.basePath, before.value);
  const saved =
    redirectPlan.redirects.length === 0
      ? { ok: true as const, value: 0 }
      : await port.saveRedirects(redirectPlan.redirects);
  if (!saved.ok)
    return result(false, {
      redirectsFailed: saved.code,
      redirectsOverLimit: redirectPlan.overLimit,
    });
  return result(false, { redirects: saved.value, redirectsOverLimit: redirectPlan.overLimit });
}

export { OMEKA_ID_TYPE };
