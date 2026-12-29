/**
 * Donor links (T-067d2, on T-067d1's D-160): a one-time link that opens one
 * approved deed of gift form for one donor on a site's public pages. Staff
 * make one here, then copy it, email it to the donor (when mail is set up
 * and the site is public here), or open it in tablet mode to hand a tablet
 * to a donor in person; and they withdraw links no longer needed. A link's
 * address is shown once, when it is made: Oculus keeps only its fingerprint.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { useMe } from "../frame/useMe";
import { Loading, Refused } from "./Refusal";
import styles from "./Links.module.css";
import { localDay } from "./printoutData";
import { t } from "../i18n";

export interface DeedFormLink {
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  readonly note: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly usedAt: string | null;
  readonly revokedAt: string | null;
  /** The accession it was made for (S-617); null for one made without. */
  readonly accessionId?: string | null;
  /** When it was first opened. */
  readonly openedAt?: string | null;
}

export interface TemplateSummary {
  readonly id: string;
  readonly title: string;
  readonly language: string;
  readonly status: string;
}

export interface Made {
  readonly link: DeedFormLink;
  readonly path: string;
  readonly url?: string;
  readonly emailed: boolean;
}

export const LINKS_KEY = ["deed-form-links"] as const;
export const TEMPLATES_KEY = ["deed-templates", "approved"] as const;

/** Where a link stands. */
export function linkState(
  link: DeedFormLink,
  now = Date.now(),
): "used" | "withdrawn" | "expired" | "open" {
  if (link.usedAt !== null) return "used";
  if (link.revokedAt !== null) return "withdrawn";
  if (Date.parse(link.expiresAt) <= now) return "expired";
  return "open";
}

const STATE_LABELS = {
  get used() {
    return t("admin.accessions.donor_links.signed");
  },
  get withdrawn() {
    return t("admin.accessions.donor_links.withdrawn");
  },
  get expired() {
    return t("admin.accessions.donor_links.expired");
  },
  get open() {
    return t("admin.accessions.donor_links.open");
  },
} as const;

/** The day it is here, not in Greenwich: a link's last evening is on the day before there (S-1798). */
function day(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : localDay(at);
}

/** Plain words for what the server refused. */
export function linkProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "mail_not_set_up":
      return t("admin.accessions.donor_links.email_isn_t_set_up_for");
    case "site_not_public":
      return t("admin.accessions.donor_links.this_site_has_no_public_address");
    case "mail_failed":
      return t("admin.accessions.donor_links.the_email_couldn_t_be_handed");
    case "link_closed":
      return t("admin.accessions.donor_links.this_link_was_already_signed_or");
    case "invalid": {
      const issues = Array.isArray(error.body.issues)
        ? (error.body.issues as { message?: unknown }[])
        : [];
      const first = issues.find((i) => typeof i.message === "string");
      return typeof first?.message === "string" ? first.message : problemText(error);
    }
    default:
      return problemText(error);
  }
}

export function DonorLinks() {
  const queries = useQueryClient();
  const me = useMe();
  const links = useQuery({
    queryKey: LINKS_KEY,
    queryFn: () => api<{ links: DeedFormLink[] }>("/api/deed-form-links"),
  });
  const templates = useQuery({
    queryKey: TEMPLATES_KEY,
    queryFn: () => api<{ templates: TemplateSummary[] }>("/api/deed-templates"),
  });
  const sites = me.data?.sites ?? [];
  const approved = (templates.data?.templates ?? []).filter((t) => t.status === "approved");
  const [siteId, setSiteId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [note, setNote] = useState("");
  const [days, setDays] = useState("14");
  const [emailTo, setEmailTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [made, setMade] = useState<Made>();
  const [copied, setCopied] = useState(false);

  if (links.error !== null)
    return <Refused title={t("admin.accessions.donor_links.donor_links")} error={links.error} />;
  if (links.data === undefined) return <Loading />;

  const chosenSite = siteId === "" ? (sites[0]?.siteId ?? "") : siteId;
  const chosenTemplate = templateId === "" ? (approved[0]?.id ?? "") : templateId;
  const siteName = (id: string) =>
    sites.find((s) => s.siteId === id)?.siteName ?? t("admin.accessions.donor_links.site_unknown");
  const templateName = (id: string) =>
    templates.data?.templates.find((t) => t.id === id)?.title ??
    t("admin.accessions.donor_links.deed_of_gift_form_2");

  async function make() {
    setBusy(true);
    setProblem(undefined);
    setMade(undefined);
    setCopied(false);
    try {
      const body: Record<string, unknown> = {
        siteId: chosenSite,
        templateId: chosenTemplate,
        days: Number(days),
        ...(note.trim() === "" ? {} : { note: note.trim() }),
        ...(emailTo.trim() === "" ? {} : { emailTo: emailTo.trim() }),
      };
      const result = await api<Made>("/api/deed-form-links", { method: "POST", body });
      setMade(result);
      setNote("");
      setEmailTo("");
      await queries.invalidateQueries({ queryKey: LINKS_KEY });
    } catch (error) {
      setProblem(linkProblem(error));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setProblem(undefined);
    try {
      await api(`/api/deed-form-links/${encodeURIComponent(id)}/revoke`, {
        method: "POST",
        body: {},
      });
      await queries.invalidateQueries({ queryKey: LINKS_KEY });
    } catch (error) {
      setProblem(linkProblem(error));
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const address = made === undefined ? undefined : (made.url ?? made.path);
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.accessions.donor_links.donor_links")}</h1>
          <p className={frame.lead}>{t("admin.accessions.donor_links.send_one_donor_a_link")}</p>
        </div>
      </div>

      <section className={styles.panel} aria-labelledby="new-link">
        <h2 className={styles.panelTitle} id="new-link">
          {t("admin.accessions.donor_links.make_a_link")}
        </h2>
        {templates.isPending ? (
          <p role="status">{t("admin.accessions.generate_deed.loading_the_deed_templates")}</p>
        ) : templates.isError ? (
          <Note tone="amber">
            {t("admin.accessions.generate_deed.the_deed_templates_couldn_t_be", {
              problem: problemText(templates.error),
            })}
          </Note>
        ) : approved.length === 0 ? (
          <Note tone="blue">{t("admin.accessions.donor_links.there_is_no_approved_deed")}</Note>
        ) : (
          <>
            <div className={styles.grid}>
              <label className={styles.label}>
                {t("admin.accessions.donor_links.site")}
                <select
                  className={styles.select}
                  name="siteId"
                  value={chosenSite}
                  onChange={(event) => {
                    setSiteId(event.target.value);
                  }}
                >
                  {sites.map((s) => (
                    <option key={s.siteId} value={s.siteId}>
                      {s.siteName}
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.label}>
                {t("admin.accessions.donor_links.deed_of_gift_form")}
                <select
                  className={styles.select}
                  name="templateId"
                  value={chosenTemplate}
                  onChange={(event) => {
                    setTemplateId(event.target.value);
                  }}
                >
                  {approved.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({t.language})
                    </option>
                  ))}
                </select>
              </label>
              <label className={styles.label}>
                {t("admin.accessions.donor_links.days_it_stays_open")}
                <input
                  className={styles.input}
                  name="days"
                  type="number"
                  min={1}
                  max={30}
                  value={days}
                  onChange={(event) => {
                    setDays(event.target.value);
                  }}
                />
              </label>
              <label className={styles.label}>
                {t("admin.accessions.donor_links.note_for_staff_optional")}
                <input
                  className={styles.input}
                  name="note"
                  maxLength={500}
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value);
                  }}
                />
                <span className={styles.help}>
                  {t("admin.accessions.donor_links.who_it_is_for_for")}
                </span>
              </label>
              <label className={styles.label}>
                {t("admin.accessions.donor_links.email_it_to_the_donor")}
                <input
                  className={styles.input}
                  name="emailTo"
                  type="email"
                  autoComplete="off"
                  value={emailTo}
                  onChange={(event) => {
                    setEmailTo(event.target.value);
                  }}
                />
                <span className={styles.help}>
                  {t("admin.accessions.donor_links.leave_empty_to_copy_the")}
                </span>
              </label>
            </div>
            <div className={styles.actions}>
              <Button
                variant="primary"
                isDisabled={busy || chosenSite === "" || chosenTemplate === ""}
                onPress={() => {
                  void make();
                }}
              >
                {t("admin.accessions.donor_links.make_the_link")}
              </Button>
            </div>
          </>
        )}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        {made === undefined || address === undefined ? null : (
          <div role="status">
            <Note tone="green">
              {made.emailed
                ? t("admin.accessions.donor_links.the_link_was_made_and")
                : t("admin.accessions.donor_links.the_link_was_made_this")}
            </Note>
            <p className={styles.muted}>
              <code>{address}</code>
            </p>
            <div className={styles.actions}>
              <Button
                variant="secondary"
                onPress={() => {
                  void copy(address);
                }}
              >
                {copied
                  ? t("admin.accessions.donor_links.copied")
                  : t("admin.accessions.donor_links.copy_the_link")}
              </Button>
              {made.url === undefined ? null : (
                <a
                  className={styles.chip}
                  href={`${made.url}&tablet=1`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {t("admin.accessions.donor_links.open_on_this_tablet")}
                </a>
              )}
            </div>
            {made.url === undefined ? (
              <p className={styles.help}>
                {t("admin.accessions.donor_links.this_site_has_no_public")}
              </p>
            ) : (
              <p className={styles.help}>
                {t("admin.accessions.donor_links.tablet_mode_after_the_donor")}
              </p>
            )}
          </div>
        )}
      </section>

      {links.data.links.length === 0 ? (
        <p className={styles.muted}>{t("admin.accessions.donor_links.no_links_yet")}</p>
      ) : (
        <table className={styles.table}>
          <caption className={styles.muted}>
            {t("admin.accessions.donor_links.n_links", { count: links.data.links.length })}
          </caption>
          <thead>
            <tr>
              <th scope="col">{t("admin.accessions.donor_links.made")}</th>
              <th scope="col">{t("admin.accessions.donor_links.form")}</th>
              <th scope="col">{t("admin.accessions.donor_links.site")}</th>
              <th scope="col">{t("admin.accessions.donor_links.note")}</th>
              <th scope="col">{t("admin.accessions.donor_links.expires")}</th>
              <th scope="col">{t("admin.accessions.donor_links.state")}</th>
              <th scope="col">
                <span className={styles.muted}>{t("admin.accessions.donor_links.action")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {links.data.links.map((link) => {
              const state = linkState(link);
              return (
                <tr key={link.id}>
                  <td>{day(link.createdAt)}</td>
                  <td>{templateName(link.templateId)}</td>
                  <td>{siteName(link.siteId)}</td>
                  <td>
                    {link.note ?? ""}
                    {typeof link.accessionId !== "string" ? null : (
                      <div>
                        <TextLink href={`/accessions/${link.accessionId}`}>
                          {t("admin.accessions.donor_links.its_accession")}
                        </TextLink>
                      </div>
                    )}
                  </td>
                  <td>{day(link.expiresAt)}</td>
                  <td>
                    <span
                      className={`${styles.pill} ${state === "used" ? styles.pillGreen : state === "open" ? styles.pillBlue : ""}`}
                    >
                      {STATE_LABELS[state]}
                    </span>
                    {typeof link.openedAt === "string" ? (
                      <div className={styles.muted}>
                        {t("admin.accessions.donor_links.opened_on", { day: day(link.openedAt) })}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    {state === "open" ? (
                      <Button
                        variant="secondary"
                        onPress={() => {
                          void revoke(link.id);
                        }}
                      >
                        {t("admin.accessions.donor_links.withdraw")}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
