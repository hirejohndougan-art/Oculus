/**
 * The sign-in screens' pictures from the collection (T-124k2, D-409): when
 * a system manager has chosen some, they fill the screen behind the card in
 * turn, each with its credit line; with none (or when they can't be read,
 * or every one fails to load) the falling icons stay, as before. The list
 * is `GET /api/sign-in-pictures`, answered to anyone with only what the
 * public may see. With reduced motion the first picture stays, unchanged.
 *
 * Pictures are asked for one at a time (S-421b, D-763): the first, then the
 * next once the one before it is there and it is nearly its turn. A shared
 * host starts Oculus afresh for every request, so asking for all twelve at
 * once made it start twelve times while the person was signing in.
 */
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { FallingIcons } from "../icons/FallingIcons";
import styles from "./SignInPictures.module.css";

interface Picture {
  readonly url: string;
  readonly credit: string;
}

/** How long each picture shows before the next. */
export const PICTURE_SECONDS = 9;

/** Only the server's own picture addresses are used. */
const PICTURE_URL = /^\/api\/sign-in-pictures\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/;

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function SignInPictures() {
  const [pictures, setPictures] = useState<readonly Picture[]>([]);
  const [shown, setShown] = useState(0);
  /** The pictures that have come, by address. */
  const [here, setHere] = useState<ReadonlySet<string>>(new Set());
  const now = useRef({ pictures, here });
  useEffect(() => {
    now.current = { pictures, here };
  }, [pictures, here]);

  useEffect(() => {
    let live = true;
    api<{ pictures?: unknown }>("/api/sign-in-pictures")
      .then((answer) => {
        if (!live || !Array.isArray(answer.pictures)) return;
        setPictures(
          (answer.pictures as unknown[]).flatMap((p): Picture[] => {
            const { url, credit } = (p ?? {}) as { url?: unknown; credit?: unknown };
            return typeof url === "string" && PICTURE_URL.test(url) && typeof credit === "string"
              ? [{ url, credit }]
              : [];
          }),
        );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (pictures.length < 2 || reducedMotion()) return undefined;
    const timer = window.setInterval(() => {
      setShown((n) => {
        const next = (n + 1) % now.current.pictures.length;
        // One that isn't here yet waits for another turn, so the screen is never blank.
        const url = now.current.pictures[next]?.url;
        return url !== undefined && now.current.here.has(url) ? next : n;
      });
    }, PICTURE_SECONDS * 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [pictures.length]);

  if (pictures.length === 0) return <FallingIcons />;
  const current = pictures[shown % pictures.length];
  const mayAsk = (n: number): boolean => {
    if (n === 0 || here.has(pictures[n]?.url ?? "")) return true;
    return !reducedMotion() && n <= shown + 1 && here.has(pictures[n - 1]?.url ?? "");
  };
  return (
    <div className={styles.pictures} data-testid="sign-in-pictures">
      {pictures.map((picture, n) =>
        mayAsk(n) ? (
          <img
            key={picture.url}
            className={n === shown % pictures.length ? styles.shown : styles.waiting}
            src={picture.url}
            alt=""
            onLoad={() => {
              setHere((all) => new Set([...all, picture.url]));
            }}
            // A picture that won't load is dropped; with none left, the icons.
            onError={() => {
              setPictures((all) => all.filter((p) => p.url !== picture.url));
              setShown(0);
            }}
          />
        ) : null,
      )}
      {current === undefined ? null : <p className={styles.credit}>{current.credit}</p>}
    </div>
  );
}
