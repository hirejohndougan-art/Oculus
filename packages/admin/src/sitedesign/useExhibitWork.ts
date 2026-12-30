/**
 * An exhibit held while it is changed (T-207d), on its workspace and in the
 * builder (S-3240): read whole once and kept with the version it was read
 * at; each change of it is saved, then it is read again. Someone else's
 * change meanwhile is never written over: the save is refused, and their
 * version is offered.
 */
import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { designDraftKey } from "./designDraft";
import type { Exhibit } from "./exhibits";
import type { ExhibitWork } from "./exhibitWork";
import { readPart, savePages, sitePagesKey, type PartView } from "./pageLists";

export function useExhibitWork(
  siteId: string,
  first: PartView<Exhibit>,
  exhibitOnly: boolean,
): {
  readonly work: ExhibitWork;
  /** Counts the times someone else's version was loaded: what was typed over the old one goes. */
  readonly loaded: number;
  /** Has the lists read again. */
  readonly refresh: () => Promise<unknown>;
} {
  const [held, setHeld] = useState(first);
  // As it is now, before the screen is drawn again, and the save that runs.
  const now = useRef(first);
  const running = useRef<Promise<void>>(Promise.resolve());
  const [loaded, setLoaded] = useState(0);
  const queries = useQueryClient();
  const exhibit = held.document;
  const { id } = exhibit;
  const read = async () => {
    now.current = await readPart<Exhibit>(siteId, id);
    setHeld(now.current);
  };
  const refresh = () =>
    Promise.all([
      queries.invalidateQueries({ queryKey: designDraftKey(siteId) }),
      queries.invalidateQueries({ queryKey: sitePagesKey(siteId) }),
    ]);
  const work: ExhibitWork = {
    siteId,
    exhibitOnly,
    exhibit,
    save: async (next, more = {}) => {
      await savePages(siteId, {
        ...more,
        exhibits: [next],
        versions: { ...more.versions, [id]: held.version },
      });
      await read();
      await refresh();
    },
    change: (part) => {
      const one = running.current.then(async () => {
        const { document, version } = now.current;
        await savePages(siteId, { exhibits: [part(document)], versions: { [id]: version } });
        await read();
        await refresh();
      });
      running.current = one.catch(() => undefined);
      return one;
    },
    reload: async () => {
      await read();
      setLoaded((n) => n + 1);
      await refresh();
    },
  };
  return { work, loaded, refresh };
}
