/**
 * Donors (mockup Donors, T-073b): the donors from `GET /api/donors`
 * (T-073c1: no longer only the sources of the accessions loaded), with how
 * many accessions each made, the last one received and whether contact
 * details are saved; and one
 * donor's page (`/donors/:agentId`) with their accessions and their
 * contact details, read, saved (`If-None-Match: *` the first time,
 * `If-Match` after) and removed (asked first). Contact details are visible
 * to staff with Donor relations only (D-036). Below them, the donor's
 * memberships, gifts, pledges and volunteering (T-142f1, Giving.tsx).
 */
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { ConfirmPanel, TextInput } from "../records/controls";
import { issuesIn, type Issue } from "../records/model";
import styles from "../records/Records.module.css";
import { DONOR_ONLY, DeedPill, useAccessionRows } from "./AccessionList";
import { dayText, donorsOf, type ContactView, type DonorContact } from "./model";
import {
  DONORS_KEY,
  contactKey,
  readContact,
  removeContact,
  saveContact,
  useDonors,
} from "./queries";
import { EmptyPicture } from "../icons/EmptyPicture";
// Loaded on first use (the admin bundle's budget): memberships, gifts, pledges and volunteering.
const Giving = lazy(async () => ({ default: (await import("./Giving")).Giving }));

const STAFF_ONLY = "Contact details are visible to staff with the Donor relations role only.";

export function Donors() {
  const list = useDonors();
  const donors = list.data?.donors ?? [];
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>Donors</h1>
          <p className={frame.lead}>
            The people and organizations who have given materials, with every accession they made.
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href="/donors/giving">Giving setup and totals</TextLink>
        </div>
      </div>
      {list.error !== null ? (
        <Note tone="amber">
          {list.error instanceof ApiError && list.error.status === 403
            ? DONOR_ONLY
            : problemText(list.error)}
        </Note>
      ) : list.data === undefined ? (
        <p role="status">Loading…</p>
      ) : (
        <>
          {donors.length === 0 ? (
            <>
              <EmptyPicture icons={["ribbon-badge", "deed", "photograph"]} />
              <p className={styles.empty}>
                No donors yet: they appear here once an accession names them.
              </p>
            </>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <caption>Donors, latest gift first</caption>
                <thead>
                  <tr>
                    <th scope="col">Donor</th>
                    <th scope="col">Accessions</th>
                    <th scope="col">Last gift</th>
                    <th scope="col">Contact details</th>
                  </tr>
                </thead>
                <tbody>
                  {donors.map((d) => (
                    <tr key={d.agentId}>
                      <td>
                        <TextLink href={`/donors/${d.agentId}`}>{d.label}</TextLink>
                      </td>
                      <td>{String(d.accessions)}</td>
                      <td>{d.lastReceivedOn === null ? "None yet" : dayText(d.lastReceivedOn)}</td>
                      <td>{d.hasContact ? "Saved" : "None"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {list.data.complete ? null : (
            <p className={styles.meta}>
              This organization has more accessions than one list can gather: the oldest donors may
              be missing here. Find them from their accessions.
            </p>
          )}
        </>
      )}
      <Note tone="blue">{STAFF_ONLY}</Note>
    </>
  );
}

interface ContactDraft {
  readonly email: string;
  readonly phone: string;
  readonly address: string;
  readonly note: string;
}

const EMPTY: ContactDraft = { email: "", phone: "", address: "", note: "" };

function draftOf(view: ContactView | undefined): ContactDraft {
  const c = view?.contact;
  return {
    email: c?.email ?? "",
    phone: c?.phone ?? "",
    address: c?.address ?? "",
    note: c?.note ?? "",
  };
}

/** Only what is filled in. */
function contactOf(draft: ContactDraft): DonorContact {
  const out: Record<string, string> = {};
  for (const key of ["email", "phone", "address", "note"] as const) {
    if (draft[key].trim() !== "") out[key] = draft[key].trim();
  }
  return out;
}

/** `/donors/:agentId`. */
export function DonorScreen() {
  const { agentId = "" } = useParams();
  const queries = useQueryClient();
  const { rows } = useAccessionRows();
  const donor = donorsOf(rows).find((d) => d.agentId === agentId);
  const listed = useDonors().data?.donors.find((d) => d.agentId === agentId);
  const contact = useQuery({
    queryKey: contactKey(agentId),
    // None saved (or out of sight) is a 404: an empty form, first saved
    // with If-None-Match.
    queryFn: async () => {
      try {
        return await readContact(agentId);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
  const [draft, setDraft] = useState<ContactDraft>();
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const [status, setStatus] = useState<{ tone: "green" | "amber" | "blue"; text: string }>();
  const [busy, setBusy] = useState(false);
  const [askRemove, setAskRemove] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(0);
  useEffect(() => {
    if (focus > 0) statusRef.current?.focus();
  }, [focus]);

  const name = listed?.label ?? donor?.label ?? "Donor";
  const heading = (
    <>
      <TextLink href="/donors">← Donors</TextLink>
      <h1 className={frame.pageTitle}>{name}</h1>
    </>
  );
  if (contact.error !== null) {
    return (
      <>
        {heading}
        <Note tone="amber">
          {contact.error instanceof ApiError && contact.error.status === 403
            ? DONOR_ONLY
            : problemText(contact.error)}
        </Note>
      </>
    );
  }
  if (contact.data === undefined) return <p role="status">Loading…</p>;
  const saved = contact.data ?? undefined;
  const values = draft ?? draftOf(saved);
  const set = (change: Partial<ContactDraft>) => {
    setDraft({ ...values, ...change });
  };
  const errorsFor = (key: string) => {
    const found = issues.filter((i) => i.path[0] === key || i.path[1] === key);
    return found.length === 0 ? undefined : found.map((i) => i.message);
  };

  function failed(error: unknown, what: string) {
    if (error instanceof ApiError && error.status === 412) {
      setStatus({
        tone: "amber",
        text: "Someone else changed these contact details since you opened them. Nothing was overwritten. Reload the page to see theirs.",
      });
    } else if (error instanceof ApiError && error.status === 403) {
      setStatus({ tone: "amber", text: `Not ${what}: your role doesn't include changing donors.` });
    } else {
      const found = error instanceof ApiError ? issuesIn(error.body) : [];
      if (found.length > 0) {
        setIssues(found);
        setStatus({ tone: "amber", text: `Not ${what}: ${found.map((i) => i.message).join(" ")}` });
      } else {
        setStatus({ tone: "amber", text: `Not ${what}. ${problemText(error)}` });
      }
    }
    setFocus((n) => n + 1);
  }

  async function save(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setIssues([]);
    setStatus(undefined);
    try {
      const reply = await saveContact(agentId, contactOf(values), saved?.version);
      queries.setQueryData(contactKey(agentId), reply);
      void queries.invalidateQueries({ queryKey: DONORS_KEY });
      setDraft(undefined);
      setStatus({ tone: "green", text: "The contact details are saved." });
      setFocus((n) => n + 1);
    } catch (error) {
      failed(error, "saved");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (saved === undefined) return;
    setBusy(true);
    try {
      await removeContact(agentId, saved.version);
      queries.setQueryData(contactKey(agentId), null);
      void queries.invalidateQueries({ queryKey: DONORS_KEY });
      setDraft(EMPTY);
      setAskRemove(false);
      setStatus({ tone: "green", text: "The contact details are removed." });
      setFocus((n) => n + 1);
    } catch (error) {
      setAskRemove(false);
      failed(error, "removed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {heading}
      <p className={styles.meta}>{STAFF_ONLY}</p>
      <div ref={statusRef} tabIndex={-1} aria-live="polite">
        {status === undefined ? null : (
          <Note tone={status.tone} alert={status.tone === "amber"}>
            {status.text}
          </Note>
        )}
      </div>
      <form
        className={styles.panel}
        aria-label="Contact details"
        onSubmit={(event) => void save(event)}
        noValidate
      >
        <h2 className={styles.sectionTitle}>Contact details</h2>
        {saved === undefined ? (
          <p className={styles.meta}>No contact details are saved for this donor yet.</p>
        ) : null}
        <div className={styles.grid}>
          <TextInput
            label="Email"
            value={values.email}
            maxLength={320}
            onChange={(v) => {
              set({ email: v });
            }}
            errors={errorsFor("email")}
          />
          <TextInput
            label="Phone"
            value={values.phone}
            maxLength={320}
            onChange={(v) => {
              set({ phone: v });
            }}
            errors={errorsFor("phone")}
          />
          <TextInput
            className={styles.wide}
            label="Address"
            multiline
            value={values.address}
            maxLength={1000}
            onChange={(v) => {
              set({ address: v });
            }}
            errors={errorsFor("address")}
          />
          <TextInput
            className={styles.wide}
            label="Note"
            multiline
            value={values.note}
            maxLength={4000}
            onChange={(v) => {
              set({ note: v });
            }}
            errors={errorsFor("note")}
          />
        </div>
        <div className={styles.actions}>
          <Button type="submit" variant="primary" isDisabled={busy}>
            Save contact details
          </Button>
          {saved === undefined ? null : (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setAskRemove(true);
              }}
            >
              Remove contact details
            </Button>
          )}
        </div>
      </form>
      <ConfirmPanel
        isOpen={askRemove}
        title="Remove these contact details?"
        confirmLabel="Remove the contact details"
        danger
        busy={busy}
        onCancel={() => {
          setAskRemove(false);
        }}
        onConfirm={() => void remove()}
      >
        <p>Oculus forgets them. The donor and their accessions stay.</p>
      </ConfirmPanel>

      {donor === undefined ? null : (
        <section className={styles.panel} aria-labelledby="donor-accessions">
          <h2 id="donor-accessions" className={styles.sectionTitle}>
            Accessions
          </h2>
          <ul>
            {donor.accessions.map(({ accession }) => (
              <li key={accession.id}>
                <TextLink href={`/accessions/${accession.id}`}>{accession.number.value}</TextLink> ·{" "}
                {dayText(accession.receivedOn)} · <DeedPill status={accession.deedStatus} /> ·{" "}
                <TextLink href={`/accessions/${accession.id}/thank-you`}>
                  {`Thank-you letter for ${accession.number.value}`}
                </TextLink>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* Memberships, gifts, pledges and volunteering (T-142f1, D-338). */}
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Giving agentId={agentId} />
      </Suspense>
    </>
  );
}
