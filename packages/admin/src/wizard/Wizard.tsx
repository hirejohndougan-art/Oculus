/**
 * The shared wizard screen (T-179, D-385): every guided wizard is this
 * component with its own steps and answers. It shows one question per
 * screen with a sentence on why it is asked and the progress ("Step 2 of
 * 6"); offers "Not sure" on every step that isn't required, which moves on
 * rather than stopping; saves the answers to the server after every step
 * ("Unfinished wizards"); ends with a review of every answer, each with
 * Edit, and a possible-duplicate warning; and offers the full form at any
 * time, carrying everything entered. The record itself is saved by the
 * wizard's `save`, through the ordinary record routes.
 *
 * Keyboard and screen readers (D-027): each step's question is a heading
 * that takes the focus when the step changes, the progress is text, and
 * problems are announced. One decision per screen; the layout is a single
 * column, so it works on a phone (T-145).
 */
import {
  Fragment,
  useContext,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { problemText, serverWords } from "../api";
import { t } from "../i18n";
import { BackLink, Button, Note, TextLink } from "../components/ui";
import styles from "../records/Records.module.css";
import look from "./Wizard.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import type { SiteAbilities } from "../records/model";
import { ME_KEY } from "../frame/useMe";
import type { Me } from "../types";
import { WizardDraftKeeper, readWizardDraft } from "./drafts";
import {
  EXPERT_STEP,
  firstTimeSteps,
  keepFirstTimeChoice,
  plainWords,
  readFirstTimeChoice,
  startsFirstTime,
} from "./plain";
import { wizardEntry } from "./registry";
import { keepWay } from "./way";
import {
  REVIEW_STEP,
  WizardProblem,
  markNotSure,
  newWizardDraftId,
  nextStep,
  previousStep,
  progressOf,
  resumeStep,
  reviewAnswer,
  stillNeeded,
  type WizardPosition,
  type WizardStep,
} from "./model";
import { tx } from "../tx";

/** The ID of each step's question, which takes the focus when the step changes. */
export const QUESTION_ID = "wizard-question";

/** How a step is shown: on the first-time path (S-543) or the usual one. */
export interface StepMode {
  /** The first-time path: plain words, and no address or code asked for (S-543, D-579). */
  readonly firstTime: boolean;
  /** The steps answered "not sure" so far, for a step that shows what will be saved (S-1809). */
  readonly notSure: readonly string[];
}

/** A record the duplicate check found. */
export interface PossibleDuplicate {
  readonly id: string;
  readonly title: string;
  readonly href?: string;
}

/** What `save` made. */
export interface SavedRecord {
  readonly title: string;
  readonly href?: string;
  /** Overrides the wizard's `madeWhat` for this save ("a record waiting for approval"). */
  readonly madeWhat?: string;
  /** Shown under the "Saved" line on the done screen (the deed wizard's QR code and where the deed stands). */
  readonly after?: ReactNode;
}

export interface WizardProps<A> {
  readonly siteId: string;
  /** The wizard's key, as unfinished wizards are kept (`add-person`). */
  readonly wizard: string;
  readonly title: string;
  readonly lead: ReactNode;
  readonly steps: readonly WizardStep[];
  /** A new wizard's answers. */
  readonly initial: A;
  /** An unfinished wizard to pick up, by its ID. */
  readonly draftId?: string | undefined;
  /** Stored answers read back; undefined if they no longer fit this wizard. */
  readonly decode: (answers: unknown) => A | undefined;
  /** The answers as stored. */
  readonly encode: (answers: A) => Readonly<Record<string, unknown>>;
  /** The draft's name in the list of unfinished wizards. */
  readonly label: (answers: A) => string;
  /** The step's question's controls. */
  readonly renderStep: (
    step: WizardStep,
    answers: A,
    /** Takes the new answers, or a function of the latest ones (after a reply from the server). */
    set: Dispatch<SetStateAction<A>>,
    mode: StepMode,
  ) => ReactNode;
  /** The answer as one line for the review, "" when none. */
  readonly answerText: (step: WizardStep, answers: A) => string;
  /** Possible duplicates of what is about to be saved, checked on reaching the review. */
  readonly checkDuplicates?: (answers: A) => Promise<readonly PossibleDuplicate[]>;
  /** Opens the full form with everything entered. */
  readonly fullForm: (answers: A, notSure: readonly string[]) => void;
  /** Saves the record through the ordinary routes. */
  readonly save: (answers: A, notSure: readonly string[]) => Promise<SavedRecord>;
  /** Offer "Save and start the next" (working through a batch), with these words. */
  readonly nextLabel?: string;
  /** What the wizard makes, in the "Saved ..." line and on the save button ("a draft record"). */
  readonly madeWhat?: string;
  /** The save button's words; default "Save as a draft record". */
  readonly saveLabel?: string;
  /**
   * Offer a second way to finish (T-180): save, then send for approval, with
   * these words on the button. It runs through the same routes as the full form.
   */
  readonly approvalLabel?: string;
  readonly saveForApproval?: (answers: A, notSure: readonly string[]) => Promise<SavedRecord>;
  /**
   * The steps for the answers so far, when they depend on them (smart forms,
   * T-194c, D-612: a field its rule hides isn't asked). Left out: `steps`.
   */
  readonly stepsFor?: (answers: A) => readonly WizardStep[];
  /** What must be put right before leaving a step, in words; undefined when it may be left (S-931d). */
  readonly check?: (step: WizardStep, answers: A) => string | undefined;
  /**
   * Whether the answers so far belong to another wizard (S-931d: a person,
   * from "What do you have?"): what opens it, once this draft is gone.
   */
  readonly elsewhere?: (answers: A) => (() => void) | undefined;
  /** The answers "Start another" and "Save and start the next" begin with, when not `initial` (S-931c). */
  readonly again?: A;
}

export function Wizard<A>(props: WizardProps<A>) {
  const [answers, setAnswers] = useState<A>(props.initial);
  // Smart forms (T-194c): the steps the answers so far leave.
  const allSteps = props.stepsFor === undefined ? props.steps : props.stepsFor(answers);
  // The person's roles on the site, as the wizard's screen already asked for
  // them (`useSiteAbilities`), read from the cache without asking again.
  const queries = useContext(QueryClientContext);
  const userId = queries?.getQueryData<Me>(ME_KEY)?.userId;
  const roles = queries?.getQueryData<SiteAbilities>(["site", props.siteId, "abilities"])?.roles;
  // S-543: the first-time path, on by default for people without an
  // experienced role, and the person's own choice in this browser after that.
  const [firstTimeChoice, setFirstTimeChoice] = useState(readFirstTimeChoice);
  const firstTime = startsFirstTime(firstTimeChoice, roles);
  const [showExpert, setShowExpert] = useState(false);
  const steps: readonly WizardStep[] = firstTime
    ? firstTimeSteps(allSteps, showExpert, {
        key: EXPERT_STEP,
        question: t("wizard.first_time.expert_question"),
        why: t("wizard.first_time.expert_why"),
        required: false,
        allowNotSure: false,
      })
    : allSteps;
  const first = allSteps[0]?.key ?? REVIEW_STEP;
  const [position, setPosition] = useState<WizardPosition>({ step: first, notSure: [] });
  const [returnToReview, setReturnToReview] = useState(false);
  const [keeper, setKeeper] = useState<WizardDraftKeeper | undefined>(() =>
    props.draftId === undefined
      ? new WizardDraftKeeper(props.siteId, props.wizard, newWizardDraftId())
      : undefined,
  );
  const [loadProblem, setLoadProblem] = useState<string>();
  const [keepProblem, setKeepProblem] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [duplicates, setDuplicates] = useState<readonly PossibleDuplicate[]>();
  const [notDuplicate, setNotDuplicate] = useState(false);
  const [saved, setSaved] = useState<SavedRecord>();
  const shown = useRef(false);
  const checks = useRef(0);

  // Picking up an unfinished wizard: its answers and the step it reached.
  const { draftId, siteId, wizard, decode } = props;
  useEffect(() => {
    if (draftId === undefined) return;
    let live = true;
    readWizardDraft(siteId, draftId)
      .then((draft) => {
        if (!live) return;
        if (draft.wizard !== wizard) {
          setLoadProblem(t("admin.wizard.wizard.that_unfinished_wizard_belongs_to_another"));
          return;
        }
        const back = decode(draft.contents.answers);
        if (back !== undefined) setAnswers(back);
        // A wizard left at its review opens at its last question, so the
        // review (and its duplicate check) is reached afresh.
        // The steps of the answers read back, which this first showing's may lack.
        const itsSteps =
          back === undefined || props.stepsFor === undefined ? allSteps : props.stepsFor(back);
        // The step that offers the expert details is the first-time path's own.
        const at =
          back === undefined
            ? first
            : draft.contents.step === EXPERT_STEP
              ? EXPERT_STEP
              : resumeStep(itsSteps, draft.contents.step);
        setPosition({
          step: at === REVIEW_STEP ? (previousStep(itsSteps, REVIEW_STEP) ?? first) : at,
          notSure: back === undefined ? [] : draft.contents.notSure,
        });
        setKeeper(new WizardDraftKeeper(siteId, wizard, draft.id, draft.version));
      })
      // Answers that can't be read back say so too, never "Loading" for good (S-2024).
      .catch((error: unknown) => {
        if (live) setLoadProblem(problemText(error));
      });
    return () => {
      live = false;
    };
    // Read once per draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId, siteId, wizard]);

  // The question takes the focus when the step changes (not on first show).
  useEffect(() => {
    if (!shown.current) {
      shown.current = true;
      return;
    }
    document.getElementById(QUESTION_ID)?.focus();
  }, [position.step, saved]);

  if (loadProblem !== undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{props.title}</h1>
        <Note tone="amber" alert>
          {t("admin.wizard.wizard.this_unfinished_wizard_couldn_t_be", { loadProblem })}
        </Note>
        <p>
          <TextLink href={`/sites/${siteId}/wizards`}>
            {t("admin.wizard.wizard.unfinished_wizards")}
          </TextLink>
        </p>
      </>
    );
  }
  if (keeper === undefined) return <p role="status">{t("admin.wizard.wizard.loading")}</p>;

  /** Checks for possible duplicates of `now`, the latest check winning. */
  function checkDuplicatesOf(now: A) {
    const check = props.checkDuplicates;
    setNotDuplicate(false);
    if (check === undefined) {
      setDuplicates([]);
      return;
    }
    checks.current += 1;
    const mine = checks.current;
    setDuplicates(undefined);
    check(now).then(
      (found) => {
        if (checks.current === mine) setDuplicates(found);
      },
      () => {
        // The check couldn't run: nothing is shown, and the save still checks.
        if (checks.current === mine) setDuplicates([]);
      },
    );
  }

  /** Moves to `step`, saving the answers so far. */
  function go(step: string, next: WizardPosition = position, now: A = answers) {
    const moved = { ...next, step };
    setPosition(moved);
    setProblem(undefined);
    if (step === REVIEW_STEP) checkDuplicatesOf(now);
    if (keeper === undefined) return;
    keeper
      .save(props.label(now), {
        step: moved.step,
        notSure: moved.notSure,
        answers: props.encode(now),
      })
      .then(
        () => {
          setKeepProblem(undefined);
        },
        (error: unknown) => {
          setKeepProblem(problemText(error));
        },
      );
  }

  const forward = (next: WizardPosition) => {
    const leaving = steps.find((s) => s.key === position.step);
    const wrong = leaving === undefined ? undefined : props.check?.(leaving, answers);
    if (wrong !== undefined) {
      setProblem(wrong);
      return;
    }
    const open = props.elsewhere?.(answers);
    if (open !== undefined) {
      // Nothing of it is unfinished: the other wizard keeps its own draft.
      void keeper.discard().then(open, open);
      return;
    }
    if (returnToReview) {
      setReturnToReview(false);
      go(REVIEW_STEP, next);
    } else go(nextStep(steps, position.step), next);
  };

  /** A step's answer for the review; the expert step's is whether its details are shown. */
  const answerOf = (s: WizardStep, a: A): string =>
    s.key === EXPERT_STEP
      ? showExpert
        ? t("wizard.first_time.expert_on")
        : t("wizard.first_time.expert_off")
      : props.answerText(s, a);
  const answered = (s: WizardStep) => answerOf(s, answers).trim() !== "";
  const needed = stillNeeded(allSteps, position, answered);
  // A step the first-time path hides (an expert one, with its details off)
  // shows as the step that offers it.
  if (
    position.step !== REVIEW_STEP &&
    position.step !== "saved" &&
    !steps.some((s) => s.key === position.step)
  ) {
    const offered = steps.some((s) => s.key === EXPERT_STEP);
    // Turning the first-time path off at the step that offers the expert
    // details goes on to them, never back to the first question.
    const expert =
      position.step === EXPERT_STEP ? allSteps.find((s) => s.expert === true)?.key : undefined;
    const fallback = offered ? EXPERT_STEP : (expert ?? first);
    setPosition({
      ...position,
      step: steps.some((s) => s.key === fallback) ? fallback : REVIEW_STEP,
    });
    return null;
  }
  const step = steps.find((s) => s.key === position.step);
  const progress = progressOf(steps, position.step);

  async function finish(startNext: boolean, forApproval = false) {
    setBusy(true);
    setProblem(undefined);
    try {
      const record =
        forApproval && props.saveForApproval !== undefined
          ? await props.saveForApproval(answers, position.notSure)
          : await props.save(answers, position.notSure);
      await keeper?.discard().catch(() => undefined);
      if (startNext) {
        setAnswers(props.again ?? props.initial);
        setPosition({ step: first, notSure: [] });
        setKeeper(new WizardDraftKeeper(siteId, wizard, newWizardDraftId()));
        setSaved(record);
      } else {
        setSaved(record);
        setPosition({ step: "saved", notSure: [] });
      }
    } catch (error) {
      setProblem(error instanceof WizardProblem ? error.message : serverWords(error));
    } finally {
      setBusy(false);
    }
  }

  const savedNote =
    saved === undefined ? null : (
      <Note tone="green">
        {t("admin.wizard.wizard.saved_title_what", {
          title: saved.title,
          what:
            (saved.madeWhat ?? props.madeWhat) === ""
              ? ""
              : ` ${t("admin.wizard.wizard.as_made_what", { madeWhat: saved.madeWhat ?? props.madeWhat ?? t("admin.wizard.wizard.a_draft_record") })}`,
        })}{" "}
        {saved.href === undefined ? null : (
          <TextLink href={saved.href}>{t("admin.wizard.wizard.open_it")}</TextLink>
        )}
      </Note>
    );

  if (position.step === "saved") {
    return (
      <>
        <h1 id={QUESTION_ID} className={styles.pageTitle} tabIndex={-1}>
          {t("admin.wizard.wizard.title_done", { title: props.title })}
        </h1>
        {savedNote}
        {saved?.after ?? null}
        <p>
          <Button
            variant="primary"
            onPress={() => {
              setAnswers(props.again ?? props.initial);
              setKeeper(new WizardDraftKeeper(siteId, wizard, newWizardDraftId()));
              setSaved(undefined);
              setPosition({ step: first, notSure: [] });
            }}
          >
            {t("admin.wizard.wizard.start_another")}
          </Button>{" "}
          <TextLink href={`/sites/${siteId}/wizards`}>
            {t("admin.wizard.wizard.unfinished_wizards")}
          </TextLink>
        </p>
      </>
    );
  }

  const icons = wizardEntry(props.wizard)?.icons ?? [];
  const fullFormButton = (
    <Button
      variant="link"
      onPress={() => {
        // What this job's main button opens for them from now on (S-931a).
        keepWay(userId, props.wizard, "form");
        props.fullForm(answers, position.notSure);
      }}
    >
      {t("admin.wizard.wizard.use_the_full_form_instead")}
    </Button>
  );

  const mode: StepMode = { firstTime, notSure: position.notSure };
  const plain = firstTime ? plainWords(step?.plainKey, step?.plainProfile) : undefined;
  const plainQuestion = (s: WizardStep) =>
    firstTime ? plainWords(s.plainKey, s.plainProfile)?.question : undefined;
  const asked = props.steps.map(plainQuestion);
  /** A step's name; two fields asked in the same words are told apart by their own (S-3710). */
  const nameOf = (s: WizardStep) => {
    const question = plainQuestion(s);
    if (question === undefined) return s.question;
    return asked.filter((q) => q === question).length > 1
      ? t("wizard.plain.which", { question, field: s.question })
      : question;
  };

  return (
    <div className={look.wizard}>
      <BackLink href={`/sites/${siteId}/wizards`}>
        {t("common.back_to", { place: t("admin.wizard.wizard.unfinished_wizards") })}
      </BackLink>
      <div className={look.head}>
        {icons.length === 0 ? null : (
          <div className={look.icons}>
            <EmptyPicture icons={icons} />
          </div>
        )}

        <h1 className={styles.pageTitle}>{props.title}</h1>
        <p className={styles.lead}>{props.lead}</p>
        <p>{fullFormButton}</p>
        <label className={look.tick}>
          <input
            type="checkbox"
            role="switch"
            checked={firstTime}
            onChange={(event) => {
              const on = event.target.checked;
              setFirstTimeChoice(on);
              keepFirstTimeChoice(on);
            }}
          />
          <span>{t("wizard.first_time.toggle")}</span>
        </label>
        {firstTime ? <p className={styles.meta}>{t("wizard.first_time.toggle_help")}</p> : null}
      </div>
      {position.step === first ? savedNote : null}
      <section className={styles.panel} aria-labelledby={QUESTION_ID}>
        <p className={styles.meta}>
          {t("admin.wizard.wizard.step_number_of_total_number", {
            number: progress.number,
            total: progress.total,
          })}
        </p>
        {firstTime ? (
          <details className={`${styles.meta} ${look.steps}`}>
            <summary>{t("wizard.first_time.steps")}</summary>
            <ol aria-label={t("wizard.first_time.steps")}>
              {[...steps, undefined].map((s) => {
                const key = s?.key ?? REVIEW_STEP;
                const name = s === undefined ? t("wizard.first_time.summary") : nameOf(s);
                const here = key === position.step;
                return (
                  <li key={key} aria-current={here ? "step" : undefined}>
                    {here ? <strong>{t("wizard.first_time.current", { name })}</strong> : name}
                  </li>
                );
              })}
            </ol>
          </details>
        ) : null}
        {step === undefined ? (
          <Review
            {...props}
            steps={steps}
            answerText={answerOf}
            firstTime={firstTime}
            nameOf={nameOf}
            answers={answers}
            position={position}
            needed={needed}
            duplicates={duplicates}
            notDuplicate={notDuplicate}
            setNotDuplicate={setNotDuplicate}
            busy={busy}
            edit={(key) => {
              setReturnToReview(true);
              go(key);
            }}
            finish={(startNext, forApproval) => void finish(startNext, forApproval)}
            back={() => {
              const before = previousStep(steps, REVIEW_STEP);
              if (before !== undefined) go(before);
            }}
          />
        ) : (
          <form
            className={look.step}
            onSubmit={(event) => {
              event.preventDefault();
              forward(markNotSure(position, step.key, false));
            }}
          >
            <div className={look.question}>
              <h2 id={QUESTION_ID} className={styles.sectionTitle} tabIndex={-1}>
                {nameOf(step)}
                {step.required ? t("admin.wizard.wizard.required") : null}
              </h2>
              {plain !== undefined && step.fieldKey !== undefined ? (
                <p className={styles.meta}>
                  <small>{t("wizard.first_time.archival_name", { name: step.question })}</small>
                </p>
              ) : null}
              <p className={styles.meta}>
                {plain?.why ?? step.why}
                {step.standard === undefined
                  ? null
                  : ` ${t("admin.wizard.wizard.standard_asks_for_this", { standard: step.standard })}`}
              </p>
            </div>
            {plain === undefined ? null : (
              <details>
                <summary>{t("wizard.first_time.whats_this")}</summary>
                <p>{plain.explain}</p>
                {plain.example === "" ? null : (
                  <p>{t("wizard.first_time.example", { example: plain.example })}</p>
                )}
              </details>
            )}
            {firstTime && !step.required && step.key !== EXPERT_STEP ? (
              <p className={styles.meta}>{t("wizard.first_time.optional")}</p>
            ) : null}
            {position.notSure.includes(step.key) ? (
              <Note tone="blue">{t("admin.wizard.wizard.you_answered_not_sure_type_an")}</Note>
            ) : null}
            {step.key === EXPERT_STEP ? (
              <label className={look.tick}>
                <input
                  type="checkbox"
                  role="switch"
                  checked={showExpert}
                  onChange={(event) => {
                    setShowExpert(event.target.checked);
                  }}
                />
                <span>{t("wizard.first_time.expert_show")}</span>
              </label>
            ) : (
              // Each step's controls are its own: words typed and suggestions found
              // for one question never show at the next (S-2026).
              <Fragment key={step.key}>
                {props.renderStep(step, answers, setAnswers, mode)}
              </Fragment>
            )}
            <div className={`${styles.actions} ${look.next}`}>
              {previousStep(steps, step.key) === undefined ? null : (
                <Button
                  variant="secondary"
                  onPress={() => {
                    const before = previousStep(steps, step.key);
                    if (before !== undefined) go(before);
                  }}
                >
                  {t("admin.wizard.wizard.back")}
                </Button>
              )}
              {step.allowNotSure ? (
                <Button
                  variant="secondary"
                  onPress={() => {
                    forward(markNotSure(position, step.key, true));
                  }}
                >
                  {t("admin.wizard.wizard.not_sure")}
                </Button>
              ) : null}
              <Button variant="primary" type="submit">
                {returnToReview
                  ? t("admin.wizard.wizard.back_to_the_review")
                  : t("admin.wizard.wizard.next")}
              </Button>
            </div>
          </form>
        )}
      </section>
      <p>
        {tx("admin.wizard.wizard.your_answers_are_saved", {
          link: (
            <TextLink href={`/sites/${siteId}/wizards`}>
              {t("admin.wizard.wizard.unfinished_wizards")}
            </TextLink>
          ),
        })}
      </p>
      {keepProblem === undefined ? null : (
        <Note tone="amber" alert>
          {t("admin.wizard.wizard.your_answers_couldn_t_be_saved", { keepProblem })}
        </Note>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}

function Review<A>(
  props: WizardProps<A> & {
    readonly answers: A;
    readonly position: WizardPosition;
    readonly needed: readonly WizardStep[];
    readonly duplicates: readonly PossibleDuplicate[] | undefined;
    readonly notDuplicate: boolean;
    readonly setNotDuplicate: (value: boolean) => void;
    readonly busy: boolean;
    readonly edit: (key: string) => void;
    readonly finish: (startNext: boolean, forApproval?: boolean) => void;
    readonly back: () => void;
    /** The first-time path (S-543): the summary in plain words. */
    readonly firstTime: boolean;
    readonly nameOf: (step: WizardStep) => string;
  },
) {
  const { duplicates, needed } = props;
  const checking = props.checkDuplicates !== undefined && duplicates === undefined;
  const mustConfirm = duplicates !== undefined && duplicates.length > 0;
  const blocked =
    props.busy || checking || needed.length > 0 || (mustConfirm && !props.notDuplicate);
  return (
    <>
      <h2 id={QUESTION_ID} className={styles.sectionTitle} tabIndex={-1}>
        {props.firstTime
          ? t("wizard.first_time.summary")
          : t("admin.wizard.wizard.check_your_answers")}
      </h2>
      <p className={styles.meta}>
        {props.firstTime
          ? t("wizard.first_time.summary_lead")
          : t("admin.wizard.wizard.nothing_is_saved_as_a")}
      </p>
      <dl className={look.answers}>
        {props.steps.map((s) => {
          const shown = reviewAnswer(s, props.position, props.answerText(s, props.answers));
          return (
            <div key={s.key} className={styles.pair}>
              <dt>{props.nameOf(s)}</dt>
              <dd>
                {shown.kind === "answer"
                  ? shown.text
                  : shown.kind === "not_sure"
                    ? t("admin.wizard.wizard.not_sure")
                    : t("admin.wizard.wizard.not_answered")}{" "}
                <Button
                  variant="link"
                  aria-label={t("admin.wizard.wizard.edit_name_of", { nameOf: props.nameOf(s) })}
                  onPress={() => {
                    props.edit(s.key);
                  }}
                >
                  {t("admin.wizard.wizard.edit")}
                </Button>
              </dd>
            </div>
          );
        })}
      </dl>
      {needed.length === 0 ? null : (
        <Note tone="amber">
          {t("admin.wizard.wizard.still_needed_before_saving_needed_answer", {
            needed: needed.map((s) => props.nameOf(s)).join("; "),
            count: needed.length,
          })}
        </Note>
      )}
      {checking ? (
        <p role="status">{t("admin.wizard.wizard.checking_for_possible_duplicates")}</p>
      ) : null}
      {mustConfirm ? (
        <div role="alert">
          <Note tone="amber">
            {duplicates.length === 1
              ? t("admin.wizard.wizard.a_record_with_a_similar")
              : t("admin.wizard.wizard.records_with_similar_names_are")}
          </Note>
          <ul>
            {duplicates.map((d) => (
              <li key={d.id}>
                {d.href === undefined ? d.title : <TextLink href={d.href}>{d.title}</TextLink>}
              </li>
            ))}
          </ul>
          <label className={look.tick}>
            <input
              type="checkbox"
              checked={props.notDuplicate}
              onChange={(event) => {
                props.setNotDuplicate(event.target.checked);
              }}
            />
            <span>{t("admin.wizard.wizard.i_checked_this_is_not_the")}</span>
          </label>
        </div>
      ) : null}
      <div className={`${styles.actions} ${look.next}`}>
        <Button variant="secondary" onPress={props.back}>
          {t("admin.wizard.wizard.back")}
        </Button>
        <Button
          variant="primary"
          isDisabled={blocked}
          onPress={() => {
            props.finish(false);
          }}
        >
          {props.saveLabel ?? t("admin.wizard.wizard.save_as_a_draft_record")}
        </Button>
        {props.saveForApproval === undefined ? null : (
          <Button
            variant="secondary"
            isDisabled={blocked}
            onPress={() => {
              props.finish(false, true);
            }}
          >
            {props.approvalLabel ?? t("wizard.send_for_approval")}
          </Button>
        )}
        {props.nextLabel === undefined ? null : (
          <Button
            variant="secondary"
            isDisabled={blocked}
            onPress={() => {
              props.finish(true);
            }}
          >
            {props.nextLabel}
          </Button>
        )}
      </div>
    </>
  );
}
