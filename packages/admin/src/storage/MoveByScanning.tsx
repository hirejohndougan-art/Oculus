/**
 * Move an item or a box by scanning (T-145d): scan (or type) the barcode of
 * a box, or the ID number of an item, then the barcode of where it goes, and
 * confirm. Nothing here has rights of its own: an item moves through
 * POST /api/storage/moves and a box by changing its parent place
 * (PUT /api/storage/locations/:id), so the server's storage rules and the
 * person's permission checks decide, and their words are shown as given.
 */
import { useRef, useState } from "react";
import { api, ApiError, serverWords } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { AreaWizards } from "../wizard/AreaWizards";
import type { ListedRecord } from "../records/model";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { findBarcode, saveLocation, type StorageLocation } from "./queries";

type Thing =
  | { readonly kind: "box"; readonly location: StorageLocation; readonly version: number }
  | { readonly kind: "item"; readonly recordId: string; readonly title: string };

interface Choice {
  readonly recordId: string;
  readonly title: string;
}

/** Today as `YYYY-MM-DD` in the person's own time zone. */
export function localDay(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${String(now.getFullYear())}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;

export function MoveByScanning(props: { readonly siteId: string }) {
  const [thing, setThing] = useState<Thing | null>(null);
  const [choices, setChoices] = useState<readonly Choice[]>([]);
  const [target, setTarget] = useState<{ location: StorageLocation; label: string } | null>(null);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLDivElement>(null);

  const nameOf = (x: Thing) => (x.kind === "box" ? x.location.name : x.title);

  async function guard(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(serverWords(error));
    } finally {
      setBusy(false);
      // A code that found nothing is still in the box: selected, so the next
      // scan takes its place and isn't written after it (S-1736).
      const box = field.current?.querySelector("input");
      box?.focus();
      box?.select();
    }
  }

  const scan = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    const text = code.trim();
    if (text === "") return;
    void guard(async () => {
      // What an earlier code matched is no longer what is asked about.
      setChoices([]);
      if (thing === null) {
        try {
          const box = await findBarcode(text, props.siteId);
          setThing({ kind: "box", location: box.location, version: box.version });
          setCode("");
          return;
        } catch (error) {
          if (!isNotFound(error)) throw error;
        }
        const query = new URLSearchParams({ q: text, limit: "5" });
        const reply = await api<{ records: ListedRecord[] }>(`/api/records?${query.toString()}`, {
          site: props.siteId,
        });
        const found = reply.records.map((r) => ({ recordId: r.recordId, title: r.title }));
        if (found.length === 0) {
          setProblem(t("scan_move.nothing_found", { code: text }));
        } else if (found.length === 1 && found[0] !== undefined) {
          setThing({ kind: "item", ...found[0] });
          setCode("");
        } else {
          setChoices(found);
        }
        return;
      }
      try {
        const place = await findBarcode(text, props.siteId);
        setTarget({ location: place.location, label: place.label });
        setCode("");
      } catch (error) {
        if (!isNotFound(error)) throw error;
        setProblem(t("scan_move.no_such_place", { code: text }));
      }
    });
  };

  const reset = () => {
    setThing(null);
    setTarget(null);
    setChoices([]);
    setCode("");
    setProblem(null);
  };

  const move = () => {
    if (thing === null || target === null) return;
    void guard(async () => {
      if (thing.kind === "box") {
        const { id, ...fields } = thing.location;
        await saveLocation(
          id,
          { ...fields, parentId: target.location.id },
          thing.version,
          props.siteId,
        );
      } else {
        await api("/api/storage/moves", {
          method: "POST",
          body: {
            move: {
              recordId: thing.recordId,
              locationId: target.location.id,
              movedOn: localDay(),
              reason: "rehousing",
            },
          },
        });
      }
      setDone((d) => [t("scan_move.moved", { what: nameOf(thing), to: target.label }), ...d]);
      reset();
    });
  };

  return (
    <>
      <p>{t("scan_move.help")}</p>
      <AreaWizards home="moves" siteId={props.siteId} />
      {thing === null ? null : (
        <p role="status">{t("scan_move.chosen", { what: nameOf(thing) })}</p>
      )}
      {target === null ? null : (
        <p role="status">{t("scan_move.destination", { to: target.label })}</p>
      )}
      {thing !== null && target !== null ? (
        <div className={styles.actions}>
          <Button variant="primary" onPress={move} isDisabled={busy}>
            {t("scan_move.confirm", { what: nameOf(thing), to: target.label })}
          </Button>
          <Button variant="secondary" onPress={reset} isDisabled={busy}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : (
        <form onSubmit={scan} aria-label={t("scan_move.form")}>
          <div ref={field}>
            <TextInput
              label={thing === null ? t("scan_move.scan_what") : t("scan_move.scan_where")}
              value={code}
              onChange={setCode}
              maxLength={64}
              name="scan"
            />
          </div>
          <div className={styles.actions}>
            <Button type="submit" variant="primary" isDisabled={busy || code.trim() === ""}>
              {t("scan_move.next")}
            </Button>
            {thing === null ? null : (
              <Button variant="secondary" onPress={reset} isDisabled={busy}>
                {t("common.cancel")}
              </Button>
            )}
          </div>
        </form>
      )}
      {choices.length === 0 || thing !== null ? null : (
        <ul aria-label={t("scan_move.choices")}>
          {choices.map((c) => (
            <li key={c.recordId}>
              <Button
                variant="secondary"
                onPress={() => {
                  setThing({ kind: "item", ...c });
                  setChoices([]);
                  setCode("");
                }}
              >
                {c.title}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {done.length === 0 ? null : (
        <ul aria-label={t("scan_move.done")}>
          {done.map((line, i) => (
            <li key={`${String(i)}-${line}`}>{line}</li>
          ))}
        </ul>
      )}
    </>
  );
}

export default MoveByScanning;
