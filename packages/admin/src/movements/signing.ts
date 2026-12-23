/**
 * Terms, signatures and returns due in the admin (S-631, D-712): the shapes
 * the server sends, and a drawn signature as a path made from its numbers
 * alone. No words here: the screens take theirs from the catalog.
 */

/** The drawing's box: the online deed form's (D-150). */
export const PAD = Object.freeze({
  width: 1000,
  height: 300,
  maxStrokes: 64,
  maxStrokePoints: 2_000,
  maxPoints: 10_000,
});

export type Strokes = readonly (readonly number[])[];
export type Signature =
  | {
      readonly kind: "drawn";
      readonly width: number;
      readonly height: number;
      readonly strokes: Strokes;
    }
  | { readonly kind: "typed"; readonly name: string };

export interface Signatures {
  readonly signatures: readonly {
    readonly id: string;
    readonly signerName: string;
    readonly signature: Signature;
    readonly terms: string;
    readonly signedAt: string;
    readonly takenBy: string;
    readonly current: boolean;
  }[];
  readonly version: number;
  readonly terms: { readonly text: string; readonly version: number } | null;
  readonly maySign: boolean;
}

export interface ReturnDue {
  readonly kind: "intake" | "exit";
  readonly id: string;
  readonly siteId: string;
  readonly number: string;
  readonly party: string;
  readonly things: string;
  readonly returnBy: string;
  readonly state: "overdue" | "soon";
  readonly mayEdit: boolean;
  readonly remindedAt: string | null;
}

export const RETURNS_KEY = ["returns-due"] as const;
export const signaturesKey = (kind: "intake" | "exit", id: string) =>
  ["movements", kind, id, "signatures"] as const;

/** SVG path data for strokes of `[x, y, x, y, …]`: numbers only. */
export function pathOf(strokes: Strokes): string {
  return strokes
    .map((stroke) => {
      const parts: string[] = [];
      for (let i = 0; i + 1 < stroke.length; i += 2) {
        parts.push(
          `${i === 0 ? "M" : "L"}${String(Math.trunc(Number(stroke[i])))} ${String(Math.trunc(Number(stroke[i + 1])))}`,
        );
      }
      return parts.join(" ");
    })
    .join(" ");
}

/** The strokes worth keeping: a tap of one point isn't one. */
export function drawnSignature(strokes: Strokes): Signature | undefined {
  const kept = strokes.filter((s) => s.length >= 4);
  return kept.length === 0
    ? undefined
    : { kind: "drawn", width: PAD.width, height: PAD.height, strokes: kept };
}
