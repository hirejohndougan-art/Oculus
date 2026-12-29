/**
 * The records a settings change touches, as links (S-103c): the server
 * names them by ID only, so each is read on asking (`GET /api/records/:id`,
 * no site: the people who see these screens see every record) for its
 * title and its site, and linked to its page. Nothing is read until the
 * person asks to see them; the first `SHOWN` are listed and the rest
 * counted. A record that can't be read (deleted or moved since) says so.
 */
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "../api";
import { Button, TextLink } from "../components/ui";
import { isRecordId, recordPath } from "../records/model";
import { t } from "../i18n";

/** How many records are read and listed at most. */
const SHOWN = 25;

interface Named {
  readonly title: string;
  readonly href: string | undefined;
}

async function named(id: string): Promise<Named> {
  const reply = await api<{ record: { title?: unknown; siteId?: unknown } }>(
    `/api/records/${encodeURIComponent(id)}`,
  );
  const title =
    typeof reply.record.title === "string" && reply.record.title.trim() !== ""
      ? reply.record.title
      : t("admin.settings.record_links.untitled_record");
  const site = reply.record.siteId;
  return { title, href: typeof site === "string" ? recordPath(site, id) : undefined };
}

export function RecordLinks(props: {
  readonly ids: readonly string[];
  /** What the button says, such as "Show these records". */
  readonly label: string;
}) {
  const [open, setOpen] = useState(false);
  const ids = props.ids.filter(isRecordId);
  const shown = ids.slice(0, SHOWN);
  const reads = useQueries({
    queries: shown.map((id) => ({
      queryKey: ["record-link", id],
      queryFn: () => named(id),
      enabled: open,
      retry: false,
      staleTime: 60_000,
    })),
  });
  if (ids.length === 0) return null;
  return (
    <div>
      <Button
        variant="link"
        expanded={open}
        onPress={() => {
          setOpen(!open);
        }}
      >
        {open
          ? t("admin.settings.record_links.hide_replace", {
              // What it shows, without its first word ("Show", "Mostrar").
              replace: props.label.replace(/^\S+ /, ""),
            })
          : props.label}
      </Button>
      <div aria-live="polite">
        {open ? (
          <ul>
            {shown.map((id, i) => {
              const read = reads[i];
              return (
                <li key={id}>
                  {read?.data !== undefined ? (
                    read.data.href === undefined ? (
                      <>
                        {t("admin.settings.record_links.title_it_belongs_to_no_site", {
                          title: read.data.title,
                        })}
                      </>
                    ) : (
                      <TextLink href={read.data.href}>{read.data.title}</TextLink>
                    )
                  ) : read?.isError === true ? (
                    t("admin.settings.record_links.a_record_that_can_t")
                  ) : (
                    t("admin.settings.record_links.loading")
                  )}
                </li>
              );
            })}
            {ids.length > shown.length ? (
              <li>
                {t("admin.settings.record_links.and_n_more_records", {
                  ids: ids.length - shown.length,
                })}
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
