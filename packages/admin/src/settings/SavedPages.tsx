/**
 * System settings › Health's "Saved pages" (S-1004): on shared hosting the
 * web server keeps finished public pages for the next visitors, so Oculus
 * needn't start for each. How many it keeps now, a switch, and "Clear saved
 * pages". Shown only where a front keeps them. System managers only.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { Problems as Refusals } from "./Settings";

interface Saved {
  readonly savedPages: {
    readonly on: boolean;
    readonly serverOff: boolean;
    readonly pages: number;
  } | null;
}
const KEY = ["saved-pages"] as const;

export function SavedPages() {
  const queries = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: () => api<Saved>("/api/system/saved-pages"),
    retry: false,
  });
  const change = useMutation({
    mutationFn: (what: "on" | "off" | "clear") =>
      what === "clear"
        ? api<Saved>("/api/system/saved-pages/clear", { method: "POST" })
        : api<Saved>("/api/system/saved-pages", { method: "PUT", body: { on: what === "on" } }),
    onSuccess: (reply) => {
      queries.setQueryData(KEY, reply);
    },
  });
  const now = query.data?.savedPages ?? null;
  if (now === null) return null;
  const done =
    change.data === undefined
      ? null
      : change.variables === "clear"
        ? t("saved_pages.cleared")
        : change.variables === "on"
          ? t("saved_pages.turned_on")
          : t("saved_pages.turned_off");
  return (
    <section className={records.panel} aria-labelledby="saved-pages-title">
      <h2 id="saved-pages-title" className={records.sectionTitle}>
        {t("saved_pages.title")}
      </h2>
      <p className={records.lead}>{t("saved_pages.lead")}</p>
      {now.serverOff ? <Note tone="amber">{t("saved_pages.server_off")}</Note> : null}
      <p>
        {now.on && !now.serverOff
          ? t("saved_pages.count", { count: now.pages })
          : t("saved_pages.off")}
      </p>
      <div className={records.actions}>
        <Button
          variant="secondary"
          isDisabled={change.isPending || now.serverOff}
          onPress={() => {
            change.mutate(now.on ? "off" : "on");
          }}
        >
          {now.on ? t("saved_pages.turn_off") : t("saved_pages.turn_on")}
        </Button>
        {now.on && !now.serverOff ? (
          <Button
            variant="secondary"
            isDisabled={change.isPending}
            onPress={() => {
              change.mutate("clear");
            }}
          >
            {t("saved_pages.clear")}
          </Button>
        ) : null}
      </div>
      <Refusals error={change.error} />
      <div aria-live="polite">
        {done === null || change.isPending ? null : <Note tone="green">{done}</Note>}
      </div>
    </section>
  );
}
