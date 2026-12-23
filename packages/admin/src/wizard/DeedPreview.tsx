/**
 * The deed form wizard's preview (S-475, the part T-188 left): the form as a
 * donor sees it on a phone, and as the printed page reads, drawn in the
 * browser from the template the wizard is about to save. Staff-only
 * sections are left out, as donors never see them; the organization's name
 * is filled in and every other merge value is a blank. Questions shown only
 * for some answers say so.
 *
 * It is a preview, not the form: nothing here is sent or saved. The real
 * PDF is made by the server from approved wording only (D-145), so it is on
 * the template's page once the wording is approved. Every value is rendered
 * as text by React, never as HTML.
 */
import { useState } from "react";
import { Button } from "../components/ui";
import type { DeedBlock, DeedTemplate } from "../deeds/model";
import { t } from "../i18n";
import styles from "./DeedPreview.module.css";

/** The words a donor reads: the organization's name filled in, other merge values a blank. */
export function previewText(text: string, organization: string): string {
  return text.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_, key: string) =>
    key === "organization.name" && organization !== "" ? organization : "________",
  );
}

/** The sections a donor sees, in order: staff-only ones are left out. */
export function donorSections(template: DeedTemplate): DeedTemplate["sections"] {
  return template.sections.filter((s) => s.staffOnly !== true);
}

function Block(props: { readonly block: DeedBlock; readonly organization: string }) {
  const { block, organization } = props;
  const words = (x: string | undefined) => previewText(x ?? "", organization);
  const conditional =
    block.showIf === undefined ? null : (
      <span className={styles.conditional}>{t("admin.wizard.deed_form.preview_conditional")}</span>
    );
  switch (block.type) {
    case "heading":
      return <h4>{words(block.text ?? block.label)}</h4>;
    case "text":
      return (
        <p>
          {words(block.text)} {conditional}
        </p>
      );
    case "pageBreak":
      return <hr className={styles.pageBreak} />;
    case "singleChoice":
    case "multipleChoice":
      return (
        <fieldset>
          <legend>
            {words(block.label)}
            {block.required === true ? " *" : ""} {conditional}
          </legend>
          <ul>
            {(block.options ?? []).map((o) => (
              <li key={o.id}>
                {block.type === "singleChoice" ? "○ " : "☐ "}
                {words(o.label)}
              </li>
            ))}
          </ul>
        </fieldset>
      );
    case "agreement":
      return (
        <p>
          ☐ {words(block.text ?? block.label)} {conditional}
        </p>
      );
    case "signature":
    case "initials":
      return (
        <div>
          {words(block.label ?? block.signer)} {conditional}
          <span className={styles.signature} />
        </div>
      );
    default:
      return (
        <div>
          {words(block.label)}
          {block.required === true ? " *" : ""} {conditional}
          <span className={styles.blank} />
        </div>
      );
  }
}

/** The preview, with a switch between the phone and the printed page. */
export function DeedPreview(props: {
  readonly template: DeedTemplate;
  readonly organization: string;
}) {
  const [view, setView] = useState<"phone" | "paper">("phone");
  return (
    <div>
      <div
        className={styles.switch}
        role="group"
        aria-label={t("admin.wizard.deed_form.preview_as")}
      >
        <Button
          variant={view === "phone" ? "dark" : "secondary"}
          onPress={() => {
            setView("phone");
          }}
        >
          {t("admin.wizard.deed_form.preview_phone")}
        </Button>
        <Button
          variant={view === "paper" ? "dark" : "secondary"}
          onPress={() => {
            setView("paper");
          }}
        >
          {t("admin.wizard.deed_form.preview_paper")}
        </Button>
      </div>
      <section
        className={view === "phone" ? styles.phone : styles.paper}
        aria-label={
          view === "phone"
            ? t("admin.wizard.deed_form.preview_phone_label")
            : t("admin.wizard.deed_form.preview_paper_label")
        }
      >
        <h3>{props.template.title}</h3>
        {donorSections(props.template).map((s) => (
          <div key={s.id} className={styles.section}>
            <h4 className={styles.sectionTitle}>{s.title}</h4>
            {s.blocks
              .filter((b) => view === "paper" || b.type !== "pageBreak")
              .map((b) => (
                <Block key={b.id} block={b} organization={props.organization} />
              ))}
          </div>
        ))}
      </section>
      {view === "paper" ? <p>{t("admin.wizard.deed_form.preview_pdf_note")}</p> : null}
    </div>
  );
}
