/**
 * Picks a record, or a person, family or organization, by searching for
 * words (T-198e, T-168c): the person types words, sees up to ten matches the
 * server lets them see on the working site, and chooses one. What is chosen
 * is its ID and title; nothing is kept in the browser. Every title is shown
 * as text.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "./controls";
import styles from "./Records.module.css";

export interface Picked {
  readonly id: string;
  readonly title: string;
}

interface Found {
  readonly recordId: string;
  readonly title: string;
  readonly kind?: string;
}

/**
 * `records`: the site's items; `agents`: people, families and organizations;
 * `shown`: only what visitors of the site find (T-207f); `other_sites`:
 * items public on the organization's other sites, for an exhibit (T-207j),
 * each with its site's name.
 */
export type PickerSource = "records" | "agents" | "shown" | "other_sites";

export function RecordPicker(props: {
  readonly label: string;
  readonly siteId: string;
  readonly source?: PickerSource;
  /** Only records of these kinds are offered (records source only). */
  readonly kinds?: readonly string[];
  readonly value: Picked | undefined;
  readonly onChange: (picked: Picked | undefined) => void;
}) {
  const [words, setWords] = useState("");
  const [asked, setAsked] = useState("");
  const source = props.source ?? "records";
  // Asked of the server, so 25 of another kind can't crowd out the one looked for (S-1793).
  const kinds = (props.kinds ?? []).join(",");
  const found = useQuery({
    queryKey: ["picker", source, props.siteId, asked, kinds],
    enabled: asked !== "",
    queryFn: async (): Promise<readonly Found[]> => {
      const q = encodeURIComponent(asked);
      if (source === "agents") {
        const reply = await api<{ authorities: Found[] }>(
          `/api/authorities?kind=agent&q=${q}&limit=10`,
          { site: props.siteId },
        );
        return reply.authorities;
      }
      if (source === "other_sites") {
        const site = encodeURIComponent(props.siteId);
        const { items } = await api<{ items: readonly (Found & { readonly siteName: string })[] }>(
          `/api/sites/${site}/other-sites?q=${q}`,
        );
        return items.map(({ recordId, title, siteName }) => ({
          recordId,
          title: t("picker.on_site", { title, site: siteName }),
        }));
      }
      const reply = await api<{ records: Found[] }>(
        source === "shown"
          ? `/api/sites/${encodeURIComponent(props.siteId)}/shown-records?q=${q}`
          : `/api/records?q=${q}${kinds === "" ? "" : `&kind=${kinds}`}&limit=25`,
        { site: props.siteId },
      );
      return reply.records;
    },
  });
  if (props.value !== undefined) {
    return (
      <p>
        {t("picker.chosen", { label: props.label, title: props.value.title })}{" "}
        <Button
          variant="link"
          onPress={() => {
            props.onChange(undefined);
          }}
        >
          {t("picker.clear")}
        </Button>
      </p>
    );
  }
  const shown = (found.data ?? [])
    .filter(
      (f) => props.kinds === undefined || f.kind === undefined || props.kinds.includes(f.kind),
    )
    .slice(0, 10);
  return (
    <div role="group" aria-label={props.label}>
      <div className={styles.search}>
        <TextInput
          className={styles.searchField}
          label={t("picker.words", { label: props.label })}
          value={words}
          maxLength={200}
          onChange={setWords}
        />
        <Button
          variant="secondary"
          isDisabled={words.trim() === ""}
          onPress={() => {
            setAsked(words.trim());
          }}
        >
          {t("picker.search")}
        </Button>
      </div>
      {found.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(found.error)}
        </Note>
      )}
      {asked === "" || found.data === undefined ? null : shown.length === 0 ? (
        <p className={styles.meta}>{t("picker.none")}</p>
      ) : (
        <ul aria-label={props.label}>
          {shown.map((f) => (
            <li key={f.recordId}>
              {f.title}{" "}
              <Button
                variant="link"
                aria-label={`${t("picker.choose")}: ${f.title}`}
                onPress={() => {
                  props.onChange({ id: f.recordId, title: f.title });
                }}
              >
                {t("picker.choose")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
