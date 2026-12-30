/**
 * One page of handwriting to compare with its picture (T-217, D-1475): each
 * line the machine read, under the piece of the picture it was read from, for
 * a person to correct. Approving makes it the page's text, as a person's;
 * until then nobody but staff on these screens sees a word of it. A line can
 * be added where the machine missed one, and one emptied is left out.
 * Corrections can be kept and gone on with later. One already checked is only
 * shown. Loaded when opened.
 */
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import { ConfirmPanel, TextInput } from "../records/controls";
import records from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import { Problems } from "../settings/Settings";
import { AskBeforeLeaving } from "../sitedesign/AskBeforeLeaving";
import styles from "./Handwriting.module.css";
import {
  ofHundred,
  stripOf,
  titleOf,
  type Box,
  type Corrected,
  type Draft,
  type PageView,
} from "./handwritingModel";

/** Under this, the machine wasn't sure of a line. */
const UNSURE = 75;
/** How tall a line of the picture is shown, in pixels. */
const STRIP_HEIGHT = 72;

/** The page's picture, once it has come. */
function usePicture(src: string): { readonly image?: HTMLImageElement; readonly failed: boolean } {
  const [state, setState] = useState<{ image?: HTMLImageElement; failed: boolean }>({
    failed: false,
  });
  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      setState({ image, failed: false });
    };
    image.onerror = () => {
      setState({ failed: true });
    };
    image.src = src;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [src]);
  return state;
}

/** One line's piece of the picture. */
function Strip(props: {
  readonly image: HTMLImageElement | undefined;
  readonly box: Box;
  readonly width: number;
  readonly height: number;
  readonly label: string;
}) {
  const { image, width, height, label } = props;
  const [x, y, w, h] = stripOf(props.box, width, height);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const on = canvas.current;
    if (on === null || image === undefined) return;
    // The picture may have come in another size than the boxes were read in.
    const scale = image.naturalWidth / width;
    on.width = Math.max(1, Math.round(w * scale));
    on.height = Math.max(1, Math.round(h * scale));
    on.getContext("2d")?.drawImage(
      image,
      x * scale,
      y * scale,
      w * scale,
      h * scale,
      0,
      0,
      on.width,
      on.height,
    );
  }, [image, width, x, y, w, h]);
  return (
    // Wider than a phone's screen, so it can be moved along, by keyboard too.
    <div className={styles.strip} role="group" aria-label={label} tabIndex={0}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        style={{ height: STRIP_HEIGHT, width: Math.round((w * STRIP_HEIGHT) / h) }}
      />
    </div>
  );
}

interface Row extends Corrected {
  readonly key: string;
}

const rowsOf = (page: Draft): Row[] =>
  (page.corrected ?? (page.lines ?? []).map((line, from) => ({ from, text: line.text }))).map(
    (line, n) => ({ ...line, key: String(n) }),
  );

export function HandwritingPage() {
  const { siteId = "", pageId = "" } = useParams();
  const path = `/api/sites/${encodeURIComponent(siteId)}/handwriting/${encodeURIComponent(pageId)}`;
  const key = ["site", siteId, "handwriting-page", pageId];
  const found = useQuery({
    queryKey: key,
    queryFn: () => api<PageView>(path),
    retry: false,
    // Never under someone's hands: a save says when another person changed it.
    refetchOnWindowFocus: false,
    refetchOnMount: "always",
    gcTime: 0,
  });
  const back = (
    <p>
      <Link to={`/sites/${siteId}/transcriptions/handwriting`}>{t("handwriting.title")}</Link>
    </p>
  );
  if (found.data === undefined) {
    return (
      <>
        {back}
        {found.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {found.error instanceof ApiError && found.error.status === 404
              ? t("handwriting.no_page")
              : problemText(found.error)}
          </Note>
        )}
      </>
    );
  }
  return (
    <>
      {back}
      <Compare
        key={found.data.page.id}
        siteId={siteId}
        path={path}
        queryKey={key}
        view={found.data}
      />
    </>
  );
}

function Compare(props: {
  readonly siteId: string;
  readonly path: string;
  readonly queryKey: readonly string[];
  readonly view: PageView;
}) {
  const { siteId, path, view } = props;
  const { page, current, canPublish } = view;
  const queries = useQueryClient();
  const navigate = useNavigate();
  const { width = 1, height = 1, lines = [] } = page;
  const checking = page.state === "draft";
  const [rows, setRows] = useState<readonly Row[]>(() => rowsOf(page));
  const [shown, setShown] = useState(current?.public ?? false);
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [version, setVersion] = useState(page.version);
  const picture = usePicture(`${path}/picture`);
  const sent = () => rows.map(({ from, text }) => ({ from, text }));
  const done = async (to: string) => {
    await queries.invalidateQueries({ queryKey: ["site", siteId, "handwriting"] });
    void navigate(to);
  };
  const list = `/sites/${siteId}/transcriptions/handwriting`;
  // What is typed is asked about before it is left behind (S-2047).
  const now = JSON.stringify(sent());
  const [saved, setSaved] = useState(now);
  const keep = useMutation({
    mutationFn: (lines: readonly Corrected[]) =>
      api<PageView>(`${path}/lines`, {
        method: "PUT",
        body: { lines, expectedVersion: version },
      }),
    onSuccess: (data, lines) => {
      setSaved(JSON.stringify(lines));
      setVersion(data.page.version);
      queries.setQueryData(props.queryKey, data);
    },
  });
  const approve = useMutation({
    mutationFn: () =>
      api<PageView>(`${path}/approve`, {
        method: "POST",
        body: { lines: sent(), public: shown, expectedVersion: version },
      }),
    onSuccess: (data) => {
      queries.setQueryData(props.queryKey, data);
    },
  });
  const reject = useMutation({
    mutationFn: () =>
      api<PageView>(`${path}/reject`, {
        method: "POST",
        body: { note, expectedVersion: version },
      }),
    onSuccess: () => done(list),
  });
  const unsaved =
    checking && now !== saved && !approve.isPending && !reject.isPending && !reject.isSuccess;
  const busy = keep.isPending || approve.isPending || reject.isPending;
  const change = (at: number, text: string) => {
    setRows((now) => now.map((row, n) => (n === at ? { ...row, text } : row)));
  };
  const addAfter = (at: number) => {
    setRows((now) => [
      ...now.slice(0, at + 1),
      { key: `new-${String(Date.now())}`, from: null, text: "" },
      ...now.slice(at + 1),
    ]);
  };
  return (
    <>
      <AskBeforeLeaving unsaved={unsaved} />
      <h1 className={records.pageTitle}>{titleOf(page)}</h1>
      <p className={records.lead}>
        {checking
          ? t("handwriting.compare_lead", { engine: page.engine ?? "" })
          : t(`handwriting.was_${page.state}`)}
      </p>
      {page.errors === null ? null : (
        <Note tone="green">
          {t("handwriting.result", {
            letters: ofHundred(page.errors.wrongCharacters, page.errors.characters),
            words: ofHundred(page.errors.wrongWords, page.errors.words),
          })}
        </Note>
      )}
      {picture.failed ? (
        <Note tone="amber" alert>
          {t("handwriting.no_picture")}
        </Note>
      ) : null}
      <details className={records.panel}>
        <summary>{t("handwriting.whole")}</summary>
        {picture.image === undefined ? null : (
          <img src={`${path}/picture`} className={styles.whole} alt={t("handwriting.whole_alt")} />
        )}
      </details>
      <section className={records.panel} aria-labelledby="handwriting-lines">
        <h2 id="handwriting-lines" className={records.sectionTitle}>
          {t("handwriting.lines")}
        </h2>
        <ol className={styles.lines}>
          {rows.map((row, n) => {
            const line = row.from === null ? undefined : lines[row.from];
            const label = t("handwriting.line", { line: n + 1 });
            return (
              <li key={row.key}>
                {line === undefined ? null : (
                  <Strip
                    image={picture.image}
                    box={line.box}
                    width={width}
                    height={height}
                    label={t("handwriting.line_picture", { line: n + 1 })}
                  />
                )}
                {checking ? (
                  <>
                    <TextInput
                      label={label}
                      value={row.text}
                      maxLength={1000}
                      autoFocus={row.key.startsWith("new-")}
                      help={
                        line?.sure !== undefined && line.sure < UNSURE
                          ? t("handwriting.unsure")
                          : undefined
                      }
                      onChange={(text) => {
                        change(n, text);
                      }}
                    />
                    <Button
                      variant="link"
                      aria-label={t("handwriting.add_line_after", { line: n + 1 })}
                      onPress={() => {
                        addAfter(n);
                      }}
                    >
                      {t("handwriting.add_line")}
                    </Button>
                  </>
                ) : (
                  <p>{row.text}</p>
                )}
              </li>
            );
          })}
        </ol>
      </section>
      {checking ? (
        <section className={records.panel} aria-labelledby="handwriting-decide">
          <h2 id="handwriting-decide" className={records.sectionTitle}>
            {t("handwriting.decide")}
          </h2>
          {current === null ? null : <Note tone="amber">{t("handwriting.replaces")}</Note>}
          {canPublish ? (
            <label className={settings.check}>
              <input
                type="checkbox"
                checked={shown}
                onChange={(event) => {
                  setShown(event.currentTarget.checked);
                }}
              />
              <span>{t("handwriting.show_public")}</span>
            </label>
          ) : (
            <p className={records.meta}>{t("handwriting.staff_only")}</p>
          )}
          <Problems error={approve.error ?? keep.error} />
          <div role="status">
            {keep.isSuccess && !unsaved ? <Note tone="green">{t("handwriting.kept")}</Note> : null}
          </div>
          <div className={records.actions}>
            <Button
              isDisabled={busy}
              onPress={() => {
                approve.mutate();
              }}
            >
              {t("handwriting.approve")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                keep.mutate(sent());
              }}
            >
              {t("handwriting.keep")}
            </Button>
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setAsking(true);
              }}
            >
              {t("handwriting.reject")}
            </Button>
          </div>
          <ConfirmPanel
            isOpen={asking}
            title={t("handwriting.reject_title")}
            confirmLabel={t("handwriting.reject")}
            danger
            busy={reject.isPending}
            onConfirm={() => {
              reject.mutate();
            }}
            onCancel={() => {
              setAsking(false);
            }}
          >
            <p>{t("handwriting.reject_why")}</p>
            <Field
              name="note"
              label={t("handwriting.note")}
              value={note}
              onChange={setNote}
              maxLength={1000}
            />
            <Problems error={reject.error} />
          </ConfirmPanel>
        </section>
      ) : null}
    </>
  );
}
