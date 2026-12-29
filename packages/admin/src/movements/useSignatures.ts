/** The terms and signatures of an intake or an exit, read once for its panel and its receipt (S-631). */
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { signaturesKey, type Signatures } from "./signing";

export function useSignatures(kind: "intake" | "exit", id: string) {
  return useQuery({
    queryKey: signaturesKey(kind, id),
    queryFn: () => api<Signatures>(`/api/${kind}s/${encodeURIComponent(id)}/signatures`),
    retry: false,
  });
}
