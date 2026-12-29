/**
 * The signatures on an intake or an exit (S-631, D-712): the depositor's,
 * with the site's entry terms to read first, or the receiver's; each says
 * whether it is still for what the intake or exit says now. `receipt` shows
 * only the latest that is, as the printed receipt does.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import { SignatureImage, SignaturePad } from "./SignaturePad";
import { type Signature, type Signatures } from "./signing";
import { useSignatures } from "./useSignatures";

function SignForm(props: {
  readonly kind: "intake" | "exit";
  readonly id: string;
  readonly view: Signatures;
  readonly suggested: string;
  readonly onDone: () => void;
}) {
  const { kind } = props;
  // What they are shown and sign for, though it is read again meanwhile: the
  // server refuses a signature for what has changed since (S-1980).
  const [view] = useState(props.view);
  const queries = useQueryClient();
  const [name, setName] = useState(props.suggested);
  const [signature, setSignature] = useState<Signature>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    if (signature === undefined) {
      setProblem(t("signing.needed"));
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/${kind}s/${encodeURIComponent(props.id)}/signatures`, {
        method: "POST",
        body: {
          signerName: name.trim(),
          signature,
          termsVersion: view.terms?.version ?? null,
        },
        ifMatch: view.version,
      });
      props.onDone();
      // Signing an intake also gives its receipt a day, so it is read again too.
      await queries.invalidateQueries({ queryKey: ["movements"] });
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t(`signing.sign.${kind}`)}</legend>
      {view.terms === null ? (
        kind === "intake" ? (
          <p className={styles.meta}>{t("signing.no_terms")}</p>
        ) : null
      ) : (
        <>
          <h3 className={styles.sectionTitle}>{t("signing.terms")}</h3>
          <p style={{ whiteSpace: "pre-wrap" }}>{view.terms.text}</p>
        </>
      )}
      <p>{view.terms === null ? t(`signing.agree.${kind}`) : t("signing.agree.terms")}</p>
      <TextInput
        label={t("signing.name")}
        value={name}
        onChange={setName}
        maxLength={200}
        isRequired
      />
      <SignaturePad onChange={setSignature} />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void save()}>
          {t("signing.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

export default function SignaturePanel(props: {
  readonly kind: "intake" | "exit";
  readonly id: string;
  /** Who is expected to sign: the depositor, owner or recipient. */
  readonly suggested?: string;
  readonly receipt?: boolean;
  /** The form above has changes not saved yet, which signing would lose. */
  readonly unsaved?: boolean;
}) {
  const { kind, id } = props;
  const [signing, setSigning] = useState(false);
  const read = useSignatures(kind, id);
  const view = read.data;
  if (view === undefined) return null;
  if (props.receipt === true) {
    const latest = view.signatures.find((s) => s.current);
    const terms = latest?.terms ?? view.terms?.text ?? "";
    return (
      <>
        {terms === "" ? null : (
          <section aria-label={t("signing.terms")}>
            <h2 className={styles.sectionTitle}>{t("signing.terms")}</h2>
            <p style={{ whiteSpace: "pre-wrap" }}>{terms}</p>
          </section>
        )}
        {latest === undefined ? null : (
          <section aria-label={t("signing.title")}>
            <SignatureImage signature={latest.signature} name={latest.signerName} />
            <p>
              {t("signing.line", { name: latest.signerName, when: localDayOf(latest.signedAt) })}
            </p>
          </section>
        )}
      </>
    );
  }
  return (
    <section className={styles.panel} aria-labelledby="signing-title">
      <h2 id="signing-title" className={styles.sectionTitle}>
        {t("signing.title")}
      </h2>
      {view.signatures.length === 0 ? (
        <p className={styles.meta}>{t(`signing.none.${kind}`)}</p>
      ) : (
        <ul className={styles.parts}>
          {view.signatures.map((s) => (
            <li key={s.id}>
              <SignatureImage signature={s.signature} name={s.signerName} />
              <p>
                {t("signing.line", { name: s.signerName, when: localDayOf(s.signedAt) })}{" "}
                <span className={styles.meta}>{t("signing.taken_by", { name: s.takenBy })}</span>
              </p>
              {s.current ? null : <Note tone="amber">{t("signing.changed")}</Note>}
              {s.terms === "" ? null : (
                <details>
                  <summary>{t("signing.terms_accepted")}</summary>
                  <p style={{ whiteSpace: "pre-wrap" }}>{s.terms}</p>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
      {!view.maySign ? null : signing ? (
        <SignForm
          kind={kind}
          id={id}
          view={view}
          suggested={props.suggested ?? ""}
          onDone={() => {
            setSigning(false);
          }}
        />
      ) : (
        <>
          <p className={styles.meta}>{t("signing.save_first")}</p>
          <Button
            variant="secondary"
            isDisabled={props.unsaved === true}
            onPress={() => {
              setSigning(true);
            }}
          >
            {t(`signing.sign.${kind}`)}
          </Button>
        </>
      )}
    </section>
  );
}
