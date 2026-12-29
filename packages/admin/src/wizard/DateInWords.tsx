/**
 * "Not sure of the date?" (T-180, S-187): say it in words ("about 1920",
 * "the 1950s", "June 5, 1920") and see the date it makes before using it.
 * What the words say that a date can't ("late 1920s") is shown, and kept
 * beside the date when the person uses it. Anything not understood is
 * said plainly, never guessed. Pure helper first, small component second.
 */
import { useState, type KeyboardEvent } from "react";
import { edtfFromText } from "@oculus/core/edtf-text";
import { t } from "../i18n";
import { Button, Note } from "../components/ui";
import { TextInput } from "../records/controls";

export type DateInWords =
  | { readonly ok: true; readonly edtf: string; readonly note: string | undefined }
  | { readonly ok: false; readonly problem: string };

/** The date a person's words make, or the plain reason they don't. */
export function dateInWords(words: string): DateInWords {
  const text = words.trim();
  if (text === "") return { ok: false, problem: t("wizard.date_words.empty") };
  const made = edtfFromText(text);
  if (!made.ok) {
    return {
      ok: false,
      problem: made.issues[0]?.message ?? t("wizard.date_words.unreadable"),
    };
  }
  return { ok: true, edtf: made.value.edtf, note: made.value.note };
}

/** Enter pressed in a text box (not on a button, and not to finish composing a character). */
export function isEnterInBox(event: KeyboardEvent): boolean {
  return (
    event.key === "Enter" &&
    !event.nativeEvent.isComposing &&
    event.target instanceof HTMLInputElement
  );
}

export function DateInWordsHelper(props: {
  /** Called with the date and the note to keep beside it, when the person uses what was made. */
  readonly onUse: (edtf: string, note: string | undefined) => void;
}) {
  const [words, setWords] = useState("");
  const [made, setMade] = useState<DateInWords>();
  return (
    <div
      onKeyDown={(event) => {
        // Enter shows the date: it would otherwise go to the next question
        // and lose the words (S-2026).
        if (!isEnterInBox(event) || words.trim() === "") return;
        event.preventDefault();
        setMade(dateInWords(words));
      }}
    >
      <TextInput
        label={t("wizard.date_words.label")}
        value={words}
        onChange={(v) => {
          setWords(v);
          setMade(undefined);
        }}
        maxLength={200}
        help={t("wizard.date_words.help")}
      />
      <Button
        variant="secondary"
        onPress={() => {
          setMade(dateInWords(words));
        }}
      >
        {t("wizard.date_words.show")}
      </Button>
      {made === undefined ? null : made.ok ? (
        <div role="status">
          <Note tone="blue">
            {t("wizard.date_words.makes")} <strong>{made.edtf}</strong>.
            {made.note === undefined ? "" : ` ${made.note}`}
          </Note>
          <Button
            variant="primary"
            onPress={() => {
              props.onUse(made.edtf, made.note);
            }}
          >
            {t("wizard.date_words.use")}
          </Button>
        </div>
      ) : (
        <Note tone="amber" alert>
          {made.problem}
        </Note>
      )}
    </div>
  );
}
