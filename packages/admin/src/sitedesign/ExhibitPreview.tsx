/**
 * "Private preview link" on an exhibit's Publish tab (T-207l; John,
 * 2026-12-25): a site manager makes an address that shows the exhibit before
 * it is published, without signing in, until its end date or until it is
 * turned off. The address is shown once, as it is made; Oculus keeps only
 * enough to know it again.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { t } from "../i18n";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems } from "../settings/Settings";
import settings from "../settings/Settings.module.css";

/** An open link, as `GET …/preview` has it. */
interface Preview {
  readonly id: string;
  readonly by: string;
  readonly madeAt: string;
  readonly endsAt: string;
}

const DAYS = [7, 14, 30];

const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString(document.documentElement.lang || "en", { dateStyle: "long" });

export function ExhibitPreview(props: { readonly siteId: string; readonly exhibitId: string }) {
  const { siteId, exhibitId } = props;
  const at = `/api/sites/${encodeURIComponent(siteId)}/exhibits/${encodeURIComponent(exhibitId)}/preview`;
  const me = useMe();
  const home = publicHomeAddress(me.data?.sites.find((s) => s.siteId === siteId)?.publicOrigin);
  const queries = useQueryClient();
  const key = ["site", siteId, "exhibit-preview", exhibitId];
  const read = useQuery({
    queryKey: key,
    queryFn: async () => (await api<{ preview: Preview | null }>(at)).preview,
  });
  const [days, setDays] = useState(DAYS[0] ?? 7);
  const [made, setMade] = useState<{ readonly id: string; readonly address: string }>();
  const [copied, setCopied] = useState(false);
  const change = useMutation({
    mutationFn: async (to: "make" | "end") => {
      setCopied(false);
      if (to === "end") {
        await api(at, { method: "DELETE" });
        setMade(undefined);
        return;
      }
      const { path, preview } = await api<{ path: string; preview: Preview }>(at, {
        body: { days },
      });
      setMade({ id: preview.id, address: `${(home ?? "").replace(/\/$/, "")}${path}` });
    },
    onSettled: () => queries.invalidateQueries({ queryKey: key }),
  });
  const open = read.data ?? undefined;
  const address = made?.id === open?.id ? made?.address : undefined;
  return (
    <section className={records.panel} aria-labelledby="exhibit-preview">
      <h2 id="exhibit-preview" className={records.sectionTitle}>
        {t("exhibit.preview.title")}
      </h2>
      <p>{t("exhibit.preview.what")}</p>
      {read.error !== null ? (
        <Note tone="amber" alert>
          {problemText(read.error)}
        </Note>
      ) : me.data === undefined || read.data === undefined ? (
        <p role="status">{t("common.loading")}</p>
      ) : home === undefined ? (
        <p className={records.meta}>{t("exhibit.preview.no_address")}</p>
      ) : (
        <>
          <div role="status">
            {open === undefined ? (
              <p>{t("exhibit.preview.none")}</p>
            ) : (
              <p>
                {t("exhibit.preview.open", {
                  name: open.by,
                  made: dayOf(open.madeAt),
                  ends: dayOf(open.endsAt),
                })}
              </p>
            )}
            {address === undefined ? null : (
              <Note tone="green">
                {t("exhibit.preview.made")}{" "}
                <a
                  href={address}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ overflowWrap: "anywhere" }}
                >
                  {address}
                </a>
                {copied ? ` ${t("exhibit.preview.copied")}` : null}
              </Note>
            )}
          </div>
          {open === undefined || address !== undefined ? null : (
            <p className={records.meta}>{t("exhibit.preview.lost")}</p>
          )}
          <Choice
            label={t("exhibit.preview.days")}
            value={String(days)}
            options={DAYS.map((n) => ({
              id: String(n),
              label: t("exhibit.preview.for_days", { count: n }),
            }))}
            onChange={(value) => {
              setDays(Number(value));
            }}
          />
          <div className={settings.row}>
            {address === undefined ? null : (
              <Button
                variant="primary"
                onPress={() => {
                  void navigator.clipboard.writeText(address).then(
                    () => {
                      setCopied(true);
                    },
                    () => undefined,
                  );
                }}
              >
                {t("exhibit.preview.copy")}
              </Button>
            )}
            <Button
              variant="secondary"
              isDisabled={change.isPending}
              onPress={() => {
                change.mutate("make");
              }}
            >
              {t(open === undefined ? "exhibit.preview.make" : "exhibit.preview.make_another")}
            </Button>
            {open === undefined ? null : (
              <Button
                variant="secondary"
                isDisabled={change.isPending}
                onPress={() => {
                  change.mutate("end");
                }}
              >
                {t("exhibit.preview.turn_off")}
              </Button>
            )}
          </div>
          <Problems error={change.error} />
        </>
      )}
    </section>
  );
}
