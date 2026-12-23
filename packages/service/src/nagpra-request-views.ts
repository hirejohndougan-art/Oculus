/**
 * NAGPRA repatriation requests as staff see them (T-171e, D-655): each stored
 * request with where it stands, what is due next and which others ask for the
 * same records, worked out by core from its steps. Used by nagpra-documents.ts
 * (a summary or inventory shows its requests) and nagpra-requests.ts (the
 * changes). STAFF ONLY.
 */
import {
  nagpraDeadlineDay,
  nagpraReminder,
  type NagpraReminder,
  type NagpraSituation,
} from "@oculus/core/nagpra";
import {
  nagpraRequestState,
  nagpraRivalStanding,
  type NagpraRequestContext,
  type NagpraRequestState,
  type NagpraRival,
  type NagpraStep,
} from "@oculus/core/nagpra-requests";
import type { StoredNagpraRequest, StoredNagpraStep } from "@oculus/db/on-demand";

/** Another request for some of the same records. */
export interface NagpraCompetingRequest {
  readonly id: string;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly receivedOn: string;
}

export interface NagpraStepView extends StoredNagpraStep {
  /** Done after its last day (false once taken back). */
  readonly late: boolean;
}

export interface NagpraRequestView extends Omit<StoredNagpraRequest, "steps"> {
  readonly steps: readonly NagpraStepView[];
  readonly status: NagpraRequestState["status"];
  readonly countedOn: string | null;
  readonly due: NagpraRequestState["due"];
  /** The reminder ahead of `due`'s last day, on the organization's day. */
  readonly reminder: NagpraReminder | null;
  readonly allowed: NagpraRequestState["allowed"];
  readonly competing: readonly NagpraCompetingRequest[];
  readonly open: boolean;
}

/** A request's steps that stand, as core reads them. */
export function standingSteps(request: StoredNagpraRequest): readonly NagpraStep[] {
  return request.steps.filter((s) => s.takenBackAt === null) as unknown as readonly NagpraStep[];
}

function ownContext(request: StoredNagpraRequest): Omit<NagpraRequestContext, "rivals"> {
  const { document } = request;
  return {
    kind: document.kind,
    receivedOn: request.receivedOn,
    summaryDeadline:
      document.kind === "summary"
        ? nagpraDeadlineDay("summary", document.situation as NagpraSituation, document.situationOn)
        : null,
    noticePublishedOn: document.noticePublishedOn,
  };
}

/**
 * A request as core weighs it: against every other request of its site
 * (`all`) for any of its records, on whichever summary or inventory.
 */
export function requestContext(
  request: StoredNagpraRequest,
  all: readonly StoredNagpraRequest[],
): NagpraRequestContext {
  const mine = new Set(request.records);
  const rivals: NagpraRival[] = [];
  for (const other of all) {
    if (
      other.id === request.id ||
      other.document.siteId !== request.document.siteId ||
      !other.records.some((r) => mine.has(r))
    ) {
      continue;
    }
    const standing = nagpraRivalStanding(ownContext(other), standingSteps(other));
    if (standing !== null) rivals.push({ id: other.id, ...standing });
  }
  return { ...ownContext(request), rivals };
}

/** The requests of one document, or of several, as staff see them; `all` is every request of their sites. */
export function requestViews(
  all: readonly StoredNagpraRequest[],
  documentId: string,
  today: string,
): readonly NagpraRequestView[] {
  return Object.freeze(
    all
      .filter((r) => r.documentId === documentId)
      .map((request) => {
        const { steps } = request;
        const state = nagpraRequestState(requestContext(request, all), standingSteps(request));
        let standing = 0;
        return Object.freeze({
          ...request,
          steps: Object.freeze(
            steps.map((s) =>
              Object.freeze({
                ...s,
                late: s.takenBackAt === null && state.late[standing++] === true,
              }),
            ),
          ),
          status: state.status,
          countedOn: state.countedOn,
          due: state.due,
          reminder: state.due?.latest == null ? null : nagpraReminder(state.due.latest, today),
          allowed: state.allowed,
          competing: Object.freeze(
            all
              .filter((r) => state.competing.includes(r.id))
              .map((r) =>
                Object.freeze({
                  id: r.id,
                  documentId: r.documentId,
                  documentTitle: r.document.title,
                  receivedOn: r.receivedOn,
                }),
              ),
          ),
          open: state.open,
        });
      }),
  );
}

/** What a list says of a document's requests: how many are open, and the soonest last day. */
export interface NagpraRequestsSummary {
  readonly requestsOpen: number;
  readonly requestDueOn: string | null;
  readonly requestReminder: NagpraReminder | null;
}

export function requestsSummary(
  views: readonly NagpraRequestView[],
  today: string,
): NagpraRequestsSummary {
  const open = views.filter((v) => v.open);
  const days = open.map((v) => v.due?.latest ?? null).filter((d) => d !== null);
  const requestDueOn = days.length === 0 ? null : (days.sort()[0] ?? null);
  return Object.freeze({
    requestsOpen: open.length,
    requestDueOn,
    requestReminder: requestDueOn === null ? null : nagpraReminder(requestDueOn, today),
  });
}
