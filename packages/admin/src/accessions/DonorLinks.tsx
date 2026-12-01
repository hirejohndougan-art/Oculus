/**
 * Donor links (T-067d2, on T-067d1's D-160; under accessions/ beside Deeds and Donors): a one-time link that opens one
 * approved deed of gift form for one donor on a site's public pages. Staff
 * make one here, then copy it, email it to the donor (when mail is set up
 * and the site is public here), or open it in tablet mode to hand a tablet
 * to a donor in person; and they withdraw links no longer needed. A link's
 * address is shown once, when it is made: Oculus keeps only its fingerprint.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { useMe } from "../frame/useMe";
import { DONOR_ONLY } from "./AccessionList";
import styles from "./DonorForms.module.css";

interface DeedFormLink {
  readonly id: string;
  readonly siteId: string;
  readonly templateId: string;
  readonly note: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly usedAt: string | null;
  readonly revokedAt: string | null;
}

interface TemplateSummary {
  readonly id: string;
  readonly title: string;
  readonly language: string;
  readonly status: string;
}

interface Made {
  readonly link: DeedFormLink;
  readonly path: string;
  readonly url?: string;
  readonly emailed: boolean;
}

export const LINKS_KEY = ["deed-form-links"] as const;
const TEMPLATES_KEY = ["deed-templates", "approved"] as const;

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
  used: "Signed",
  withdrawn: "Withdrawn",
  expired: "Expired",
  open: "Open",
} as const;

function day(iso: string): string {
  return iso.slice(0, 10);
}

/** Plain words for what the server refused. */
function linkProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return problemText(error);
  switch (error.code) {
    case "mail_not_set_up":
      return "Email isn't set up for Oculus, so the link can't be emailed. Copy it instead and send it yourself.";
    case "site_not_public":
      return "This site has no public address here yet, so the link can't be emailed. Copy it instead.";
    case "mail_failed":
      return "The email couldn't be handed to the mail server, so the link was withdrawn. Try again in a moment.";
    case "link_closed":
      return "This link was already signed or withdrawn.";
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

/** The screen's title with why it can't be shown (as the other Donor relations screens say it). */
function Refused(props: { readonly title: string; readonly error: unknown }) {
  return (
    <>
      <h1 className={frame.pageTitle}>{props.title}</h1>
      <Note tone="amber" alert>
        {props.error instanceof ApiError && props.error.status === 403
          ? DONOR_ONLY
          : problemText(props.error)}
      </Note>
    </>
  );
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

  if (links.error !== null) return <Refused title="Donor links" error={links.error} />;
  if (links.data === undefined) return <p role="status">Loading…</p>;

  const chosenSite = siteId === "" ? (sites[0]?.siteId ?? "") : siteId;
  const chosenTemplate = templateId === "" ? (approved[0]?.id ?? "") : templateId;
  const siteName = (id: string) => sites.find((s) => s.siteId === id)?.siteName ?? "[site]";
  const templateName = (id: string) =>
    templates.data?.templates.find((t) => t.id === id)?.title ?? "[deed of gift form]";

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
          <h1 className={frame.pageTitle}>Donor links</h1>
          <p className={frame.lead}>
            Send one donor a link to fill in and sign a deed of gift online, or open it on a tablet
            for a donor who is here in person. Each link works once and expires.
          </p>
        </div>
      </div>

      <section className={styles.panel} aria-labelledby="new-link">
        <h2 className={styles.panelTitle} id="new-link">
          Make a link
        </h2>
        {approved.length === 0 ? (
          <Note tone="blue">
            There is no approved deed of gift form yet. Approve one under Deed templates first.
          </Note>
        ) : (
          <>
            <div className={styles.grid}>
              <label className={styles.label}>
                Site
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
                Deed of gift form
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
                Days it stays open
                <input
                  className={styles.input}
                  name="days"
                  type="number"
                  min={1}
                  max={60}
                  value={days}
                  onChange={(event) => {
                    setDays(event.target.value);
                  }}
                />
              </label>
              <label className={styles.label}>
                Note for staff (optional)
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
                  Who it is for, for example. Donors never see it.
                </span>
              </label>
              <label className={styles.label}>
                Email it to the donor (optional)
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
                  Leave empty to copy the link or use it on a tablet.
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
                Make the link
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
                ? "The link was made and emailed to the donor."
                : "The link was made. This is the only time its address is shown: copy it now."}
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
                {copied ? "Copied" : "Copy the link"}
              </Button>
              {made.url === undefined ? null : (
                <a
                  className={styles.chip}
                  href={`${made.url}&tablet=1`}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Open on this tablet
                </a>
              )}
            </div>
            {made.url === undefined ? (
              <p className={styles.help}>
                This site has no public address set here yet, so only the path is shown. Ask your
                administrator to add the site's public address.
              </p>
            ) : (
              <p className={styles.help}>
                Tablet mode: after the donor sends the form, the tablet shows a page asking for it
                back, with nothing of what they wrote.
              </p>
            )}
          </div>
        )}
      </section>

      {links.data.links.length === 0 ? (
        <p className={styles.muted}>No links yet.</p>
      ) : (
        <table className={styles.table}>
          <caption className={styles.muted}>
            {links.data.links.length === 1 ? "1 link" : `${String(links.data.links.length)} links`}
          </caption>
          <thead>
            <tr>
              <th scope="col">Made</th>
              <th scope="col">Form</th>
              <th scope="col">Site</th>
              <th scope="col">Note</th>
              <th scope="col">Expires</th>
              <th scope="col">State</th>
              <th scope="col">
                <span className={styles.muted}>Action</span>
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
                  <td>{link.note ?? ""}</td>
                  <td>{day(link.expiresAt)}</td>
                  <td>
                    <span
                      className={`${styles.pill} ${state === "used" ? styles.pillGreen : state === "open" ? styles.pillBlue : ""}`}
                    >
                      {STATE_LABELS[state]}
                    </span>
                  </td>
                  <td>
                    {state === "open" ? (
                      <Button
                        variant="secondary"
                        onPress={() => {
                          void revoke(link.id);
                        }}
                      >
                        Withdraw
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
