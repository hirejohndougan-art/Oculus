/**
 * The sign-in screens' pictures from the collection (T-124k2, D-409): when
 * a system manager has chosen some, they fill the screen behind the card in
 * turn, each with its credit line; with none (or when they can't be read,
 * or every one fails to load) the falling icons stay, as before. The list
 * is `GET /api/sign-in-pictures`, answered to anyone with only what the
 * public may see. With reduced motion the first picture stays, unchanged.
 */
import { useEffect, useState } from "react";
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
      setShown((n) => (n + 1) % pictures.length);
    }, PICTURE_SECONDS * 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [pictures.length]);

  if (pictures.length === 0) return <FallingIcons />;
  const current = pictures[shown % pictures.length];
  return (
    <div className={styles.pictures} data-testid="sign-in-pictures">
      {pictures.map((picture, n) => (
        <img
          key={picture.url}
          className={n === shown % pictures.length ? styles.shown : styles.waiting}
          src={picture.url}
          alt=""
          // A picture that won't load is dropped; with none left, the icons.
          onError={() => {
            setPictures((all) => all.filter((p) => p.url !== picture.url));
            setShown(0);
          }}
        />
      ))}
      {current === undefined ? null : <p className={styles.credit}>{current.credit}</p>}
    </div>
  );
}
