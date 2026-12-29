/**
 * A record file's preservation history as a PREMIS 3.0 document (T-144b3,
 * D-545): the file object (its SHA-256 as identifier and fixity, its size,
 * format and name), its events oldest first, and the agents they link to.
 * Loaded with the route that asks for it, never at start-up.
 *
 * Agents: a person by their account (`user:<uuid>`, named while the account
 * is known), Oculus's own background work by its name (`system:fixity`),
 * and an identifying program as it named itself (`siegfried 1.11.1`, its
 * name and version split at the first space). STAFF ONLY.
 */
import {
  writePremis,
  type PremisAgent,
  type PremisEvent,
  type PremisEventType,
  type PremisFileObject,
} from "@oculus/core/premis";
import type { FileHistory, HistoryEvent } from "@oculus/db/on-demand";

const USER = /^user:[0-9a-f-]{36}$/;
const SYSTEM = /^system:([a-z][a-z0-9_-]{0,63})$/;

function agentOf(event: HistoryEvent): PremisAgent {
  if (USER.test(event.agent)) {
    return {
      id: event.agent,
      type: "person",
      ...(event.agentName === null ? {} : { name: event.agentName }),
    };
  }
  const system = SYSTEM.exec(event.agent);
  if (system !== null)
    return { id: event.agent, type: "software", name: `Oculus (${system[1] ?? ""})` };
  const space = event.agent.indexOf(" ");
  return space < 0
    ? { id: `software:${event.agent}`, type: "software", name: event.agent }
    : {
        id: `software:${event.agent}`,
        type: "software",
        name: event.agent.slice(0, space),
        version: event.agent.slice(space + 1),
      };
}

/** What was done, in a sentence, by event type. */
const DETAIL: Readonly<Record<PremisEventType, string>> = {
  ingestion: "The file was attached to the record and stored by its SHA-256.",
  "virus check": "The file's content was scanned for viruses.",
  "format identification": "The file's format was identified against PRONOM.",
  "fixity check":
    "The stored copy was read again and its SHA-256 compared with the one made at upload.",
  replication: "A copy of the content was made in another storage location.",
  migration: "A preservation copy was made from the content.",
  validation: "The content was checked against its format's rules.",
  deletion: "The content was deleted.",
  creation: "The content was made.",
};

function outcomeNote(event: HistoryEvent): string | undefined {
  const parts: string[] = [];
  if (event.format !== null) {
    const f = event.format;
    parts.push(
      [f.puid ?? "no PRONOM match", f.name, f.version ?? ""].filter((p) => p !== "").join(" "),
      `risk: ${f.risk.replace("_", " ")}`,
    );
  }
  if (event.location !== null) parts.push(`copy: ${event.location}`);
  if (event.code !== null) parts.push(event.code);
  if (event.signature !== null) parts.push(`signature: ${event.signature}`);
  if (event.relatedSha256 !== null) parts.push(`related content: ${event.relatedSha256}`);
  if (event.note !== null) parts.push(event.note);
  return parts.length === 0 ? undefined : parts.join("; ");
}

/** How a history is shown: to staff (everything), or in a public bag. */
export interface PremisView {
  /**
   * A public bag (T-144b5, D-547): people become the organization (who did
   * what is staff data), and uploaded names and virus signatures are left
   * out, and so is what is noted of a copy made elsewhere (it names the
   * organization's storage). Oculus's own work and programs are named as for
   * staff.
   */
  readonly public?: { readonly organization: string };
}

/**
 * Several record files' histories as one PREMIS 3.0 document (a record's
 * files in a bag): one object per content (a content two files share is
 * written once), each event's identifier prefixed with its content so they
 * stay unique.
 */
export function premisOfHistories(
  histories: readonly FileHistory[],
  view: PremisView = {},
): string {
  const agents = new Map<string, PremisAgent>();
  const events: PremisEvent[] = [];
  const objects: PremisFileObject[] = [];
  const seen = new Set<string>();
  const publicAgent: PremisAgent | undefined =
    view.public === undefined
      ? undefined
      : { id: "organization", type: "organization", name: view.public.organization };
  for (const history of histories) {
    const { file } = history;
    if (seen.has(file.sha256)) continue;
    seen.add(file.sha256);
    const many = histories.length > 1;
    for (const event of [...history.events].reverse()) {
      let agent = agentOf(event);
      if (publicAgent !== undefined && agent.type === "person") agent = publicAgent;
      if (!agents.has(agent.id)) agents.set(agent.id, agent);
      const shown =
        view.public === undefined
          ? event
          : {
              ...event,
              signature: null,
              agentName: null,
              note: event.type === "replication" ? null : event.note,
            };
      const note = outcomeNote(shown);
      events.push({
        id: many ? `${file.sha256.slice(0, 16)}/${event.id}` : event.id,
        type: event.type,
        at: event.at,
        outcome: event.outcome,
        detail: DETAIL[event.type],
        ...(note === undefined ? {} : { outcomeNote: note }),
        agents: [
          {
            id: agent.id,
            role: agent.type === "software" ? "executing program" : "implementer",
          },
        ],
        objects: [{ sha256: file.sha256 }],
      });
    }
    const format = history.format;
    objects.push({
      sha256: file.sha256,
      bytes: file.size,
      ...(view.public === undefined ? { originalName: file.name } : {}),
      mediaType: file.mediaType,
      ...(format === null
        ? {}
        : format.risk === "unidentified"
          ? { formatNote: `No PRONOM match (${format.identifier}); the sniffed media type.` }
          : { format: { name: format.name, version: format.version, puid: format.puid } }),
    });
  }
  return writePremis({ objects, events, agents: [...agents.values()] });
}

export function premisOfHistory(history: FileHistory): {
  readonly xml: string;
  readonly fileName: string;
} {
  return Object.freeze({
    xml: premisOfHistories([history]),
    fileName: `premis-${history.file.sha256.slice(0, 16)}.xml`,
  });
}
