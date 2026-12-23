/**
 * Saving a change to one NAGPRA summary or inventory (T-171c2, T-171d1): the
 * call, the document as the server returns it put in the cache, the list and
 * history read again, and the server's refusal shown in plain words.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Note } from "../components/ui";
import { issuesIn } from "../records/model";
import { documentKey, documentPath, documentsKey, historyKey, type DocumentView } from "./queries";

/** The server's own words for what it refused (a day too early, a reason needed), else the general ones. */
export function refusalText(error: unknown): string {
  const said = error instanceof ApiError ? issuesIn(error.body).map((i) => i.message) : [];
  return said.length === 0 ? problemText(error) : [...new Set(said)].join(" ");
}

export function useSave(id: string) {
  const queries = useQueryClient();
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const save = async (path: string, method: "POST" | "PUT" | "DELETE", body?: unknown) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const view = await api<DocumentView>(`${documentPath(id)}${path}`, {
        method,
        ...(body === undefined ? {} : { body }),
      });
      queries.setQueryData(documentKey(id), view);
      await queries.invalidateQueries({ queryKey: documentsKey });
      await queries.invalidateQueries({ queryKey: historyKey(id) });
      return true;
    } catch (error) {
      setProblem(refusalText(error));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { save, problem, busy };
}

export function Problem(props: { readonly text: string | undefined }) {
  return props.text === undefined ? null : (
    <Note tone="amber" alert>
      {props.text}
    </Note>
  );
}
