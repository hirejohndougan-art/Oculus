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
    return read.error === null ? <p role="status">Loading…</p> : <Problems error={read.error} />;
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
  const reauth = useReauthenticated("For changes to the map settings");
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
        <h2 id="map-settings" className={records.sectionTitle}>
          Maps
        </h2>
        <p className={records.meta}>
          A page&apos;s map block shows its places on map tiles from the provider chosen here. The
          provider&apos;s server sees the address of everyone who views a page with a map, so say so
          in the site&apos;s privacy notice. Without a provider, a map block shows only its list of
          places.
        </p>
        <Choice
          label="Map tiles"
          value={choice}
          options={[
            { id: "default", label: "OpenStreetMap (the default)" },
            { id: "other", label: "Another provider" },
            { id: "none", label: "No maps" },
          ]}
          onChange={(value) => {
            setEdited(true);
            setChoice(value === "other" || value === "none" ? value : "default");
          }}
        />
        {choice === "default" ? (
          <Note tone="blue">
            OpenStreetMap&apos;s own tile servers, credited as “{OSM_TILES.attribution}”. Their
            policy allows maps like these, viewed by people; they are run by volunteers and may
            refuse heavy use. For a busy site, choose another provider.
          </Note>
        ) : null}
        {choice === "other" ? (
          <div className={records.grid}>
            <TextInput
              className={records.wide}
              label="Tile address (required)"
              help="An https address with {z}, {x} and {y}, such as https://tile.example.org/{z}/{x}/{y}.png. Use only a provider whose terms allow this use."
              value={draft.template}
              onChange={(template) => {
                change({ template });
              }}
            />
            <TextInput
              label="Credit shown under each map (required)"
              help="The attribution the provider's terms ask for."
              value={draft.attribution}
              maxLength={200}
              onChange={(attribution) => {
                change({ attribution });
              }}
            />
            <TextInput
              label="Link for the credit (optional)"
              value={draft.attributionUrl}
              onChange={(attributionUrl) => {
                change({ attributionUrl });
              }}
            />
            <TextInput
              label="Closest zoom the provider offers"
              help="1 to 22 (19 for most)."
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
              Someone else changed the System settings while you were editing.{" "}
              <Button
                variant="link"
                onPress={() => {
                  void queries.invalidateQueries({ queryKey: SETTINGS_KEY });
                }}
              >
                Load their version
              </Button>
            </Note>
          </div>
        ) : (
          <Problems error={save.error} />
        )}
        {saved ? (
          <div aria-live="polite">
            <Note tone="green">Saved.</Note>
          </div>
        ) : null}
        <div className={records.actions}>
          <Button type="submit" variant="primary" isDisabled={save.isPending}>
            Save map settings
          </Button>
        </div>
      </form>
      {reauth.form}
    </>
  );
}
