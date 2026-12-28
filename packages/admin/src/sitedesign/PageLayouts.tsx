/**
 * Design › Item pages (S-2830, after design/2026-12-27-mockups, "Item and
 * search pages"): one kind of page at a time, its layouts as pictures to
 * choose from, and beside them what visitors see of an item's page.
 */
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "./Results.module.css";
import {
  LAYOUT_LABELS,
  PAGE_TEMPLATE_CHOICES,
  PAGE_TEMPLATE_KEYS,
  PAGE_TEMPLATE_LABELS,
  type PageTemplateKey,
  type SiteThemeView,
} from "./types";

/** The kinds of page with more than one layout. */
const KINDS = PAGE_TEMPLATE_KEYS.filter((page) => PAGE_TEMPLATE_CHOICES[page].length > 1);

const TITLES: Readonly<Partial<Record<PageTemplateKey, string>>> = {
  get item() {
    return t("look.layout.photo");
  },
  get entity() {
    return t("look.layout.photo");
  },
  get collection() {
    return t("look.layout.items");
  },
  get search() {
    return t("look.layout.items");
  },
  get findingAid() {
    return t("look.layout.levels");
  },
};

export function PageLayouts(props: {
  readonly page: PageTemplateKey;
  readonly onPage: (page: PageTemplateKey) => void;
  /** The site's own choice for each, "" for the theme's. */
  readonly layouts: Readonly<Partial<Record<PageTemplateKey, string>>>;
  readonly layout: string | undefined;
  readonly onLayout: (layout: string) => void;
}) {
  const { page, layouts } = props;
  return (
    <>
      <div className={styles.kinds} role="group" aria-label={t("look.layout.which")}>
        {KINDS.map((one) => (
          <button
            key={one}
            type="button"
            aria-pressed={one === page}
            onClick={() => {
              props.onPage(one);
            }}
          >
            {PAGE_TEMPLATE_LABELS[one]}
          </button>
        ))}
      </div>
      <div className={styles.layouts} role="group" aria-label={TITLES[page]}>
        <h3>{TITLES[page]}</h3>
        <div>
          {PAGE_TEMPLATE_CHOICES[page].map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === props.layout}
              onClick={() => {
                props.onLayout(id);
              }}
            >
              <Sketch layout={id} />
              {LAYOUT_LABELS[id] ?? id}
            </button>
          ))}
        </div>
        {(layouts[page] ?? "") === "" ? (
          <p>{t("look.layout.theme_s")}</p>
        ) : (
          <Button
            variant="link"
            onPress={() => {
              props.onLayout("");
            }}
          >
            {t("look.layout.as_theme")}
          </Button>
        )}
      </div>
    </>
  );
}

/** A layout in a few shapes. */
function Sketch(props: { readonly layout: string }) {
  const { layout } = props;
  const lines = (x: number, widths: readonly number[], y = 12) =>
    widths.map((w, i) => (
      <rect key={`${String(x)}-${String(i)}`} x={x} y={y + i * 13} width={w} height="6" rx="1" />
    ));
  return (
    <svg aria-hidden="true" viewBox="0 0 144 76" className={styles.sketch}>
      {layout === "side" ? (
        <>
          <rect className={styles.photo} x="10" y="10" width="58" height="56" rx="3" />
          {lines(78, [54, 43, 50, 32])}
        </>
      ) : layout === "stack" ? (
        <>
          <rect className={styles.photo} x="10" y="8" width="124" height="34" rx="3" />
          {lines(10, [110, 84], 50)}
        </>
      ) : layout === "grid" ? (
        [0, 1, 2].flatMap((x) =>
          [0, 1].map((y) => (
            <rect
              key={`${String(x)}-${String(y)}`}
              className={styles.photo}
              x={10 + x * 43}
              y={8 + y * 32}
              width="38"
              height="27"
              rx="3"
            />
          )),
        )
      ) : layout === "research" ? (
        <>
          <rect className={styles.photo} x="10" y="8" width="124" height="12" rx="2" />
          {[10, 53, 96].map((x) => lines(x, [36, 36, 36], 28))}
        </>
      ) : layout === "tree" ? (
        <>
          {lines(10, [96])}
          {lines(26, [80, 92], 25)}
          {lines(42, [70], 51)}
        </>
      ) : (
        <>
          {layout === "list"
            ? [0, 1, 2].map((y) => (
                <rect
                  key={y}
                  className={styles.photo}
                  x="10"
                  y={9 + y * 21}
                  width="22"
                  height="16"
                  rx="2"
                />
              ))
            : null}
          {[0, 1, 2].map((y) => (
            <rect
              key={y}
              x={layout === "list" ? 40 : 10}
              y={14 + y * 21}
              width="90"
              height="6"
              rx="1"
            />
          ))}
        </>
      )}
    </svg>
  );
}

/** An item's page as visitors see it: where the photograph is, and the details shown. */
export function ItemSeen(props: {
  readonly look: SiteThemeView;
  readonly layout: string | undefined;
  /** The names of the details visitors see. */
  readonly fields: readonly string[];
}) {
  const { colors } = props.look.effective;
  return (
    <section className={`${styles.stack} ${styles.seen}`} aria-label={t("look.item_seen")}>
      <h3>{t("look.item_seen")}</h3>
      <div className={styles.item} style={{ background: colors.page, color: colors.text }}>
        <b style={{ color: colors.heading }}>{t("look.item_title")}</b>
        <div className={props.layout === "stack" ? styles.above : styles.side}>
          <i
            style={{ background: colors.placeholderBackground, color: colors.placeholderText }}
            aria-hidden="true"
          >
            {t("look.item_photo")}
          </i>
          <ul style={{ background: colors.surface }}>
            {props.fields.map((field) => (
              <li key={field}>{field}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
