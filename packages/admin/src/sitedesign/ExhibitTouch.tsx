/**
 * "Touch screen in the museum" on an exhibit's Overview (T-207q; John,
 * 2026-12-25): the address to lock a tablet to, to copy (S-2960), and how long the screen
 * waits before it goes back to the start. The screen itself is the same
 * published pages, drawn by the server at `/touch` under the main page.
 */
import { useState } from "react";
import { useMe } from "../frame/useMe";
import { publicHomeAddress } from "../frame/ViewPublicSite";
import { t } from "../i18n";
import { Choice } from "../records/controls";
import records from "../records/Records.module.css";
import { CopyField } from "./CopyField";
import { useExhibit } from "./ExhibitBar";
import { without } from "./exhibits";
import type { ExhibitWork } from "./exhibitWork";
import { SavedLine } from "./SavedLine";
import { SaveProblems } from "./SaveProblems";
import { useSavesItself } from "./useSavesItself";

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
  const { siteId, exhibit, change, reload } = props.work;
  const main = useExhibitAddress(siteId, exhibit.id);
  const [minutes, setMinutes] = useState(exhibit.touchMinutes ?? USUAL);
  const saves = useSavesItself(minutes, (wait) =>
    change((now) => ({
      ...without(now, "touchMinutes"),
      ...(wait === USUAL ? {} : { touchMinutes: wait }),
    })),
  );
  return (
    <section className={records.panel} aria-labelledby="exhibit-touch">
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
          setMinutes(Number(value));
        }}
      />
      <SaveProblems error={saves.error} onReload={reload} />
      <SavedLine saves={saves} />
    </section>
  );
}
