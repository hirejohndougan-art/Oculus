/**
 * System settings › Maps (T-086b2, D-179): where the public sites' maps get
 * their tiles. OpenStreetMap's own tiles by default; another provider's
 * tile address, credit and closest zoom; or no maps (a map block then shows
 * only its list of places). Saved with the rest of the System settings (the
 * sign-in rules go back as they were read), after the password check every
 * System settings change asks for; the server checks the provider (core's
 * map-tiles.ts) and says what's wrong.
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { Problems, SETTINGS_KEY, type StoredSettings } from "./Settings";
import { t } from "../i18n";
import { SettingsTitle } from "./SettingsTitle";

/** OpenStreetMap's standard tiles: what a map uses when the settings don't name a provider. */
export const OSM_TILES = {
  template: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution: "© OpenStreetMap contributors",
  attributionUrl: "https://www.openstreetmap.org/copyright",
  maxZoom: 19,
};

type MapChoice = "default" | "other" | "none";

interface ProviderDraft {
  readonly template: string;
  readonly attribution: string;
  readonly attributionUrl: string;
  readonly maxZoom: string;
}

function choiceOf(settings: StoredSettings["settings"]): MapChoice {
  if (!("mapTiles" in settings) || settings.mapTiles === undefined) return "default";
  return settings.mapTiles === null ? "none" : "other";
}

function draftOf(settings: StoredSettings["settings"]): ProviderDraft {
  const t = (settings.mapTiles ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    template: text(t.template),
    attribution: text(t.attribution),
    attributionUrl: text(t.attributionUrl),
    maxZoom: typeof t.maxZoom === "number" ? String(t.maxZoom) : "19",
  };
}

/** The settings to send: the sign-in rules as read, and the map choice. */
export function settingsWith(
  stored: StoredSettings["settings"],
  choice: MapChoice,
  draft: ProviderDraft,
): Record<string, unknown> {
  const rest: Record<string, unknown> = Object.fromEntries(
    Object.entries(stored).filter(([key]) => key !== "mapTiles"),
  );
  if (choice === "default") return rest;
  if (choice === "none") return { ...rest, mapTiles: null };
  const zoom = draft.maxZoom.trim();
  return {
    ...rest,
    mapTiles: {
      template: draft.template.trim(),
      attribution: draft.attribution.trim(),
      ...(draft.attributionUrl.trim() === ""
        ? {}
        : { attributionUrl: draft.attributionUrl.trim() }),
      // A whole number as a number; anything else as typed, for the server's reason.
      maxZoom: /^[0-9]{1,3}$/.test(zoom) ? Number(zoom) : zoom,
    },
  };
}

export function MapSettings() {
  const [savedVersion, setSavedVersion] = useState<number>();
  const read = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => api<StoredSettings>("/api/system-settings"),
    refetchOnReconnect: false,
  });
  if (read.data === undefined) {
    return read.error === null ? (
      <p role="status">{t("admin.settings.map_settings.loading")}</p>
    ) : (
      <Problems error={read.error} />
    );
  }
  return (
    <MapForm
      key={read.data.version}
      stored={read.data}
      justSaved={savedVersion === read.data.version}
      onSaved={setSavedVersion}
    />
  );
}

function MapForm(props: {
  readonly stored: StoredSettings;
  readonly justSaved: boolean;
  readonly onSaved: (version: number) => void;
}) {
  const { stored } = props;
  const queries = useQueryClient();
  const [choice, setChoice] = useState<MapChoice>(() => choiceOf(stored.settings));
  const [draft, setDraft] = useState<ProviderDraft>(() => draftOf(stored.settings));
  const [edited, setEdited] = useState(false);
  const saved = props.justSaved && !edited;
  const change = (update: Partial<ProviderDraft>) => {
    setEdited(true);
    setDraft((d) => ({ ...d, ...update }));
  };
  const save = useMutation({
    mutationFn: () =>
      api<StoredSettings>("/api/system-settings", {
        method: "PUT",
        body: { settings: settingsWith(stored.settings, choice, draft) },
        ...(stored.version === 0 ? { ifNoneMatch: true } : { ifMatch: stored.version }),
      }),
    onSuccess: (reply) => {
      props.onSaved(reply.version);
      queries.setQueryData(SETTINGS_KEY, reply);
    },
  });
  const conflict = save.error instanceof ApiError && save.error.status === 412;
  const reauth = useReauthenticated(
    t("admin.settings.map_settings.for_changes_to_the_map_settings"),
  );
  function submit(event: SubmitEvent) {
    event.preventDefault();
    void reauth
      .run(async () => {
        await save.mutateAsync();
      })
      .catch(() => undefined);
  }
  return (
    <>
      <form className={records.panel} onSubmit={submit} aria-labelledby="map-settings">
        <SettingsTitle id="map-settings" className={records.sectionTitle}>
          {t("admin.settings.map_settings.maps")}
        </SettingsTitle>
        <p className={records.meta}>{t("admin.settings.map_settings.a_page_s_map_block")}</p>
        <Choice
          label={t("admin.settings.map_settings.map_tiles")}
          value={choice}
          options={[
            { id: "default", label: t("admin.settings.map_settings.open_street_map_the_default") },
            { id: "other", label: t("admin.settings.map_settings.another_provider") },
            { id: "none", label: t("admin.settings.map_settings.no_maps") },
          ]}
          onChange={(value) => {
            setEdited(true);
            setChoice(value === "other" || value === "none" ? value : "default");
          }}
        />
        {choice === "default" ? (
          <Note tone="blue">
            {t("admin.settings.map_settings.open_street_map_s_own_tile", {
              attribution: OSM_TILES.attribution,
            })}
          </Note>
        ) : null}
        {choice === "other" ? (
          <div className={records.grid}>
            <TextInput
              className={records.wide}
              label={t("admin.settings.map_settings.tile_address_required")}
              help={t("admin.settings.map_settings.an_https_address_with_z")}
              value={draft.template}
              onChange={(template) => {
                change({ template });
              }}
            />
            <TextInput
              label={t("admin.settings.map_settings.credit_shown_under_each_map")}
              help={t("admin.settings.map_settings.the_attribution_the_provider_s")}
              value={draft.attribution}
              maxLength={200}
              onChange={(attribution) => {
                change({ attribution });
              }}
            />
            <TextInput
              label={t("admin.settings.map_settings.link_for_the_credit_optional")}
              value={draft.attributionUrl}
              onChange={(attributionUrl) => {
                change({ attributionUrl });
              }}
            />
            <TextInput
              label={t("admin.settings.map_settings.closest_zoom_the_provider_offers")}
              help={t("admin.settings.map_settings.1_to_22_19_for")}
              value={draft.maxZoom}
              onChange={(maxZoom) => {
                change({ maxZoom });
              }}
            />
          </div>
        ) : null}
        {conflict ? (
          <div role="alert">
            <Note tone="amber">
              {t("admin.settings.map_settings.someone_else_changed_the_system")}{" "}
              <Button
                variant="link"
                onPress={() => {
                  void queries.invalidateQueries({ queryKey: SETTINGS_KEY });
                }}
              >
                {t("admin.settings.map_settings.load_their_version")}
              </Button>
            </Note>
          </div>
        ) : (
          <Problems error={save.error} />
        )}
        {saved ? (
          <div aria-live="polite">
            <Note tone="green">{t("admin.settings.map_settings.saved")}</Note>
          </div>
        ) : null}
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            {t("admin.settings.map_settings.save_map_settings")}
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}
