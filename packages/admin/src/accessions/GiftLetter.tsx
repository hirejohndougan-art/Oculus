/**
 * A thank-you and receipt letter for one gift (T-142g1, D-338):
 * `/donors/:agentId/gifts/:giftId/letter`, started from the gift (as the
 * server gives it: its amount only to people with Finances) and the donor's
 * saved address, changed freely, then printed or saved as a PDF from the
 * print window, as the accession thank-you letter is (D-165). Oculus doesn't
 * keep the letter, and nothing is sent anywhere.
 *
 * The receipt's wording is a starting point for staff to check against
 * their own tax rules; Oculus gives no tax advice.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext, useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { BackLink, Button, Note } from "../components/ui";
import frame from "../frame/Frame.module.css";
import type { FrameContext } from "../frame/Frame";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { moneyText } from "./Giving";
import { dayText } from "./model";
import print from "./Printouts.module.css";
import { paragraphs, type LetterDraft } from "./printoutData";
import { readContact, useDonorName } from "./queries";
import { t } from "../i18n";

interface GiftRow {
  readonly gift: {
    readonly id: string;
    readonly receivedOn: string;
    readonly amount?: { readonly amount: string; readonly currency: string };
    readonly method: string;
    readonly chequeNumber?: string;
    readonly voided?: true;
  };
}

const METHOD_WORDS: Readonly<Record<string, string>> = {
  get cash() {
    return t("admin.accessions.gift_letter.in_cash");
  },
  get cheque() {
    return t("admin.accessions.gift_letter.by_cheque");
  },
  get card() {
    return t("admin.accessions.gift_letter.by_card");
  },
  get bank_transfer() {
    return t("admin.accessions.gift_letter.by_bank_transfer");
  },
  online: "online",
  get in_kind() {
    return t("admin.accessions.gift_letter.in_kind");
  },
  other: "",
};

/** The letter a gift starts with. */
export function giftLetter(input: {
  readonly gift: GiftRow["gift"];
  readonly donor: string;
  readonly organizationName: string;
  readonly signer: string;
  readonly address: string | undefined;
  readonly dateText: string;
}): LetterDraft {
  const { gift } = input;
  const how = METHOD_WORDS[gift.method] ?? "";
  const amount =
    gift.amount === undefined
      ? ""
      : ` ${t("admin.accessions.gift_letter.of_amount", { amount: moneyText(gift.amount) })}`;
  const cheque =
    gift.chequeNumber === undefined
      ? ""
      : ` ${t("admin.accessions.gift_letter.cheque_cheque_number", { chequeNumber: gift.chequeNumber })}`;
  return {
    date: input.dateText,
    address: [input.donor, input.address?.trim() ?? ""].filter((l) => l !== "").join("\n"),
    salutation: t("admin.accessions.gift_letter.dear_donor", { donor: input.donor }),
    body:
      `${t("admin.accessions.gift_letter.on_behalf_of_organization_name_thank", { organizationName: input.organizationName, amount })}, ` +
      `${t("admin.accessions.gift_letter.received_on_received_on_what_cheque", { receivedOn: dayText(gift.receivedOn), what: how === "" ? "" : ` ${how}`, cheque })}

` +
      `${t("admin.accessions.gift_letter.your_support_keeps_our_community_s")}

` +
      t("admin.accessions.gift_letter.please_keep_this_letter_as_your"),
    closing: t("admin.accessions.gift_letter.with_thanks"),
    signer: input.signer,
    signerTitle: "",
  };
}

export function GiftLetter() {
  const { agentId = "", giftId = "" } = useParams();
  const { me } = useOutletContext<FrameContext>();
  const gifts = useQuery({
    // Not the donor's page's own key: that one answers null when it may not be read (S-1797).
    queryKey: ["giving", agentId, "gifts", "letter"],
    queryFn: () => api<{ gifts: GiftRow[] }>(`/api/records/${encodeURIComponent(agentId)}/gifts`),
    retry: false,
  });
  const contact = useQuery({
    queryKey: ["gift-letter-address", agentId],
    queryFn: async () => {
      try {
        return (await readContact(agentId)).contact.address ?? null;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403))
          return null;
        throw error;
      }
    },
    retry: false,
  });
  const known = useDonorName(agentId);
  const donor = known.name ?? t("admin.accessions.gift_letter.friend");
  const [draft, setDraft] = useState<LetterDraft>();
  const back = (
    <BackLink href={`/donors/${agentId}`}>
      {t("common.back_to", { place: t("admin.accessions.gift_letter.donor") })}
    </BackLink>
  );
  if (gifts.error !== null) {
    return (
      <>
        {back}
        <h1 className={frame.pageTitle}>{t("admin.accessions.gift_letter.gift_letter")}</h1>
        <Note tone="amber">
          {gifts.error instanceof ApiError && gifts.error.status === 404
            ? t("admin.accessions.gift_letter.this_donor_doesn_t_exist")
            : problemText(gifts.error)}
        </Note>
      </>
    );
  }
  if (gifts.data === undefined || (contact.data === undefined && !contact.isError) || known.pending)
    return <p role="status">{t("admin.accessions.gift_letter.loading")}</p>;
  // A voided gift gets no receipt.
  const gift = gifts.data.gifts.find((g) => g.gift.id === giftId && g.gift.voided !== true)?.gift;
  if (gift === undefined) {
    return (
      <>
        {back}
        <h1 className={frame.pageTitle}>{t("admin.accessions.gift_letter.no_such_gift")}</h1>
        <p>{t("admin.accessions.gift_letter.this_gift_doesn_t_exist")}</p>
      </>
    );
  }
  const start = giftLetter({
    gift,
    donor,
    organizationName: me.organizationName,
    signer: me.displayName,
    address: contact.data ?? undefined,
    dateText: new Date().toLocaleDateString(undefined, { dateStyle: "long" }),
  });
  const letter = draft ?? start;
  const set = (change: Partial<LetterDraft>) => {
    setDraft({ ...letter, ...change });
  };
  return (
    <>
      {back}
      <div className={`${styles.header} ${print.screenOnly}`}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.accessions.gift_letter.gift_letter")}</h1>
          <p className={frame.lead}>{t("admin.accessions.gift_letter.a_thank_you_letter_and")}</p>
        </div>
      </div>
      {gift.amount === undefined ? (
        <div className={print.screenOnly}>
          <Note tone="amber">{t("admin.accessions.gift_letter.the_amount_isn_t_shown")}</Note>
        </div>
      ) : null}
      <div className={`${print.controls} ${print.screenOnly}`}>
        <TextInput
          label={t("admin.accessions.gift_letter.date")}
          value={letter.date}
          onChange={(v) => {
            set({ date: v });
          }}
        />
        <TextInput
          label={t("admin.accessions.gift_letter.name_and_address")}
          multiline
          value={letter.address}
          onChange={(v) => {
            set({ address: v });
          }}
        />
        <TextInput
          className={print.wide}
          label={t("admin.accessions.gift_letter.greeting")}
          value={letter.salutation}
          onChange={(v) => {
            set({ salutation: v });
          }}
        />
        <TextInput
          className={print.wide}
          label={t("admin.accessions.gift_letter.letter")}
          multiline
          value={letter.body}
          onChange={(v) => {
            set({ body: v });
          }}
          help={t("admin.accessions.gift_letter.leave_an_empty_line_between")}
        />
        <TextInput
          label={t("admin.accessions.gift_letter.closing")}
          value={letter.closing}
          onChange={(v) => {
            set({ closing: v });
          }}
        />
        <TextInput
          label={t("admin.accessions.gift_letter.signed_by")}
          value={letter.signer}
          onChange={(v) => {
            set({ signer: v });
          }}
        />
        <TextInput
          label={t("admin.accessions.gift_letter.their_title")}
          value={letter.signerTitle}
          onChange={(v) => {
            set({ signerTitle: v });
          }}
        />
        <div className={`${styles.actions} ${print.wide}`}>
          <Button
            variant="primary"
            onPress={() => {
              window.print();
            }}
          >
            {t("admin.accessions.gift_letter.print_the_letter")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={draft === undefined}
            onPress={() => {
              setDraft(undefined);
            }}
          >
            {t("admin.accessions.gift_letter.start_again")}
          </Button>
        </div>
      </div>
      <section
        className={`${print.sheet} ${print.letter}`}
        aria-label={t("admin.accessions.gift_letter.the_letter_as_it_prints")}
      >
        <p className={print.letterhead}>{me.organizationName}</p>
        <p>{letter.date}</p>
        <p className={print.lines}>{letter.address}</p>
        <p>{letter.salutation}</p>
        {paragraphs(letter.body).map((p, i) => (
          <p key={i} className={print.lines}>
            {p}
          </p>
        ))}
        <p className={print.signature}>{letter.closing}</p>
        <p className={print.lines}>
          {[letter.signer, letter.signerTitle].filter((l) => l.trim() !== "").join("\n")}
        </p>
      </section>
    </>
  );
}
