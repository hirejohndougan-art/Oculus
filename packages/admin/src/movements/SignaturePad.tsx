/**
 * Where someone signs in front of staff (S-631): a box to draw in with a
 * finger, a pen or a mouse, or their typed name, as the online deed form
 * offers both (D-147). What is drawn is kept as points, never as a picture.
 */
import { useRef, useState, type PointerEvent } from "react";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import { PAD, drawnSignature, pathOf, type Signature, type Strokes } from "./signing";

const BOX = {
  display: "block",
  width: "100%",
  maxWidth: 640,
  background: "#ffffff",
  border: "1px solid var(--border)",
  borderRadius: 8,
} as const;

/** A drawn signature, from its numbers alone. */
function Drawing(props: { readonly strokes: Strokes }) {
  return (
    <path
      d={pathOf(props.strokes)}
      fill="none"
      stroke="#111111"
      strokeWidth={4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

export function SignatureImage(props: { readonly signature: Signature; readonly name: string }) {
  const { signature } = props;
  if (signature.kind === "typed") {
    return <p>{t("signing.typed", { name: signature.name })}</p>;
  }
  return (
    <svg
      viewBox={`0 0 ${String(signature.width)} ${String(signature.height)}`}
      role="img"
      aria-label={t("signing.image", { name: props.name })}
      style={{ ...BOX, maxWidth: 320 }}
    >
      <Drawing strokes={signature.strokes} />
    </svg>
  );
}

export function SignaturePad(props: {
  readonly onChange: (signature: Signature | undefined) => void;
}) {
  const [typing, setTyping] = useState(false);
  const [name, setName] = useState("");
  const [strokes, setStrokes] = useState<Strokes>([]);
  // The one finger, pen or mouse that is drawing: a second finger or a palm
  // resting on the box draws nothing (S-1983).
  const drawing = useRef<number>(undefined);

  function at(event: PointerEvent<SVGSVGElement>): [number, number] {
    const r = event.currentTarget.getBoundingClientRect();
    const on = (value: number, start: number, size: number, max: number) =>
      size <= 0 ? 0 : Math.max(0, Math.min(max, Math.round(((value - start) / size) * max)));
    return [
      on(event.clientX, r.left, r.width, PAD.width),
      on(event.clientY, r.top, r.height, PAD.height),
    ];
  }
  const points = strokes.reduce((sum, s) => sum + s.length / 2, 0);
  function change(next: Strokes) {
    setStrokes(next);
    props.onChange(drawnSignature(next));
  }

  if (typing) {
    return (
      <div>
        <TextInput
          label={t("signing.type_name")}
          value={name}
          onChange={(value) => {
            setName(value);
            props.onChange(value.trim() === "" ? undefined : { kind: "typed", name: value.trim() });
          }}
          maxLength={200}
        />
        <Button
          variant="link"
          onPress={() => {
            setTyping(false);
            props.onChange(drawnSignature(strokes));
          }}
        >
          {t("signing.draw_instead")}
        </Button>
      </div>
    );
  }
  return (
    <div>
      <p className={styles.meta}>{t("signing.draw")}</p>
      <svg
        viewBox={`0 0 ${String(PAD.width)} ${String(PAD.height)}`}
        role="img"
        aria-label={t("signing.pad")}
        style={{ ...BOX, touchAction: "none", cursor: "crosshair" }}
        onPointerDown={(event) => {
          if (drawing.current !== undefined || event.button !== 0) return;
          if (strokes.length >= PAD.maxStrokes || points >= PAD.maxPoints) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          drawing.current = event.pointerId;
          change([...strokes, at(event)]);
        }}
        onPointerMove={(event) => {
          const last = strokes.at(-1);
          if (drawing.current !== event.pointerId || last === undefined) return;
          if (points >= PAD.maxPoints || last.length / 2 >= PAD.maxStrokePoints) return;
          const [x, y] = at(event);
          if (last.at(-2) === x && last.at(-1) === y) return;
          change([...strokes.slice(0, -1), [...last, x, y]]);
        }}
        onPointerUp={(event) => {
          if (drawing.current === event.pointerId) drawing.current = undefined;
        }}
        onPointerCancel={(event) => {
          if (drawing.current === event.pointerId) drawing.current = undefined;
        }}
      >
        <Drawing strokes={strokes} />
      </svg>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={strokes.length === 0}
          onPress={() => {
            change([]);
          }}
        >
          {t("signing.clear")}
        </Button>
        <Button
          variant="link"
          onPress={() => {
            setTyping(true);
            props.onChange(name.trim() === "" ? undefined : { kind: "typed", name: name.trim() });
          }}
        >
          {t("signing.type_instead")}
        </Button>
      </div>
    </div>
  );
}
