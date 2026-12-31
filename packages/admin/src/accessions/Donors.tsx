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
import { t } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router";
import { ApiError, problemText } from "../api";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import { ConfirmPanel, TextInput } from "../records/controls";
import { issuesIn, type Issue } from "../records/model";
import styles from "../records/Records.module.css";
import { DONOR_ONLY, DeedPill } from "./AccessionList";
import { dayText, donorsOf, type ContactView, type DonorContact } from "./model";
import {
  DONORS_KEY,
  contactKey,
  readContact,
  removeContact,
  saveContact,
  useDonorAccessions,
  useDonorName,
  useDonors,
} from "./queries";
import { EmptyPicture } from "../icons/EmptyPicture";
import { Giving } from "./Giving";

const STAFF_ONLY = () => t("admin.accessions.donors.contact_details_are_visible_to_staff");

export function Donors() {
  const list = useDonors();
  const donors = list.data?.donors ?? [];
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.accessions.donors.donors")}</h1>
          <p className={frame.lead}>
            {t("admin.accessions.donors.the_people_and_organizations_who")}
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href="/donors/giving">
            {t("admin.accessions.donors.giving_setup_and_totals")}
          </TextLink>{" "}
          <TextLink href="/donors/insurance">{t("insurance.title")}</TextLink>
        </div>
      </div>
      {list.error !== null ? (
        <Note tone="amber">
          {list.error instanceof ApiError && list.error.status === 403
            ? DONOR_ONLY()
            : problemText(list.error)}
        </Note>
      ) : list.data === undefined ? (
        <p role="status">{t("admin.accessions.donors.loading")}</p>
      ) : (
        <>
          {donors.length === 0 ? (
            <>
              <EmptyPicture icons={["ribbon-badge", "deed", "photograph"]} />
              <p className={styles.empty}>
                {t("admin.accessions.donors.no_donors_yet_they_appear")}
              </p>
            </>
          ) : (
            <div className={styles.tableWrap}>
              <table className={`${styles.table} ${styles.cardTable}`}>
                <caption>{t("admin.accessions.donors.donors_latest_gift_first")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("admin.accessions.donors.donor")}</th>
                    <th scope="col">{t("admin.accessions.donors.accessions")}</th>
                    <th scope="col">{t("admin.accessions.donors.last_gift")}</th>
                    <th scope="col">{t("admin.accessions.donors.contact_details")}</th>
                  </tr>
                </thead>
                <tbody>
                  {donors.map((d) => (
                    <tr key={d.agentId}>
                      <td>
                        <TextLink href={`/donors/${d.agentId}`}>{d.label}</TextLink>
                      </td>
                      <td data-label={t("admin.accessions.donors.accessions")}>
                        {String(d.accessions)}
                      </td>
                      <td data-label={t("admin.accessions.donors.last_gift")}>
                        {d.lastReceivedOn === null
                          ? t("admin.accessions.donors.none_yet")
                          : dayText(d.lastReceivedOn)}
                      </td>
                      <td data-label={t("admin.accessions.donors.contact_details")}>
                        {d.hasContact
                          ? t("admin.accessions.donors.saved")
                          : t("admin.accessions.donors.none")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {list.data.complete ? null : (
            <p className={styles.meta}>
              {t("admin.accessions.donors.this_organization_has_more_accessions")}
            </p>
          )}
        </>
      )}
      <Note tone="blue">{STAFF_ONLY()}</Note>
    </>
  );
}

interface ContactDraft {
  readonly email: string;
  readonly phone: string;
  readonly address: string;
  readonly note: string;
}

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
  return <DonorDetails agentId={agentId} />;
}

/** A donor's contact details, accessions and gifts: a page, or a tab of the person's record (T-204i). */
export function DonorDetails(props: { readonly agentId: string; readonly onRecord?: boolean }) {
  const { agentId } = props;
  const queries = useQueryClient();
  // Asked for by the donor (S-1795): the whole list's first page holds only the newest 100.
  const theirs = useDonorAccessions(agentId);
  const rows = theirs.data?.pages.flatMap((p) => p.accessions) ?? [];
  const donor = donorsOf(rows).find((d) => d.agentId === agentId);
  const known = useDonorName(agentId);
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
  // What was typed, and the version it was typed over: a newer one read
  // meanwhile must not be saved over without a word (S-1796).
  const [draft, setDraft] = useState<{ values: ContactDraft; over: number | undefined }>();
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const [status, setStatus] = useState<{ tone: "green" | "amber" | "blue"; text: string }>();
  const [busy, setBusy] = useState(false);
  const [askRemove, setAskRemove] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(0);
  useEffect(() => {
    if (focus > 0) statusRef.current?.focus();
  }, [focus]);

  const name = known.name ?? donor?.label ?? t("admin.accessions.donors.donor");
  const heading =
    props.onRecord === true ? null : (
      <>
        <BackLink href="/donors">
          {t("common.back_to", { place: t("admin.accessions.donors.donors") })}
        </BackLink>
        <h1 className={frame.pageTitle}>{name}</h1>
      </>
    );
  if (contact.error !== null) {
    return (
      <>
        {heading}
        <Note tone="amber">
          {contact.error instanceof ApiError && contact.error.status === 403
            ? DONOR_ONLY()
            : problemText(contact.error)}
        </Note>
      </>
    );
  }
  if (contact.data === undefined)
    return <p role="status">{t("admin.accessions.donors.loading")}</p>;
  const saved = contact.data ?? undefined;
  const values = draft?.values ?? draftOf(saved);
  const over = draft === undefined ? saved?.version : draft.over;
  const set = (change: Partial<ContactDraft>) => {
    setDraft({ values: { ...values, ...change }, over });
  };
  const errorsFor = (key: string) => {
    const found = issues.filter((i) => i.path[0] === key || i.path[1] === key);
    return found.length === 0 ? undefined : found.map((i) => i.message);
  };

  function failed(error: unknown, what: string) {
    if (error instanceof ApiError && error.status === 412) {
      setStatus({
        tone: "amber",
        text: t("admin.accessions.donors.someone_else_changed_these_contact_details"),
      });
    } else if (error instanceof ApiError && error.status === 403) {
      setStatus({
        tone: "amber",
        text: t("admin.accessions.donors.not_what_your_role_doesn_t", { what }),
      });
    } else {
      const found = error instanceof ApiError ? issuesIn(error.body) : [];
      if (found.length > 0) {
        setIssues(found);
        setStatus({
          tone: "amber",
          text: t("admin.accessions.donors.not_what_found", {
            what,
            found: found.map((i) => i.message).join(" "),
          }),
        });
      } else {
        setStatus({
          tone: "amber",
          text: t("admin.accessions.donors.not_what_problem", {
            what,
            problem: problemText(error),
          }),
        });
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
      const reply = await saveContact(agentId, contactOf(values), over);
      queries.setQueryData(contactKey(agentId), reply);
      void queries.invalidateQueries({ queryKey: DONORS_KEY });
      setDraft(undefined);
      setStatus({
        tone: "green",
        text: t("admin.accessions.donors.the_contact_details_are_saved"),
      });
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
      setDraft(undefined);
      setAskRemove(false);
      setStatus({
        tone: "green",
        text: t("admin.accessions.donors.the_contact_details_are_removed"),
      });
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
      <p className={styles.meta}>{STAFF_ONLY()}</p>
      <div ref={statusRef} tabIndex={-1} aria-live="polite">
        {status === undefined ? null : (
          <Note tone={status.tone} alert={status.tone === "amber"}>
            {status.text}
          </Note>
        )}
      </div>
      <form
        className={styles.panel}
        aria-label={t("admin.accessions.donors.contact_details")}
        onSubmit={(event) => void save(event)}
        noValidate
      >
        <h2 className={styles.sectionTitle}>{t("admin.accessions.donors.contact_details")}</h2>
        {saved === undefined ? (
          <p className={styles.meta}>{t("admin.accessions.donors.no_contact_details_are_saved")}</p>
        ) : null}
        <div className={styles.grid}>
          <TextInput
            label={t("admin.accessions.donors.email")}
            value={values.email}
            maxLength={320}
            onChange={(v) => {
              set({ email: v });
            }}
            errors={errorsFor("email")}
          />
          <TextInput
            label={t("admin.accessions.donors.phone")}
            value={values.phone}
            maxLength={320}
            onChange={(v) => {
              set({ phone: v });
            }}
            errors={errorsFor("phone")}
          />
          <TextInput
            className={styles.wide}
            label={t("admin.accessions.donors.address")}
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
            label={t("admin.accessions.donors.note")}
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
            {t("admin.accessions.donors.save_contact_details")}
          </Button>
          {saved === undefined ? null : (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setAskRemove(true);
              }}
            >
              {t("admin.accessions.donors.remove_contact_details")}
            </Button>
          )}
        </div>
      </form>
      <ConfirmPanel
        isOpen={askRemove}
        title={t("admin.accessions.donors.remove_these_contact_details")}
        confirmLabel={t("admin.accessions.donors.remove_the_contact_details")}
        danger
        busy={busy}
        onCancel={() => {
          setAskRemove(false);
        }}
        onConfirm={() => void remove()}
      >
        <p>{t("admin.accessions.donors.oculus_forgets_them_the_donor")}</p>
      </ConfirmPanel>

      {donor === undefined ? null : (
        <section className={styles.panel} aria-labelledby="donor-accessions">
          <h2 id="donor-accessions" className={styles.sectionTitle}>
            {t("admin.accessions.donors.accessions")}
          </h2>
          <ul>
            {donor.accessions.map(({ accession }) => (
              <li key={accession.id}>
                <TextLink href={`/accessions/${accession.id}`}>{accession.number.value}</TextLink> ·{" "}
                {dayText(accession.receivedOn)} · <DeedPill status={accession.deedStatus} /> ·{" "}
                <TextLink href={`/accessions/${accession.id}/thank-you`}>
                  {t("admin.accessions.donors.thank_you_letter_for_number", {
                    number: accession.number.value,
                  })}
                </TextLink>
              </li>
            ))}
          </ul>
          {theirs.hasNextPage ? (
            <div className={styles.actions}>
              <Button
                variant="secondary"
                isDisabled={theirs.isFetchingNextPage}
                onPress={() => void theirs.fetchNextPage()}
              >
                {t("admin.accessions.accession_list.show_more_accessions")}
              </Button>
            </div>
          ) : null}
        </section>
      )}
      {/* Memberships, gifts, pledges and volunteering (T-142f1, D-338). */}
      <Giving agentId={agentId} />
    </>
  );
}
