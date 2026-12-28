/**
 * "Touch screen in the museum" on an exhibit's Overview (T-207q; John,
 * 2026-12-25): the address to lock a tablet to, and how long the screen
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
import { useSaved } from "./saved";
import { useExhibit } from "./ExhibitBar";
import { without } from "./exhibits";
import { Saving, type ExhibitWork } from "./exhibitWork";

/** Core's `TOUCH_MINUTES` (site-pages.ts), and what a touch screen waits when nobody chose. */
const MINUTES = [1, 2, 3, 5, 10];
const USUAL = 2;

/** Where a live exhibit's main page is for visitors, whole; undefined while nobody can open it. */
export function useExhibitAddress(siteId: string, exhibitId: string): string | undefined {
  const me = useMe();
  const site = me.data?.sites.find((s) => s.siteId === siteId);
  const home = publicHomeAddress(site?.publicOrigin);
  const read = useExhibit(siteId, exhibitId);
  if (home === undefined || read.data?.live !== true || read.data.address === "") return undefined;
  return `${home.slice(0, -1)}${read.data.address}`;
}

export function ExhibitTouch(props: { readonly work: ExhibitWork }) {
  const { siteId, exhibit, save, reload } = props.work;
  const main = useExhibitAddress(siteId, exhibit.id);
  const address = main === undefined ? undefined : `${main}/touch`;
  const [minutes, setMinutes] = useState(exhibit.touchMinutes ?? USUAL);
  const { saved, changed, sent, done } = useSaved();
  const sending = useMutation({
    mutationFn: () =>
      save({
        ...without(exhibit, "touchMinutes"),
        ...(minutes === USUAL ? {} : { touchMinutes: minutes }),
      }),
    onSuccess: () => {
      done();
    },
  });
  return (
    <form
      className={records.panel}
      aria-labelledby="exhibit-touch"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        sent();
        sending.mutate();
      }}
    >
      <h2 id="exhibit-touch" className={records.sectionTitle}>
        {t("exhibit.touch.title")}
      </h2>
      <p>{t("exhibit.touch.what")}</p>
      {address === undefined ? (
        <p className={records.meta}>{t("exhibit.touch.after_publishing")}</p>
      ) : (
        <p>
          {t("exhibit.touch.address")}{" "}
          <a href={address} target="_blank" rel="noopener noreferrer">
            {address}
          </a>
        </p>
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
          changed();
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
