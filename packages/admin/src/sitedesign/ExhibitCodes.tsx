/**
 * "Signs and display cases" on an exhibit's Overview (T-207r; John,
 * 2026-12-25): a QR code for the exhibit and for each of its pages, to print
 * or to save as a picture for a sign maker. A code holds the short address
 * `/r/<id>` (T-166, D-498), so it keeps working when a page's address
 * changes, and its scans are counted in Statistics with the labels'. The
 * exhibit's own follows its main page, whichever that is.
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { publicCodeAddress, publicHomeAddress } from "@oculus/core/public-address";
import { Button, Note } from "../components/ui";
import { QrCode, qrPicture } from "../components/QrCode";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import { problemText } from "../api";
import styles from "./ExhibitCodes.module.css";
import type { ExhibitWork } from "./exhibitWork";
import { slugOf } from "./exhibits";
import { ShowMore } from "./PageList";
import { usePartList } from "./pageLists";

interface Code {
  readonly id: string;
  readonly title: string;
}

const MAX_SIGN_WORDS = 120;

export function ExhibitCodes(props: { readonly work: ExhibitWork }) {
  const { siteId, exhibit } = props.work;
  const me = useMe();
  const origin = me.data?.sites.find((s) => s.siteId === siteId)?.publicOrigin;
  const pages = usePartList(siteId, { kind: "page", exhibit: exhibit.id });
  const [chosen, setChosen] = useState(exhibit.id);
  const [words, setWords] = useState(() => t("exhibit.codes.words_usual"));
  const [printing, setPrinting] = useState<readonly Code[]>([]);
  // The sheet is on the page only while it prints, so nothing else of the screen comes out with it.
  useEffect(() => {
    if (printing.length === 0) return undefined;
    const done = () => {
      setPrinting([]);
    };
    window.addEventListener("afterprint", done);
    window.print();
    return () => {
      window.removeEventListener("afterprint", done);
    };
  }, [printing]);

  // The main page has the exhibit's own code, which stays the exhibit's if another becomes its main page.
  const codes: readonly Code[] = [
    { id: exhibit.id, title: exhibit.title },
    ...pages.parts
      .filter((p) => p.id !== exhibit.coverPageId)
      .map((p) => ({ id: p.id, title: p.name })),
  ];
  const code = codes.find((one) => one.id === chosen) ?? codes[0];
  const address = (one: Code) => publicCodeAddress(origin, one.id) ?? "";
  const save = (one: Code) => {
    const url = URL.createObjectURL(new Blob([qrPicture(address(one))], { type: "image/svg+xml" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `qr-${slugOf(one.title) || "code"}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className={records.panel} aria-labelledby="exhibit-codes">
      <h2 id="exhibit-codes" className={records.sectionTitle}>
        {t("exhibit.codes.title")}
      </h2>
      <p>{t("exhibit.codes.what")}</p>
      {pages.error !== null ? (
        <Note tone="amber" alert>
          {problemText(pages.error)}
        </Note>
      ) : publicHomeAddress(origin) === undefined || code === undefined ? (
        <p className={records.meta}>
          {me.data === undefined ? t("common.loading") : t("exhibit.codes.no_address")}
        </p>
      ) : (
        <>
          <Choice
            label={t("exhibit.codes.for")}
            value={code.id}
            options={codes.map((one, n) => ({
              id: one.id,
              label: n === 0 ? t("exhibit.codes.exhibit", { title: one.title }) : one.title,
            }))}
            onChange={setChosen}
          />
          <ShowMore list={pages} />
          <TextInput
            label={t("exhibit.codes.words")}
            help={t("exhibit.codes.words_help")}
            value={words}
            maxLength={MAX_SIGN_WORDS}
            onChange={setWords}
          />
          <div className={styles.shown}>
            <QrCode value={address(code)} label={t("exhibit.codes.label", { title: code.title })} />
            <p className={records.meta}>{address(code)}</p>
          </div>
          <p className={records.meta}>{t("exhibit.codes.waits")}</p>
          <div className={records.actions}>
            <Button
              variant="primary"
              onPress={() => {
                setPrinting([code]);
              }}
            >
              {t("exhibit.codes.print")}
            </Button>
            {codes.length > 1 && !pages.more ? (
              <Button
                variant="secondary"
                onPress={() => {
                  setPrinting(codes);
                }}
              >
                {t("exhibit.codes.print_all", { count: codes.length })}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              onPress={() => {
                save(code);
              }}
            >
              {t("exhibit.codes.save")}
            </Button>
          </div>
          {printing.length === 0
            ? null
            : createPortal(
                <div className={styles.sheet}>
                  {printing.map((one) => (
                    <section key={one.id} className={styles.sign}>
                      <h2>{one.title}</h2>
                      <QrCode
                        value={address(one)}
                        label={t("exhibit.codes.label", { title: one.title })}
                      />
                      <p>{words}</p>
                    </section>
                  ))}
                </div>,
                document.body,
              )}
        </>
      )}
    </section>
  );
}
