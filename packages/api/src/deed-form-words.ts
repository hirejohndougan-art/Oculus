/**
 * The online deed of gift form's own wording, by language (T-089; John,
 * 2026-11-30: "build it now", Spanish first).
 *
 * A template's wording is the organization's (D-146: each language is its
 * own approved template). This is everything else a donor reads on the form
 * page: buttons, step labels, the signature and file hints, problems, the
 * thank-you pages, and the words for core's answer problems shown beside a
 * field; and the paper form's one fixed heading, "Accepted for the
 * organization" (S-128). One table per language, written here in the code: never taken from
 * a request, a template or the database.
 *
 * - **English is the fallback.** A template in a language with no table
 *   here, or with a table not yet approved, gets the English wording, as
 *   before this task.
 * - **Approval.** A translation is used on a public form only once it is
 *   listed in `APPROVED_WORDINGS` (John approves each after a fluent speaker
 *   has read it; docs/DEED_FORM_WORDING.md is the sheet to read). Until then
 *   it shows only where the server was started to preview drafts
 *   (`OCULUS_DEED_FORM_DRAFT_WORDING=on`: a test install, never a live one).
 * - **Problems are worded by their code**, not by translating English
 *   sentences: core's and the service's codes are stable, their sentences
 *   are not. A code with no words here keeps its English sentence.
 */

/** What the form's script says (`deed-sign-script.ts`); `{n}`, `{of}`, `{title}` and `{name}` are filled in there. */
export interface DeedScriptWords {
  readonly padLabel: string;
  readonly clear: string;
  readonly drawOrType: string;
  readonly step: string;
  readonly back: string;
  readonly next: string;
  readonly filesHint: string;
  readonly remove: string;
  readonly removeNamed: string;
  readonly removed: string;
  readonly notRemoved: string;
  readonly notRemovedConnection: string;
  readonly tooLarge: string;
  readonly sending: string;
  readonly notSentWhy: string;
  readonly sent: string;
  readonly notSentConnection: string;
  readonly wait: string;
}

/** Everything the form page says that isn't the template's own wording. */
export interface DeedFormWords {
  /** The language these words are in (a BCP 47 primary tag). */
  readonly language: string;
  readonly skip: string;
  /** The footer's "Powered by Oculus" (T-108, D-218): the product's name stays as it is. */
  readonly poweredBy: string;
  readonly required: string;
  readonly onlyIf: (question: string, options: string) => string;
  readonly onlyIfNot: (question: string, options: string) => string;
  readonly questionAbove: string;
  readonly or: string;
  readonly typeToSign: string;
  readonly filesWithoutScript: (organization: string) => string;
  readonly columns: Readonly<Record<string, string>>;
  readonly cell: (column: string, row: number) => string;
  readonly languages: string;
  readonly anotherLook: string;
  readonly leaveEmpty: string;
  readonly send: string;
  readonly thankYou: string;
  readonly received: (organization: string, title: string, day: string, time: string) => string;
  readonly keepReference: string;
  readonly staffWillReview: string;
  readonly receivedForm: (organization: string) => string;
  readonly handBack: string;
  /**
   * The paper form's heading over the organization's countersignature, when
   * a template keeps that signature in a staff-only section (S-090's block;
   * S-128, John 2026-12-01: translated and approved with the rest of this
   * list). The blank PDF takes it from here once S-090 merges (S-152).
   */
  readonly acceptedForOrganization: string;
  /** Why a form wasn't taken (the whole form's problems). */
  readonly notSent: string;
  readonly readFirst: string;
  readonly openedTooLongAgo: string;
  readonly tooManyForms: (organization: string) => string;
  /** An answer left out: a question, or a statement to agree to. */
  readonly needsAnswer: (question: string) => string;
  readonly mustAgree: (statement: string) => string;
  /** Problems with an answer or with the form, by core's or the service's code. */
  readonly problems: Readonly<Record<string, string>>;
  /** Problems with a file, by the file routes' code. */
  readonly fileProblems: Readonly<Record<string, string>>;
  readonly script: DeedScriptWords;
}

/** A wording, frozen (written as a call so each function's parameters take the interface's types). */
const wording = (words: DeedFormWords): DeedFormWords => Object.freeze(words);

/** English: the wording every form had before T-089, and the fallback. */
export const ENGLISH_WORDS = wording({
  language: "en",
  skip: "Skip to the main content",
  poweredBy: "Powered by Oculus",
  required: "(required)",
  onlyIf: (question, options) => `Only if your answer to “${question}” is ${options}.`,
  onlyIfNot: (question, options) => `Only if your answer to “${question}” isn't ${options}.`,
  questionAbove: "the question above",
  or: "or",
  typeToSign: "Type your full name to sign.",
  filesWithoutScript: (organization) =>
    `Photos and files can't be added without JavaScript: send them to ${organization} separately.`,
  columns: Object.freeze({
    description: "Description",
    format: "Format",
    quantity: "How many",
    date: "Approximate date",
    condition: "Condition",
    notes: "Notes",
  }),
  cell: (column, row) => `${column}, row ${String(row)}`,
  languages: "Language",
  anotherLook: "Some answers need another look before this can be signed.",
  leaveEmpty: "Leave this empty",
  send: "Sign and send",
  thankYou: "Thank you",
  received: (organization, title, day, time) =>
    `${organization} received your signed ${title} on ${day} at ${time} (UTC).`,
  keepReference: "Keep this reference:",
  staffWillReview: "Staff will review your gift and contact you.",
  receivedForm: (organization) => `${organization} received your signed form.`,
  handBack: "Please hand this tablet back to a member of staff.",
  acceptedForOrganization: "Accepted for the organization",
  notSent: "This form couldn't be sent. Try again.",
  readFirst: "Please read the form before signing it, then send it again.",
  openedTooLongAgo:
    "This form was opened too long ago, or on another page. Check your answers and send it again.",
  tooManyForms: (organization) =>
    `Too many forms have been sent from here. Please contact ${organization} instead.`,
  needsAnswer: (question) => `"${question}" needs an answer.`,
  mustAgree: (statement) => `"${statement}" must be agreed to.`,
  // English keeps core's and the service's own sentences (they say more: a
  // length, a count), so nothing is listed here.
  problems: Object.freeze({}),
  fileProblems: Object.freeze({}),
  script: Object.freeze({
    padLabel: "Signature drawing area. Draw your signature here, or type your name below.",
    clear: "Clear the drawing",
    drawOrType: "Draw your signature above, or type your full name to sign.",
    step: "Step {n} of {of}: {title}",
    back: "Back",
    next: "Next",
    filesHint:
      "Photos (JPEG, PNG, HEIC and others), PDFs or a plain-text list of files; up to 25 MB each and 20 in all. Each file is sent as soon as you choose it.",
    remove: "Remove",
    removeNamed: "Remove {name}",
    removed: "Removed.",
    notRemoved: "That file couldn't be removed.",
    notRemovedConnection: "That file couldn't be removed. Check your connection.",
    tooLarge: "{name} is larger than 25 MB, so it can't be sent here.",
    sending: "Sending {name}…",
    notSentWhy: "it couldn't be sent.",
    sent: "{name} was sent.",
    notSentConnection: "{name} couldn't be sent. Check your connection and choose it again.",
    wait: "Please wait until the files have been sent, then send the form.",
  }),
});

/**
 * Spanish (a draft until John approves it: see `APPROVED_WORDINGS`).
 * Formal address (usted), plain words, no regional terms.
 */
const ES = wording({
  language: "es",
  skip: "Ir al contenido principal",
  poweredBy: "Funciona con Oculus",
  required: "(obligatorio)",
  onlyIf: (question, options) => `Solo si su respuesta a «${question}» es ${options}.`,
  onlyIfNot: (question, options) => `Solo si su respuesta a «${question}» no es ${options}.`,
  questionAbove: "la pregunta anterior",
  or: "o",
  typeToSign: "Escriba su nombre completo para firmar.",
  filesWithoutScript: (organization) =>
    `No se pueden agregar fotos ni archivos sin JavaScript: envíelos por separado a ${organization}.`,
  columns: Object.freeze({
    description: "Descripción",
    format: "Formato",
    quantity: "Cantidad",
    date: "Fecha aproximada",
    condition: "Estado",
    notes: "Notas",
  }),
  cell: (column, row) => `${column}, fila ${String(row)}`,
  languages: "Idioma",
  anotherLook: "Algunas respuestas deben revisarse antes de poder firmar.",
  leaveEmpty: "Deje esto vacío",
  send: "Firmar y enviar",
  thankYou: "Gracias",
  received: (organization, title, day, time) =>
    `${organization} recibió su documento firmado «${title}» el ${day} a las ${time} (UTC).`,
  keepReference: "Guarde esta referencia:",
  staffWillReview: "El personal revisará su donación y se comunicará con usted.",
  receivedForm: (organization) => `${organization} recibió su formulario firmado.`,
  handBack: "Por favor, devuelva esta tableta a un miembro del personal.",
  acceptedForOrganization: "Aceptado en nombre de la organización",
  notSent: "No se pudo enviar este formulario. Inténtelo de nuevo.",
  readFirst: "Por favor, lea el formulario antes de firmarlo y luego envíelo de nuevo.",
  openedTooLongAgo:
    "Este formulario se abrió hace demasiado tiempo, o en otra página. Revise sus respuestas y envíelo de nuevo.",
  tooManyForms: (organization) =>
    `Se han enviado demasiados formularios desde aquí. Por favor, comuníquese con ${organization}.`,
  needsAnswer: (question) => `«${question}» necesita una respuesta.`,
  mustAgree: (statement) => `Debe aceptar «${statement}».`,
  problems: Object.freeze({
    invalid_text: "Este texto es demasiado largo, está vacío o tiene caracteres que no se aceptan.",
    invalid_email: "Escriba una dirección de correo electrónico, como nombre@ejemplo.org.",
    invalid_phone: "Escriba un número de teléfono, con su código de área.",
    invalid_date: "Escriba una fecha válida.",
    not_a_choice: "Elija entre las opciones.",
    invalid_agreement: "Marque la casilla, o déjela sin marcar.",
    invalid_rows: "Esta lista tiene demasiadas filas o no se pudo leer.",
    row_needs_description: "Cada fila necesita una descripción.",
    invalid_files: "Hay demasiados archivos, o alguno está repetido.",
    invalid_signature: "No se pudo leer la firma. Dibújela de nuevo o escriba su nombre.",
    empty_signature: "Dibuje su firma, o escriba su nombre.",
    hidden_block:
      "Esta pregunta no corresponde a las respuestas dadas, así que no puede contestarse.",
    unknown_block: "Este formulario no tiene esa pregunta.",
    unknown_file: "Un archivo enviado con este formulario venció o fue retirado. Envíelo de nuevo.",
    link_closed: "Este enlace ya se usó, venció o fue retirado. Pida uno nuevo a la organización.",
    no_signature_consent: "Este formulario no se puede firmar en línea.",
    paper_only: "Este formulario es para firmar en papel.",
    unknown_deed_template: "Este formulario no se ofrece aquí.",
  }),
  fileProblems: Object.freeze({
    files_unavailable:
      "Aquí no se pueden recibir archivos. Por favor, envíelos por separado a la organización.",
    form_expired:
      "Este formulario se abrió hace demasiado tiempo. Vuelva a cargar la página y agregue los archivos de nuevo.",
    too_many_sends:
      "Se han enviado demasiados archivos desde aquí. Por favor, envíe el resto por separado.",
    empty_file: "El archivo está vacío.",
    no_room:
      "No se pueden recibir archivos en este momento. Por favor, envíelos por separado a la organización.",
    file_too_large: "Cada archivo puede tener 25 MB como máximo.",
    too_large_to_scan: "Este archivo es demasiado grande para recibirlo aquí.",
    too_many_files: "Este formulario ya tiene el máximo de archivos.",
    form_files_too_large: "Los archivos de este formulario ocupan demasiado en total.",
    file_type_not_accepted: "Solo se aceptan fotos, archivos PDF y texto sin formato.",
    unknown_file: "Ese archivo ya no está aquí.",
  }),
  script: Object.freeze({
    padLabel: "Área para dibujar la firma. Dibuje su firma aquí, o escriba su nombre abajo.",
    clear: "Borrar el dibujo",
    drawOrType: "Dibuje su firma arriba, o escriba su nombre completo para firmar.",
    step: "Paso {n} de {of}: {title}",
    back: "Atrás",
    next: "Siguiente",
    filesHint:
      "Fotos (JPEG, PNG, HEIC y otros), archivos PDF o una lista de archivos en texto sin formato; hasta 25 MB cada uno y 20 en total. Cada archivo se envía en cuanto usted lo elige.",
    remove: "Quitar",
    removeNamed: "Quitar {name}",
    removed: "Quitado.",
    notRemoved: "No se pudo quitar ese archivo.",
    notRemovedConnection: "No se pudo quitar ese archivo. Revise su conexión.",
    tooLarge: "{name} pesa más de 25 MB, así que no se puede enviar aquí.",
    sending: "Enviando {name}…",
    notSentWhy: "no se pudo enviar.",
    sent: "{name} se envió.",
    notSentConnection: "{name} no se pudo enviar. Revise su conexión y elíjalo de nuevo.",
    wait: "Espere a que se envíen los archivos y luego envíe el formulario.",
  }),
});

/** Every wording written so far, by primary language tag; English first. */
export const DEED_FORM_WORDINGS: Readonly<Record<string, DeedFormWords>> = Object.freeze({
  en: ENGLISH_WORDS,
  es: ES,
});

/**
 * The wordings a public form may use. Add a language here only when John
 * has approved its translation (T-089); until then it is a draft.
 */
export const APPROVED_WORDINGS: ReadonlySet<string> = new Set(["en"]);

/** A tag's primary language ("es" for `es-MX`), lower case; "" when it isn't a tag. */
function primary(tag: string): string {
  return /^([A-Za-z]{2,3})(?:-[A-Za-z0-9-]*)?$/.exec(tag)?.[1]?.toLowerCase() ?? "";
}

/**
 * The form's own wording for a template in `language`: that language's
 * approved wording (or its draft, with `drafts`), else English.
 */
export function deedFormWords(language: string, options: { drafts?: boolean } = {}): DeedFormWords {
  const tag = primary(language);
  const words = Object.hasOwn(DEED_FORM_WORDINGS, tag) ? DEED_FORM_WORDINGS[tag] : undefined;
  if (words === undefined) return ENGLISH_WORDS;
  return APPROVED_WORDINGS.has(tag) || options.drafts === true ? words : ENGLISH_WORDS;
}

/** What the form needs to know about a block to word a problem with it. */
interface ProblemBlock {
  readonly type: string;
  readonly label?: string;
  readonly text?: string;
  readonly id: string;
}

/**
 * A problem in `words`: by its code, with the block's own label for an
 * answer left out; the English sentence when these words have none for it.
 */
export function problemWords(
  words: DeedFormWords,
  issue: {
    readonly code: string;
    readonly message: string;
    readonly path: readonly (string | number)[];
  },
  block: ProblemBlock | undefined,
): string {
  if (words === ENGLISH_WORDS) return issue.message;
  if (issue.code === "required") {
    // A row of an item list with no description (`answers.<block>.<row>.description`).
    if (issue.path.length > 2) return words.problems.row_needs_description ?? issue.message;
    if (block === undefined) return issue.message;
    const name = block.label ?? block.text ?? block.id;
    return block.type === "agreement" ? words.mustAgree(name) : words.needsAnswer(name);
  }
  return Object.hasOwn(words.problems, issue.code)
    ? (words.problems[issue.code] ?? issue.message)
    : issue.message;
}

/** A file route's problem in `words`, by its code; else the English sentence. */
export function fileProblemWords(words: DeedFormWords, code: string, message: string): string {
  return Object.hasOwn(words.fileProblems, code) ? (words.fileProblems[code] ?? message) : message;
}
