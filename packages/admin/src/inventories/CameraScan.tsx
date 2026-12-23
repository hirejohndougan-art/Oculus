/**
 * Scanning a barcode or QR code with the phone's camera (S-624), where the
 * browser reads them itself (`BarcodeDetector`: Chrome on Android, and some
 * others) and lets this page use a camera. Elsewhere nothing is shown but,
 * on a touch screen, a line saying why. The camera is on only while the
 * person has it open: it is turned off when they stop, leave the screen or
 * put the browser in the background. No picture is kept or sent; only the
 * code's text goes to `onCode`, as if it had been typed.
 */
import { useEffect, useRef, useState } from "react";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import own from "./CameraScan.module.css";

/** The part of the browser's detector used here (not in TypeScript's own types yet). */
interface Detector {
  detect(source: HTMLVideoElement): Promise<readonly { readonly rawValue: string }[]>;
}
type DetectorClass = new (options?: { formats?: readonly string[] }) => Detector;

/** How often a picture is looked at, and how long the same code is left alone after it is read. */
const LOOK_MS = 250;
const SAME_CODE_MS = 3_000;

function detectorClass(): DetectorClass | undefined {
  const found = (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
  return typeof found === "function" ? (found as DetectorClass) : undefined;
}

/** Whether this browser can scan with a camera here. */
export function cameraScanOffered(): boolean {
  const devices = (navigator as { mediaDevices?: Partial<MediaDevices> }).mediaDevices;
  return detectorClass() !== undefined && typeof devices?.getUserMedia === "function";
}

function Camera(props: {
  /** Handles a code; the next one is read once it is done. */
  readonly onCode: (code: string) => Promise<void>;
  readonly onStop: (problem?: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  // The latest handlers, so the camera isn't started again when the screen draws again.
  const handlers = useRef(props);
  useEffect(() => {
    handlers.current = props;
  });

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const last = { code: "", at: 0 };
    const stop = (problem?: string) => {
      if (stopped) return;
      handlers.current.onStop(problem);
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") stop();
    };

    async function look(detector: Detector) {
      const picture = video.current;
      if (stopped || picture === null) return;
      try {
        const [found] = await detector.detect(picture);
        const code = found?.rawValue.trim() ?? "";
        const now = Date.now();
        // The same code held in front of the camera is read once.
        const same = code === last.code && now - last.at < SAME_CODE_MS;
        if (code !== "") last.at = now;
        if (code !== "" && !same) {
          last.code = code;
          // A short buzz, where the phone has one, so nobody has to look.
          (navigator as { vibrate?: (ms: number) => boolean }).vibrate?.(60);
          await handlers.current.onCode(code);
          last.at = Date.now();
        }
      } catch {
        // A picture that can't be read yet (the camera is starting): the next one may be.
      }
      timer = setTimeout(() => void look(detector), LOOK_MS);
    }

    async function start() {
      const Made = detectorClass();
      if (Made === undefined) return;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "environment" },
        });
      } catch {
        stop(t("inventory.camera_refused"));
        return;
      }
      if (stopped || video.current === null) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      video.current.srcObject = stream;
      try {
        await video.current.play();
      } catch {
        // Playing was interrupted (the screen closed); looking goes on only while it is open.
      }
      void look(new Made());
    }

    void start();
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hidden);
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
  }, []);

  return (
    <>
      <video
        ref={video}
        className={own.picture}
        aria-label={t("inventory.camera_picture")}
        muted
        playsInline
      />
      <p className={styles.meta}>{t("inventory.camera_help")}</p>
      <Button
        variant="secondary"
        onPress={() => {
          props.onStop();
        }}
      >
        {t("inventory.camera_stop")}
      </Button>
    </>
  );
}

export function CameraScan(props: {
  readonly onCode: (code: string) => Promise<void>;
  /** Why it can't be used yet (no place chosen), instead of the button's action. */
  readonly isDisabled?: boolean;
}) {
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState<string>();
  if (!cameraScanOffered()) {
    return navigator.maxTouchPoints > 0 ? (
      <p className={styles.meta}>{t("inventory.camera_none")}</p>
    ) : null;
  }
  return (
    <div>
      {on ? (
        <Camera
          onCode={props.onCode}
          onStop={(why) => {
            setOn(false);
            setProblem(why);
          }}
        />
      ) : (
        <Button
          variant="primary"
          isDisabled={props.isDisabled ?? false}
          onPress={() => {
            setProblem(undefined);
            setOn(true);
          }}
        >
          {t("inventory.camera_start")}
        </Button>
      )}
      <div aria-live="polite">
        {problem === undefined ? null : <Note tone="amber">{problem}</Note>}
      </div>
    </div>
  );
}
