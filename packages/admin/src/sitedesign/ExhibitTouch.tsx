/**
 * "Touch screen in the museum" on an exhibit's Overview (T-207q; John,
 * 2026-12-25): the address to lock a tablet to, to copy (S-2960), and how long the screen
 * waits before it goes back to the start. The screen itself is the same
 * published pages, drawn by the server at `/touch` under the main page.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { useMe } from "../frame/useMe";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { t } from "../i18n";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import { CopyField } from "./CopyField";
import { useExhibit } from "./ExhibitBar";
import { without } from "./exhibits";
import { Saving, type ExhibitWork } from "./exhibitWork";

/** Core's `TOUCH_MINUTES` (site-pages.ts), and what a touch screen waits when nobody chose. */
const MINUTES = [1, 2, 3, 5, 10];
const USUAL = 2;

/** Where its main page is, or will be once it is published; undefined while the site has no address. */
function useExhibitAddress(siteId: string, exhibitId: string) {
  const me = useMe();
  const site = me.data?.sites.find((s) => s.siteId === siteId);
  const home = publicHomeAddress(site?.publicOrigin);
  const read = useExhibit(siteId, exhibitId);
  if (home === undefined || read.data === undefined || read.data.address === "") return undefined;
  return { address: `${home.slice(0, -1)}${read.data.address}`, live: read.data.live };
}

export function ExhibitTouch(props: { readonly work: ExhibitWork }) {
  const { siteId, exhibit, save, reload } = props.work;
  const main = useExhibitAddress(siteId, exhibit.id);
  const [minutes, setMinutes] = useState(exhibit.touchMinutes ?? USUAL);
  const [saved, setSaved] = useState(false);
  const sending = useMutation({
    mutationFn: () =>
      save({
        ...without(exhibit, "touchMinutes"),
        ...(minutes === USUAL ? {} : { touchMinutes: minutes }),
      }),
    onSuccess: () => {
      setSaved(true);
    },
  });
  return (
    <form
      className={records.panel}
      aria-labelledby="exhibit-touch"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        setSaved(false);
        sending.mutate();
      }}
    >
      <h2 id="exhibit-touch" className={records.sectionTitle}>
        {t("exhibit.touch.title")}
      </h2>
      <p>{t("exhibit.touch.what")}</p>
      <CopyField label={t("exhibit.touch.end")} value="/touch" />
      {main === undefined ? (
        <p className={records.meta}>{t("exhibit.touch.no_address")}</p>
      ) : (
        <>
          <CopyField label={t("exhibit.touch.address")} value={`${main.address}/touch`} long />
          <p className={records.meta}>
            {main.live ? (
              <a href={`${main.address}/touch`} target="_blank" rel="noopener noreferrer">
                {t("exhibit.touch.see")}
              </a>
            ) : (
              t("exhibit.touch.after_publishing")
            )}
          </p>
        </>
      )}
      <p className={records.meta}>{t("exhibit.touch.lock")}</p>
      <Choice
        label={t("exhibit.touch.wait")}
        value={String(minutes)}
        options={MINUTES.map((n) => ({
          id: String(n),
          label: t("exhibit.touch.minutes", { count: n }),
        }))}
        help={t("exhibit.touch.wait_help")}
        onChange={(value) => {
          setSaved(false);
          setMinutes(Number(value));
        }}
      />
      <Saving
        error={sending.error}
        saved={saved}
        busy={sending.isPending}
        reload={reload}
        words={t("exhibit.touch.save")}
      />
    </form>
  );
}
