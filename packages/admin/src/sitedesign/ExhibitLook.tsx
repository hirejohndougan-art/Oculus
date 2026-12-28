/**
 * An exhibit's own colours and fonts (T-207h, D-1063), on its workspace. It
 * has the site's until one is changed here, and only what is changed is
 * kept, so the rest follows the site. Saving checks that its words stay
 * readable, as a theme's save does. The footer keeps the site's look, so its
 * two colours aren't offered.
 */
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { useSaved } from "./saved";
import { useExhibit } from "./ExhibitBar";
import { GiveItsOwn } from "./ExhibitHeader";
import type { ExhibitWork } from "./exhibitWork";
import { without, type ExhibitLook } from "./exhibits";
import { LookFields, badColors, contrastRefusals, pickedLook } from "./LookFields";
import { SaveProblems } from "./SaveProblems";
import { COLOR_ROLES, FONTS } from "./types";

/** Every colour but the footer's. */
const ROLES = COLOR_ROLES.filter((r) => r !== "footerBackground" && r !== "footerText");

export function ExhibitLookTab(props: { readonly work: ExhibitWork }) {
  const { work } = props;
  return work.exhibit.header === undefined ? (
    <GiveItsOwn
      work={work}
      title={t("admin.sitedesign.site_design.colours_and_fonts")}
      help={t(work.exhibitOnly ? "exhibit.look.sites_only" : "exhibit.look.sites")}
    />
  ) : (
    <LookForm work={work} />
  );
}

function LookForm(props: { readonly work: ExhibitWork }) {
  const { siteId, exhibit, save, reload } = props.work;
  const read = useExhibit(siteId, exhibit.id);
  const site = read.data?.siteLook;
  const form = useRef<HTMLFormElement>(null);
  const [colors, setColors] = useState<NonNullable<ExhibitLook["colors"]>>({
    ...exhibit.look?.colors,
  });
  const [fonts, setFonts] = useState<NonNullable<ExhibitLook["fonts"]>>({ ...exhibit.look?.fonts });
  const { saved, changed, sent, done } = useSaved();
  // Malformed colours are marked once Save has been tried, not at the first key.
  const [tried, setTried] = useState(0);
  const sending = useMutation({
    mutationFn: () => {
      const look = pickedLook(colors, fonts);
      return save({
        ...without(exhibit, "look"),
        ...(Object.keys(look).length === 0 ? {} : { look }),
      });
    },
    onSuccess: () => {
      done();
    },
    onError: (error) => {
      if (contrastRefusals(error) !== undefined) setTried((n) => n + 1);
    },
  });
  const bad = badColors(colors);
  const contrast = contrastRefusals(sending.error);
  // A refused Save moves focus to the first colour to fix (its error is read with it).
  useEffect(() => {
    if (tried === 0) return;
    form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]')?.focus();
  }, [tried]);
  const changes = Object.keys(pickedLook(colors, fonts)).length > 0;
  return (
    <form
      ref={form}
      className={records.panel}
      aria-labelledby="exhibit-look"
      onSubmit={(event: SubmitEvent) => {
        event.preventDefault();
        sent();
        if (bad.length > 0) {
          sending.reset();
          setTried((n) => n + 1);
        } else sending.mutate();
      }}
    >
      <h2 id="exhibit-look" className={records.sectionTitle}>
        {t("admin.sitedesign.site_design.colours_and_fonts")}
      </h2>
      <p>{t("exhibit.look.lead")}</p>
      <p className={records.meta}>{t("exhibit.look.help")}</p>
      {read.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(read.error)}
        </Note>
      )}
      {read.data?.lookUnreadable === true ? (
        <Note tone="amber">{t("exhibit.look.unreadable")}</Note>
      ) : null}
      <LookFields
        roles={ROLES}
        colors={colors}
        fonts={fonts}
        disabled={sending.isPending}
        onColor={(role, value) => {
          changed();
          setColors((old) => ({ ...old, [role]: value }));
        }}
        onFont={(use, value) => {
          changed();
          setFonts((old) => ({ ...old, [use]: value }));
        }}
        under={(role) => site?.colors[role] ?? ""}
        colorHelp={(role) =>
          site === undefined ? "" : t("exhibit.look.site_color", { color: site.colors[role] })
        }
        fontUnder={(use) =>
          site === undefined
            ? t("exhibit.look.site_font_unknown")
            : t("exhibit.look.site_font", { font: FONTS[site.fonts[use]] ?? site.fonts[use] })
        }
        errors={(role) => [
          ...(tried > 0 && bad.includes(role)
            ? [t("admin.sitedesign.site_design.write_it_as_n_and_six")]
            : []),
          ...(contrast?.get(role) ?? []),
        ]}
      />
      {contrast === undefined ? (
        <SaveProblems error={sending.error} onReload={reload} />
      ) : (
        <Note tone="amber" alert>
          {t("admin.sitedesign.site_design.some_colours_are_too_low")}
        </Note>
      )}
      <div aria-live="polite">{saved ? <Note tone="green">{t("exhibit.saved")}</Note> : null}</div>
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={sending.isPending}>
          {t("admin.sitedesign.site_design.save_colours_and_fonts")}
        </Button>
        {changes ? (
          <Button
            variant="secondary"
            isDisabled={sending.isPending}
            onPress={() => {
              changed();
              setColors({});
              setFonts({});
            }}
          >
            {t("exhibit.look.clear")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
