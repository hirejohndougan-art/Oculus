/**
 * "Get a deed of gift signed" (T-183): one guided path from an accession to
 * a signed deed, tying together what is built separately on the accession's
 * deed screen (T-067d's one-time donor links, emailing and tablet mode;
 * T-069g's paper form filled in from the accession; T-066's deed scans).
 * Which accession, which approved form, what the deed covers (read from the
 * accession), then how it will be signed:
 *
 * - **scan a QR code**: a one-time, expiring link the donor opens on their own
 *   phone. The QR code is drawn here (`QrCode`, no outside service) and holds
 *   only the link;
 * - **email a link**: the same link, sent to the donor's address;
 * - **sign here on this tablet**: the same link opened in tablet mode;
 * - **print it**: the paper form filled in from the accession, signed with a
 *   pen, then scanned and attached on the accession (through its virus scan).
 *
 * Everything goes through routes that exist (`POST /api/deed-form-links`, the
 * paper form's PDF route, `PUT /api/accessions/:id` to mark the deed sent),
 * so the server's checks and the person's rights apply. Nothing here marks a
 * deed signed: the accession turns Signed only when a person marks it after
 * checking the scan, or when the donor signs the online form and staff take
 * it in. A link's address is shown once (Oculus keeps only its fingerprint),
 * so "show the QR code again" makes a new link and withdraws the old one.
 */
import { useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { ApiError, api, apiFile } from "../api";
import { QrCode } from "../components/QrCode";
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { localDayOf } from "../localDay";
import { Choice, TextInput } from "../records/controls";
import { AccessionScans } from "../accessions/DeedScans";
import {
  LINKS_KEY,
  TEMPLATES_KEY,
  linkProblem,
  linkState,
  type DeedFormLink,
  type Made,
  type TemplateSummary,
} from "../accessions/DonorLinks";
import { paperFileName, paperFormUrl, paperProblem, saveFile } from "../accessions/GenerateDeed";
import { markedInput } from "../accessions/MarkDeed";
import { DEED_LABELS, accessionInput, draftOf, type AccessionView } from "../accessions/model";
import {
  ACCESSIONS_KEY,
  DONORS_KEY,
  accessionKey,
  deedHistoryKey,
  listAccessions,
  readAccession,
  updateAccession,
  useAccession,
} from "../accessions/queries";
import { Wizard } from "./Wizard";
import { WizardProblem, type WizardStep } from "./model";

export const DEED_OF_GIFT = "deed-of-gift";

export interface DeedGiftAnswers {
  readonly accessionId: string;
  /** The accession's number and donor, as the review reads them. */
  readonly accessionLabel: string;
  readonly templateId: string;
  readonly templateLabel: string;
  /** qr, email, tablet or print. */
  readonly how: string;
  /** The site whose public pages open the form (a link's way of signing). */
  readonly siteId: string;
  readonly emailTo: string;
  readonly days: string;
}

const EMPTY: DeedGiftAnswers = Object.freeze({
  accessionId: "",
  accessionLabel: "",
  templateId: "",
  templateLabel: "",
  how: "",
  siteId: "",
  emailTo: "",
  days: "14",
});

export const HOW_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "qr",
    get label() {
      return t("admin.wizard.deed_of_gift.scan_a_qr_code_the_donor");
    },
  },
  {
    id: "email",
    get label() {
      return t("admin.wizard.deed_of_gift.email_the_donor_a_link");
    },
  },
  {
    id: "tablet",
    get label() {
      return t("admin.wizard.deed_of_gift.sign_here_on_this_tablet");
    },
  },
  {
    id: "print",
    get label() {
      return t("admin.wizard.deed_of_gift.print_it_sign_with_a_pen");
    },
  },
];

export const DEED_GIFT_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "accession",
    get question() {
      return t("admin.wizard.deed_of_gift.which_accession_is_the_deed_for");
    },
    get why() {
      return t("admin.wizard.deed_of_gift.the_deed_is_made_from_an");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "form",
    get question() {
      return t("admin.wizard.deed_of_gift.which_deed_of_gift_form");
    },
    get why() {
      return t("admin.wizard.deed_of_gift.only_forms_your_organization_has_approved");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "items",
    get question() {
      return t("admin.wizard.deed_of_gift.does_the_deed_cover_the_right");
    },
    get why() {
      return t("admin.wizard.deed_of_gift.the_deed_lists_what_the_accession");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "how",
    get question() {
      return t("admin.wizard.deed_of_gift.how_will_the_donor_sign");
    },
    get why() {
      return t("admin.wizard.deed_of_gift.a_qr_code_an_emailed_link");
    },
    required: true,
    allowNotSure: false,
  },
]);

/** The words for a way of signing. */
export function howLabel(how: string): string {
  return HOW_CHOICES.find((h) => h.id === how)?.label ?? "";
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeDeedGift(raw: unknown): DeedGiftAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY };
  for (const k of Object.keys(EMPTY)) {
    if (a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 500);
  }
  return out as unknown as DeedGiftAnswers;
}

/**
 * `POST /api/deed-form-links`'s body: tied to its accession (S-617); for staff
 * only, the note is the accession's number. The server keeps a link open 30
 * days at most.
 */
export function linkBody(
  a: DeedGiftAnswers,
  accessionNumber: string,
  fallbackSiteId: string,
): Record<string, unknown> {
  const days = Number.parseInt(a.days, 10);
  return {
    siteId: a.siteId === "" ? fallbackSiteId : a.siteId,
    templateId: a.templateId,
    days: Number.isInteger(days) && days >= 1 && days <= 30 ? days : 14,
    note: accessionNumber,
    accessionId: a.accessionId,
    ...(a.how === "email" ? { emailTo: a.emailTo.trim() } : {}),
  };
}

/** Where the donor's tablet-mode form opens. */
export function tabletUrl(url: string): string {
  return `${url}&tablet=1`;
}

/** What a step's answer reads as in the review, "" when unanswered. */
export function deedGiftAnswerText(step: WizardStep, a: DeedGiftAnswers): string {
  switch (step.key) {
    case "accession":
      return a.accessionId === "" ? "" : a.accessionLabel || a.accessionId;
    case "form":
      return a.templateId === "" ? "" : a.templateLabel || a.templateId;
    case "items":
      return a.accessionId === "" ? "" : t("admin.wizard.deed_of_gift.as_the_accession_lists_them");
    case "how": {
      const way = howLabel(a.how);
      if (way === "") return "";
      return a.how === "email" && a.emailTo.trim() !== "" ? `${way} (${a.emailTo.trim()})` : way;
    }
    default:
      return "";
  }
}

function PickAccession(props: {
  readonly answers: DeedGiftAnswers;
  readonly set: (a: DeedGiftAnswers) => void;
  readonly siteId: string;
}) {
  const { answers: a, set } = props;
  const [text, setText] = useState("");
  // Only those still waiting for a deed (S-1795), a page at a time, newest
  // first: older ones are read when asked (S-1805).
  const list = useInfiniteQuery({
    queryKey: ["wizard", "deed-of-gift", "accessions"],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => listAccessions(pageParam, { deed: "waiting" }),
    getNextPageParam: (last) => last.next,
  });
  if (list.isPending) return <p role="status">{t("common.loading")}</p>;
  if (list.data === undefined)
    return <Note tone="amber">{t("admin.wizard.deed_gift.accessions_failed")}</Note>;
  const q = text.trim().toLowerCase();
  const read = list.data.pages.flatMap((page) => page.accessions);
  const open = read.filter(
    (v) => v.accession.deedStatus === "missing" || v.accession.deedStatus === "sent",
  );
  const shown = open
    .filter(
      (v) =>
        q === "" ||
        v.accession.number.value.toLowerCase().includes(q) ||
        v.accession.sourceAgent.label.toLowerCase().includes(q),
    )
    .slice(0, 10);
  return (
    <>
      {a.accessionId === "" ? null : (
        <p>
          {t("admin.wizard.deed_gift.chosen")} <strong>{a.accessionLabel || a.accessionId}</strong>
        </p>
      )}
      <TextInput
        label={t("admin.wizard.deed_gift.find_accession")}
        value={text}
        maxLength={100}
        onChange={setText}
      />
      {shown.length === 0 ? (
        <p role="status">
          {list.hasNextPage
            ? t("admin.wizard.deed_gift.none_so_far", { count: read.length })
            : t("admin.wizard.deed_gift.none_waiting")}
        </p>
      ) : (
        <ul>
          {shown.map((v) => (
            <li key={v.accession.id}>
              {v.accession.number.value}: {v.accession.sourceAgent.label} (
              {DEED_LABELS[v.accession.deedStatus] ?? v.accession.deedStatus}){" "}
              <Button
                variant="secondary"
                onPress={() => {
                  set({
                    ...a,
                    accessionId: v.accession.id,
                    accessionLabel: `${v.accession.number.value}: ${v.accession.sourceAgent.label}`,
                  });
                }}
              >
                {t("admin.wizard.deed_gift.choose")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {list.isFetchNextPageError ? (
        <Note tone="amber" alert>
          {t("admin.wizard.deed_gift.accessions_failed")}
        </Note>
      ) : null}
      {list.hasNextPage ? (
        <p>
          <Button
            variant="secondary"
            isDisabled={list.isFetchingNextPage}
            onPress={() => {
              void list.fetchNextPage();
            }}
          >
            {t("admin.wizard.deed_gift.look_older")}
          </Button>
        </p>
      ) : null}
      <p>
        <TextLink href={`/sites/${props.siteId}/wizards/add-donation`}>
          {t("admin.wizard.deed_gift.log_first")}
        </TextLink>
      </p>
    </>
  );
}

function PickForm(props: {
  readonly answers: DeedGiftAnswers;
  readonly set: (a: DeedGiftAnswers) => void;
}) {
  const { answers: a, set } = props;
  const templates = useQuery({
    queryKey: TEMPLATES_KEY,
    queryFn: () => api<{ templates: TemplateSummary[] }>("/api/deed-templates"),
  });
  if (templates.isPending) return <p role="status">{t("common.loading")}</p>;
  if (templates.isError) return <Note tone="amber">{linkProblem(templates.error)}</Note>;
  const approved = templates.data.templates.filter((x) => x.status === "approved");
  if (approved.length === 0) {
    return <Note tone="blue">{t("admin.wizard.deed_gift.no_approved_form")}</Note>;
  }
  return (
    <Choice
      label={t("admin.wizard.deed_gift.form")}
      value={a.templateId}
      options={approved.map((x) => ({ id: x.id, label: `${x.title} (${x.language})` }))}
      onChange={(id) => {
        const chosen = approved.find((x) => x.id === id);
        set({
          ...a,
          templateId: id,
          templateLabel: chosen === undefined ? "" : `${chosen.title} (${chosen.language})`,
        });
      }}
    />
  );
}

/**
 * What the accession lists, one thing a line, and changing it here (S-617):
 * the whole accession is saved again from the version read, with only its
 * list changed.
 */
function Items(props: { readonly accessionId: string }) {
  const queries = useQueryClient();
  const view = useAccession(props.accessionId === "" ? undefined : props.accessionId);
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [saved, setSaved] = useState(false);
  if (props.accessionId === "") return <p>{t("admin.wizard.deed_gift.pick_accession_first")}</p>;
  if (view.isPending) return <p role="status">{t("common.loading")}</p>;
  if (view.isError) return <Note tone="amber">{t("admin.wizard.deed_gift.accession_failed")}</Note>;
  const { data } = view;
  const lines = data.accession.materials.split("\n").filter((l) => l.trim() !== "");

  async function save(materials: string) {
    setBusy(true);
    setProblem(undefined);
    try {
      await updateAccession(
        props.accessionId,
        accessionInput({ ...draftOf(data.accession), materials }),
        data.version,
      );
      await queries.invalidateQueries({ queryKey: accessionKey(props.accessionId) });
      await queries.invalidateQueries({ queryKey: ACCESSIONS_KEY });
      setDraft(undefined);
      setSaved(true);
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status === 412
          ? t("admin.wizard.deed_gift.list_stale")
          : linkProblem(error),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {saved ? <Note tone="green">{t("admin.wizard.deed_gift.list_saved")}</Note> : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {draft !== undefined ? (
        <>
          <TextInput
            label={t("admin.wizard.deed_gift.list")}
            help={t("admin.wizard.deed_gift.list_help")}
            value={draft}
            multiline
            autoFocus
            onChange={setDraft}
          />
          <p>
            <Button
              variant="primary"
              isDisabled={busy || draft.trim() === ""}
              onPress={() => {
                void save(draft);
              }}
            >
              {t("admin.wizard.deed_gift.save_list")}
            </Button>{" "}
            <Button
              variant="link"
              onPress={() => {
                setDraft(undefined);
                setProblem(undefined);
              }}
            >
              {t("admin.wizard.deed_gift.keep_list")}
            </Button>
          </p>
        </>
      ) : (
        <>
          {lines.length === 0 ? (
            <Note tone="amber">{t("admin.wizard.deed_gift.nothing_listed")}</Note>
          ) : (
            <ul aria-label={t("admin.wizard.deed_gift.list")}>
              {lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
          <p>
            <Button
              variant="secondary"
              onPress={() => {
                setSaved(false);
                setDraft(data.accession.materials);
              }}
            >
              {t("admin.wizard.deed_gift.change_list")}
            </Button>
          </p>
        </>
      )}
    </>
  );
}

/** The site whose pages open the form until another is chosen: the one the wizard is in (S-1805). */
export function formSiteId(sites: readonly { readonly siteId: string }[], here: string): string {
  return sites.some((s) => s.siteId === here) ? here : (sites[0]?.siteId ?? here);
}

function PickHow(props: {
  readonly answers: DeedGiftAnswers;
  readonly set: (a: DeedGiftAnswers) => void;
  readonly siteId: string;
}) {
  const { answers: a, set } = props;
  const me = useMe();
  const sites = me.data?.sites ?? [];
  const linked = a.how === "qr" || a.how === "email" || a.how === "tablet";
  return (
    <>
      <Choice
        label={t("admin.wizard.deed_gift.how")}
        value={a.how}
        options={HOW_CHOICES}
        onChange={(v) => {
          set({ ...a, how: v });
        }}
      />
      {linked && sites.length > 1 ? (
        <Choice
          label={t("admin.wizard.deed_gift.site")}
          value={a.siteId === "" ? formSiteId(sites, props.siteId) : a.siteId}
          options={sites.map((s) => ({ id: s.siteId, label: s.siteName }))}
          onChange={(v) => {
            set({ ...a, siteId: v });
          }}
        />
      ) : null}
      {linked ? (
        <TextInput
          label={t("admin.wizard.deed_gift.days")}
          value={a.days}
          maxLength={2}
          onChange={(v) => {
            set({ ...a, days: v });
          }}
        />
      ) : null}
      {a.how === "email" ? (
        <TextInput
          label={t("admin.wizard.deed_gift.email")}
          value={a.emailTo}
          maxLength={200}
          isRequired
          onChange={(v) => {
            set({ ...a, emailTo: v });
          }}
        />
      ) : null}
    </>
  );
}

/** Where the deed stands, after the wizard has sent it: the QR code, the links and the scan. */
export function DeedStanding(props: {
  readonly accessionId: string;
  readonly accessionNumber: string;
  readonly answers: DeedGiftAnswers;
  readonly fallbackSiteId: string;
  /** The link made just now, whose address is shown once. */
  readonly made?: Made;
  readonly markedSent: boolean;
}) {
  const queries = useQueryClient();
  const { answers: a } = props;
  const [made, setMade] = useState<Made | undefined>(props.made);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const accession = useAccession(props.accessionId);
  // By the accession itself, so a changed note or number never loses one (S-617).
  const links = useQuery({
    queryKey: [...LINKS_KEY, props.accessionId],
    queryFn: () =>
      api<{ links: DeedFormLink[] }>(
        `/api/deed-form-links?accessionId=${encodeURIComponent(props.accessionId)}`,
      ),
  });
  const mine = links.data?.links ?? [];

  async function cancel(id: string) {
    setProblem(undefined);
    try {
      await api(`/api/deed-form-links/${encodeURIComponent(id)}/revoke`, {
        method: "POST",
        body: {},
      });
      if (made?.link.id === id) setMade(undefined);
      await queries.invalidateQueries({ queryKey: LINKS_KEY });
    } catch (error) {
      setProblem(linkProblem(error));
    }
  }

  async function again() {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    setCopied(false);
    try {
      const body = linkBody(a, props.accessionNumber, props.fallbackSiteId);
      const result = await api<Made>("/api/deed-form-links", { method: "POST", body });
      // The old address can no longer be shown, so what is still open is withdrawn.
      for (const old of mine.filter((l) => linkState(l) === "open")) {
        await api(`/api/deed-form-links/${encodeURIComponent(old.id)}/revoke`, {
          method: "POST",
          body: {},
        }).catch(() => undefined);
      }
      setMade(result);
      await queries.invalidateQueries({ queryKey: LINKS_KEY });
    } catch (error) {
      setProblem(linkProblem(error));
    } finally {
      setBusy(false);
    }
  }

  const address = made === undefined ? undefined : (made.url ?? made.path);
  const stateWords = {
    used: t("admin.wizard.deed_gift.state_signed"),
    withdrawn: t("admin.wizard.deed_gift.state_withdrawn"),
    expired: t("admin.wizard.deed_gift.state_expired"),
    open: t("admin.wizard.deed_gift.state_sent"),
  } as const;
  return (
    <section aria-label={t("admin.wizard.deed_gift.standing")}>
      <h2>{t("admin.wizard.deed_gift.standing")}</h2>
      {props.markedSent ? null : (
        <Note tone="amber">{t("admin.wizard.deed_gift.not_marked_sent")}</Note>
      )}
      {accession.data === undefined ? null : (
        <p>
          {t("admin.wizard.deed_gift.deed_is")}{" "}
          <strong>
            {DEED_LABELS[accession.data.accession.deedStatus] ??
              accession.data.accession.deedStatus}
          </strong>
        </p>
      )}
      {a.how === "print" ? (
        <>
          <Note tone="blue">{t("admin.wizard.deed_gift.printed_waiting")}</Note>
          <AccessionScans accessionId={props.accessionId} />
          <p>
            <TextLink href={`/accessions/${props.accessionId}/deed`}>
              {t("admin.wizard.deed_gift.check_and_mark")}
            </TextLink>
          </p>
        </>
      ) : (
        <>
          {address === undefined ? (
            <p>{t("admin.wizard.deed_gift.address_gone")}</p>
          ) : (
            <>
              {made?.emailed === true ? (
                <Note tone="green">{t("admin.wizard.deed_gift.emailed")}</Note>
              ) : null}
              {a.how === "qr" && made?.url !== undefined ? (
                <div>
                  <QrCode value={made.url} label={t("admin.wizard.deed_gift.qr_label")} />
                  <p>{t("admin.wizard.deed_gift.qr_help")}</p>
                </div>
              ) : null}
              {a.how === "tablet" && made?.url !== undefined ? (
                <p>
                  <a href={tabletUrl(made.url)} target="_blank" rel="noreferrer noopener">
                    {t("admin.wizard.deed_gift.open_tablet")}
                  </a>
                </p>
              ) : null}
              {made?.url === undefined ? (
                <Note tone="blue">{t("admin.wizard.deed_gift.not_public")}</Note>
              ) : null}
              <p>
                <code>{address}</code>{" "}
                <Button
                  variant="secondary"
                  onPress={() => {
                    void navigator.clipboard.writeText(address).then(
                      () => {
                        setCopied(true);
                      },
                      () => {
                        setCopied(false);
                      },
                    );
                  }}
                >
                  {copied ? t("admin.wizard.deed_gift.copied") : t("admin.wizard.deed_gift.copy")}
                </Button>
              </p>
            </>
          )}
          <p>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                void again();
              }}
            >
              {a.how === "email"
                ? t("admin.wizard.deed_gift.send_again")
                : t("admin.wizard.deed_gift.show_again")}
            </Button>
          </p>
          {mine.length === 0 ? null : (
            <ul>
              {mine.map((l) => {
                const state = linkState(l);
                return (
                  <li key={l.id}>
                    {localDayOf(l.createdAt)}: {stateWords[state]}
                    {typeof l.openedAt === "string"
                      ? `, ${t("admin.wizard.deed_gift.opened", { day: localDayOf(l.openedAt) })}`
                      : ""}{" "}
                    ({t("admin.wizard.deed_gift.until")} {localDayOf(l.expiresAt)}){" "}
                    {state === "open" ? (
                      <Button
                        variant="link"
                        onPress={() => {
                          void cancel(l.id);
                        }}
                      >
                        {t("admin.wizard.deed_gift.cancel_link")}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}

/** A new deed wizard's answers: blank, or with an accession already chosen (from "Log a donation", S-475). */
export function startingAnswers(
  accessionId?: string | null,
  number?: string | null,
): DeedGiftAnswers {
  const id = accessionId?.trim() ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(id)) return EMPTY;
  return { ...EMPTY, accessionId: id, accessionLabel: (number ?? "").trim().slice(0, 100) };
}

export function DeedOfGift(props: {
  readonly siteId: string;
  readonly draftId?: string | null;
  /** An accession to start from, when one was just made (S-475). */
  readonly accessionId?: string | null;
  readonly accessionNumber?: string | null;
}) {
  const { siteId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const me = useMe();
  if (me.isPending) return <p role="status">{t("common.loading")}</p>;
  if (me.data?.organizationId === undefined) {
    return (
      <>
        <h1>{t("admin.wizard.deed_gift.title")}</h1>
        <Note tone="blue">{t("admin.wizard.deed_gift.no_rights")}</Note>
      </>
    );
  }
  const fallbackSiteId = formSiteId(me.data.sites, siteId);
  return (
    <Wizard<DeedGiftAnswers>
      siteId={siteId}
      wizard={DEED_OF_GIFT}
      title={t("admin.wizard.deed_gift.title")}
      lead={t("admin.wizard.deed_gift.lead")}
      steps={DEED_GIFT_STEPS}
      initial={startingAnswers(props.accessionId, props.accessionNumber)}
      // The accession it was opened for is done: another starts blank (S-1805).
      again={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeDeedGift}
      encode={(a) => ({ ...a })}
      label={(a) =>
        a.accessionLabel === ""
          ? t("admin.wizard.deed_of_gift.a_deed_of_gift")
          : t("admin.wizard.deed_of_gift.deed_for_accession_label", {
              accessionLabel: a.accessionLabel,
            })
      }
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "accession":
            return <PickAccession answers={a} set={set} siteId={siteId} />;
          case "form":
            return <PickForm answers={a} set={set} />;
          case "items":
            return <Items accessionId={a.accessionId} />;
          default:
            return <PickHow answers={a} set={set} siteId={siteId} />;
        }
      }}
      answerText={deedGiftAnswerText}
      fullForm={(a) => {
        void navigate(a.accessionId === "" ? "/accessions" : `/accessions/${a.accessionId}/deed`);
      }}
      save={async (a) => {
        if (a.how === "email" && a.emailTo.trim() === "") {
          throw new WizardProblem(t("admin.wizard.deed_gift.email_needed"));
        }
        const view: AccessionView = await readAccession(a.accessionId);
        const number = view.accession.number.value;
        let made: Made | undefined;
        if (a.how === "print") {
          try {
            const blob = await apiFile(paperFormUrl(a.templateId, a.accessionId), {
              type: "application/pdf",
            });
            saveFile(blob, paperFileName(number));
          } catch (error) {
            throw new WizardProblem(paperProblem(error), { cause: error });
          }
        } else {
          try {
            made = await api<Made>("/api/deed-form-links", {
              method: "POST",
              body: linkBody(a, number, fallbackSiteId),
            });
          } catch (error) {
            throw new WizardProblem(linkProblem(error), { cause: error });
          }
        }
        // The deed is now out: say so on the accession (never "signed").
        let markedSent = true;
        if (view.accession.deedStatus === "missing") {
          try {
            await updateAccession(a.accessionId, markedInput(view, "sent"), view.version);
          } catch {
            markedSent = false;
          }
        }
        await queries.invalidateQueries({ queryKey: LINKS_KEY });
        await queries.invalidateQueries({ queryKey: accessionKey(a.accessionId) });
        await queries.invalidateQueries({ queryKey: deedHistoryKey(a.accessionId) });
        await queries.invalidateQueries({ queryKey: ACCESSIONS_KEY });
        await queries.invalidateQueries({ queryKey: DONORS_KEY });
        return {
          title: t("admin.wizard.deed_of_gift.the_deed_for_accession_number", { number }),
          href: `/accessions/${a.accessionId}/deed`,
          madeWhat:
            a.how === "print"
              ? t("admin.wizard.deed_of_gift.a_printed_form_waiting_for_its")
              : a.how === "email"
                ? t("admin.wizard.deed_of_gift.a_link_emailed_to_the_donor")
                : t("admin.wizard.deed_of_gift.a_one_time_link"),
          after: (
            <DeedStanding
              accessionId={a.accessionId}
              accessionNumber={number}
              answers={a}
              fallbackSiteId={fallbackSiteId}
              {...(made === undefined ? {} : { made })}
              markedSent={markedSent}
            />
          ),
        };
      }}
      madeWhat={t("admin.wizard.deed_of_gift.a_one_time_link")}
      saveLabel={t("admin.wizard.deed_of_gift.send_the_deed")}
    />
  );
}
