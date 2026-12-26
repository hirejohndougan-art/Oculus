/**
 * An exhibit's card (S-1320; John, 2026-12-26): what people click to open the
 * exhibit, wherever a page shows it (the Exhibit Card element). Kept with the
 * exhibit's own words, so it is drafted and published with it, and made once
 * for every place it is shown.
 *
 * `card` `{ photos?, name?, text?, button?, style?, tone?, colors? }`, each
 * part left out for what Oculus would show anyway:
 *
 * - `photos`: up to `MAX_CARD_PHOTOS`, each a record's picture or one of the
 *   site's own, with what it shows and which part of it stays in view.
 *   None: the first picture on the exhibit's main page;
 * - `name`, `text`: the exhibit's title and summary; `button`: "See the exhibit";
 * - `style`: the words under the photo (`top`), beside it (`side`), or under
 *   it as a museum label (`label`). They are never over the photo, so they
 *   can be read whatever it shows;
 * - `tone`: a dark or a light ground for the words (`top` and `side`);
 * - `colors`: `site` for the site's colours and fonts, not the exhibit's own.
 */
import { isRecordId } from "./record-id.js";
import { isPlainObject, issue, type Issue } from "./issues.js";
import { checkPlainText } from "./site-menus.js";

export const MAX_CARD_PHOTOS = 6;
export const MAX_CARD_NAME = 100;
export const MAX_CARD_TEXT = 160;
export const MAX_CARD_BUTTON = 40;
const MAX_CARD_DESCRIPTION = 250;

export const CARD_STYLES = Object.freeze(["top", "side", "label"] as const);
export const CARD_TONES = Object.freeze(["dark", "light"] as const);
export const CARD_FOCUS = Object.freeze(["top", "middle", "bottom"] as const);

/** One picture of a card: a record's, or one of the site's own. */
export interface CardPhoto {
  readonly recordId?: string;
  readonly mediaId?: string;
  /** For people who can't see it. */
  readonly description?: string;
  /** What stays in view when it is cut to the card's shape; left out, `middle`. */
  readonly focus?: (typeof CARD_FOCUS)[number];
}

export interface ExhibitCard {
  readonly photos?: readonly CardPhoto[];
  readonly name?: string;
  readonly text?: string;
  readonly button?: string;
  /** Left out: `top`. */
  readonly style?: (typeof CARD_STYLES)[number];
  /** Left out: `dark`. */
  readonly tone?: (typeof CARD_TONES)[number];
  /** Left out: the exhibit's own. */
  readonly colors?: "site";
}

type Path = readonly (string | number)[];

function unknownKeys(
  value: Readonly<Record<string, unknown>>,
  known: readonly string[],
  path: Path,
  issues: Issue[],
): void {
  for (const key of Object.keys(value)) {
    if (!known.includes(key))
      issues.push(issue([...path, key.slice(0, 40)], "unknown_key", "A card has no such part."));
  }
}

function oneOf<T extends string>(
  value: unknown,
  choices: readonly T[],
  path: Path,
  issues: Issue[],
): T | undefined {
  if (value === undefined) return undefined;
  const found = choices.find((one) => one === value);
  if (found === undefined)
    issues.push(issue(path, "invalid_choice", `Choose one of: ${choices.join(", ")}.`));
  return found;
}

function checkPhoto(value: unknown, path: Path, issues: Issue[]): CardPhoto | undefined {
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "A card's photo is { recordId } or { mediaId }."));
    return undefined;
  }
  const before = issues.length;
  unknownKeys(value, ["recordId", "mediaId", "description", "focus"], path, issues);
  const { recordId, mediaId } = value;
  const id = recordId ?? mediaId;
  if (!isRecordId(id) || (recordId !== undefined && mediaId !== undefined)) {
    issues.push(
      issue(path, "invalid_photo", "Choose a record's picture or one of the site's own."),
    );
  }
  const description =
    value.description === undefined
      ? undefined
      : checkPlainText(
          value.description,
          MAX_CARD_DESCRIPTION,
          [...path, "description"],
          issues,
          "What the photo shows",
        );
  const focus = oneOf(value.focus, CARD_FOCUS, [...path, "focus"], issues);
  if (issues.length > before || !isRecordId(id)) return undefined;
  return Object.freeze({
    ...(recordId === undefined ? { mediaId: id } : { recordId: id }),
    ...(description === undefined ? {} : { description }),
    ...(focus === undefined ? {} : { focus }),
  });
}

/** An exhibit's card, checked (untrusted); undefined when it is refused or changes nothing. */
export function checkExhibitCard(
  value: unknown,
  path: Path,
  issues: Issue[],
): ExhibitCard | undefined {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) {
    issues.push(issue(path, "not_an_object", "An exhibit's card is { photos?, name?, text? … }."));
    return undefined;
  }
  const before = issues.length;
  unknownKeys(value, ["photos", "name", "text", "button", "style", "tone", "colors"], path, issues);
  const words = (key: "name" | "text" | "button", most: number, what: string) =>
    value[key] === undefined
      ? undefined
      : checkPlainText(value[key], most, [...path, key], issues, what);
  const name = words("name", MAX_CARD_NAME, "The card's name");
  const text = words("text", MAX_CARD_TEXT, "The card's text");
  const button = words("button", MAX_CARD_BUTTON, "The card's link words");
  const photos: CardPhoto[] = [];
  if (value.photos !== undefined) {
    if (!Array.isArray(value.photos)) {
      issues.push(issue([...path, "photos"], "not_a_list", "A card's photos are a list."));
    } else if (value.photos.length > MAX_CARD_PHOTOS) {
      issues.push(
        issue(
          [...path, "photos"],
          "too_many",
          `A card has at most ${String(MAX_CARD_PHOTOS)} photos.`,
        ),
      );
    } else {
      value.photos.forEach((one: unknown, i) => {
        const photo = checkPhoto(one, [...path, "photos", i], issues);
        if (photo !== undefined) photos.push(photo);
      });
    }
  }
  const style = oneOf(value.style, CARD_STYLES, [...path, "style"], issues);
  const tone = oneOf(value.tone, CARD_TONES, [...path, "tone"], issues);
  const colors = oneOf(value.colors, ["site"] as const, [...path, "colors"], issues);
  if (issues.length > before) return undefined;
  const card: ExhibitCard = {
    ...(photos.length === 0 ? {} : { photos: Object.freeze(photos) }),
    ...(name === undefined ? {} : { name }),
    ...(text === undefined ? {} : { text }),
    ...(button === undefined ? {} : { button }),
    ...(style === undefined ? {} : { style }),
    ...(tone === undefined ? {} : { tone }),
    ...(colors === undefined ? {} : { colors }),
  };
  return Object.keys(card).length === 0 ? undefined : Object.freeze(card);
}

/** The site's own images and the records whose pictures a card shows. */
export function cardPictures(card: ExhibitCard | undefined): {
  readonly mediaIds: readonly string[];
  readonly recordIds: readonly string[];
} {
  const photos = card?.photos ?? [];
  return {
    mediaIds: photos.flatMap((p) => p.mediaId ?? []),
    recordIds: photos.flatMap((p) => p.recordId ?? []),
  };
}
