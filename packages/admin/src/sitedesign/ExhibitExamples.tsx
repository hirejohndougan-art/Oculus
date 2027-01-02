/**
 * The examples beside the wizard's questions (S-2950; John, 2026-12-27:
 * "The 'how the first page starts' doesn't really give me any idea what any
 * of that means or examples or visuals, it needs that"): the card, a page
 * and the header, drawn with what was typed and chosen so far, and small
 * drawings of each kind of story page. Their pictures are drawn here, so no
 * site's own photos are used as an example.
 */
import type { CSSProperties, ReactNode } from "react";
import type { ExhibitLayout } from "@oculus/core/blueprint";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import records from "../records/Records.module.css";
import { usePictureAddress } from "./ChoosePicture";
import card from "./ExhibitCard.module.css";
import { inkOn, type HeaderChoice } from "./exhibitSetup";
import type { CardPhoto } from "./exhibits";
import styles from "./ExhibitWizard.module.css";

type Colors = Readonly<Record<string, string>> | undefined;
interface Shown {
  readonly title: string;
  readonly summary: string;
  readonly photo: CardPhoto | undefined;
  readonly intro: string;
  readonly header: HeaderChoice;
}

/** A drawing in place of a photo: a field, a train or a building. */
function Scene(props: { readonly of: "field" | "train" | "building" }) {
  const drawn = {
    field: (
      <>
        <path fill="#e9c46a" d="M0 0h120v80H0z" />
        <circle cx="92" cy="20" r="10" fill="#f4e3b2" />
        <path fill="#6a994e" d="M0 44h120v36H0z" />
        <path
          stroke="#386641"
          strokeWidth="3"
          d="M60 44 10 80M60 44 40 80M60 44l20 36M60 44l50 36"
        />
      </>
    ),
    train: (
      <>
        <path fill="#cfd8dc" d="M0 0h120v80H0z" />
        <path fill="#5d4037" d="M0 62h120v18H0z" />
        <path fill="#37474f" d="M14 30h34v26H14zM54 36h52v20H54z" />
        <path fill="#263238" d="M20 18h8v12h-8z" />
        <circle cx="24" cy="60" r="6" fill="#212121" />
        <circle cx="42" cy="60" r="6" fill="#212121" />
        <circle cx="66" cy="60" r="6" fill="#212121" />
        <circle cx="94" cy="60" r="6" fill="#212121" />
      </>
    ),
    building: (
      <>
        <path fill="#dfe7ec" d="M0 0h120v80H0z" />
        <path fill="#8d6e63" d="M22 34h76v36H22z" />
        <path fill="#5d4037" d="M14 34 60 12l46 22z" />
        <path fill="#fff8e1" d="M32 44h12v14H32zM76 44h12v14H76zM54 46h12v24H54z" />
        <path fill="#90a4ae" d="M0 70h120v10H0z" />
      </>
    ),
  }[props.of];
  return (
    <svg
      className={styles.scene}
      viewBox="0 0 120 80"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      {drawn}
    </svg>
  );
}

function MapDrawing() {
  return (
    <svg
      className={styles.scene}
      viewBox="0 0 120 80"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <path fill="#e8efe2" d="M0 0h120v80H0z" />
      <path fill="none" stroke="#9fc3d8" strokeWidth="7" d="M0 60c30-14 40 10 70-4s30-20 50-14" />
      <path fill="none" stroke="#ffffff" strokeWidth="4" d="M0 24h120M44 0v80M88 0v80" />
      <path
        fill="none"
        stroke="#8f2418"
        strokeWidth="2"
        strokeDasharray="4 3"
        d="M22 22 60 26 98 52"
      />
      <circle cx="22" cy="22" r="5" fill="#8f2418" />
      <circle cx="60" cy="26" r="5" fill="#8f2418" />
      <circle cx="98" cy="52" r="5" fill="#8f2418" />
    </svg>
  );
}

const Lines = (props: { readonly n: number }) => (
  <span className={styles.lines}>
    {Array.from({ length: props.n }, (_, i) => (
      <span key={i} />
    ))}
  </span>
);

/** A kind of story page, very small. */
export function LayoutPicture(props: { readonly layout: ExhibitLayout }) {
  const drawn = {
    plain: <Lines n={5} />,
    photo_essay: (
      <>
        <span className={styles.pair}>
          <Scene of="field" />
          <Lines n={3} />
        </span>
        <span className={styles.pair}>
          <Lines n={3} />
          <Scene of="train" />
        </span>
      </>
    ),
    timeline: (
      <span className={styles.years}>
        {["1900", "1902", "1909"].map((year) => (
          <span key={year}>
            {year}
            <Lines n={1} />
          </span>
        ))}
      </span>
    ),
    map_tour: (
      <>
        <MapDrawing />
        <span className={styles.pair}>
          <Scene of="building" />
          <Lines n={2} />
        </span>
      </>
    ),
    one_object: (
      <span className={styles.pair}>
        <Scene of="building" />
        <Lines n={4} />
      </span>
    ),
    cards: (
      <span className={styles.deck}>
        <span>‹</span>
        <span className={styles.one}>
          <Scene of="train" />
          <Lines n={3} />
        </span>
        <span>›</span>
      </span>
    ),
  }[props.layout];
  return (
    <span className={styles.small} aria-hidden="true">
      {drawn}
    </span>
  );
}

const colorsOf = (colors: Colors, header: HeaderChoice): CSSProperties => {
  const ground = header.color ?? colors?.headerBackground ?? "#042c53";
  const ink = header.color === undefined ? (colors?.headerText ?? inkOn(ground)) : inkOn(ground);
  return { "--ground": ground, "--ink": ink } as CSSProperties;
};

function Photo(props: { readonly siteId: string; readonly photo: CardPhoto | undefined }) {
  const { address } = usePictureAddress(props.siteId, props.photo);
  return address === "" ? <Scene of="field" /> : <img src={address} alt="" />;
}

const useSiteName = (siteId: string): string =>
  useMe().data?.sites.find((s) => s.siteId === siteId)?.siteName ?? "";

/** The card as it will look on the Exhibits page. */
export function CardExample(props: {
  readonly siteId: string;
  readonly row: Shown;
  readonly colors?: Colors;
}) {
  const { siteId, row, colors } = props;
  const vars = {
    "--ground": colors?.headerBackground ?? "#042c53",
    "--words": colors?.headerText ?? "#ffffff",
  } as CSSProperties;
  return (
    <section aria-labelledby="wizard-example">
      <h2 id="wizard-example" className={records.sectionTitle}>
        {t("wizard.example.card")}
      </h2>
      <div className={card.card} style={vars}>
        <div className={card.picture}>
          <Photo siteId={siteId} photo={row.photo} />
        </div>
        <div className={card.words}>
          <strong>{row.title.trim() || t("wizard.example.name")}</strong>
          <span>{row.summary.trim() || t("wizard.example.about")}</span>
          <span className={card.go}>{t("exhibit.card.go")}</span>
        </div>
      </div>
    </section>
  );
}

function Strip(props: {
  readonly siteId: string;
  readonly row: Shown;
  readonly colors: Colors;
  readonly menu?: boolean;
}) {
  const { siteId, row, colors, menu = false } = props;
  const site = useSiteName(siteId);
  const { address } = usePictureAddress(siteId, row.header.photo);
  return (
    <div className={styles.strip} style={colorsOf(colors, row.header)}>
      {address === "" ? null : <img src={address} alt="" />}
      <div>
        <span>{t("wizard.example.back", { site })}</span>
        <strong>{row.title.trim() || t("wizard.example.name")}</strong>
        {menu ? <span>{t("wizard.example.menu")}</span> : null}
      </div>
    </div>
  );
}

/** A page under the exhibit's header: the opening page, or a story page of one kind. */
export function PageExample(props: {
  readonly siteId: string;
  readonly row: Shown;
  readonly colors?: Colors;
  readonly page: "opening" | ExhibitLayout;
}) {
  const { siteId, row, colors, page } = props;
  const said = (key: Parameters<typeof t>[0]) => <p>{t(key)}</p>;
  const bodies: Readonly<Record<typeof page, ReactNode>> = {
    opening: (
      <>
        {row.photo === undefined ? null : (
          <div className={styles.large}>
            <Photo siteId={siteId} photo={row.photo} />
          </div>
        )}
        <p>{row.intro.trim() || t("wizard.example.intro")}</p>
        <strong>{t("wizard.example.in_this")}</strong>
        <ul>
          <li>{t("wizard.example.page_one")}</li>
          <li>{t("wizard.example.page_two")}</li>
          <li>{t("wizard.example.page_three")}</li>
        </ul>
      </>
    ),
    plain: (
      <>
        <strong>{t("wizard.example.page_one")}</strong>
        {said("wizard.example.plain_text")}
        {said("wizard.example.plain_more")}
      </>
    ),
    photo_essay: (
      <>
        <div className={styles.pair}>
          <Scene of="field" />
          {said("wizard.example.photo_one")}
        </div>
        <div className={styles.pair}>
          {said("wizard.example.photo_two")}
          <Scene of="train" />
        </div>
      </>
    ),
    timeline: (
      <dl className={styles.line}>
        {(
          [
            ["1900", "wizard.example.event_one"],
            ["1902", "wizard.example.event_two"],
            ["1909", "wizard.example.event_three"],
          ] as const
        ).map(([year, event]) => (
          <div key={year}>
            <dt>{year}</dt>
            <dd>{t(event)}</dd>
          </div>
        ))}
      </dl>
    ),
    map_tour: (
      <>
        <div className={styles.large}>
          <MapDrawing />
        </div>
        <div className={styles.pair}>
          <Scene of="building" />
          <div>
            <strong>{t("wizard.example.stop")}</strong>
            {said("wizard.example.stop_text")}
          </div>
        </div>
      </>
    ),
    one_object: (
      <div className={styles.pair}>
        <Scene of="building" />
        <div>
          <strong>{t("wizard.example.object")}</strong>
          {said("wizard.example.object_built")}
          {said("wizard.example.object_detail")}
        </div>
      </div>
    ),
    cards: (
      <>
        <div className={styles.deck}>
          <span aria-hidden="true">‹</span>
          <div className={styles.one}>
            <Scene of="train" />
            <div>
              <strong>{t("wizard.example.event_two")}</strong>
              {said("wizard.example.photo_two")}
            </div>
          </div>
          <span aria-hidden="true">›</span>
        </div>
        <p className={styles.deckAt}>{t("wizard.example.card_of")}</p>
      </>
    ),
  };
  return (
    <section aria-labelledby="wizard-example">
      <h2 id="wizard-example" className={records.sectionTitle}>
        {t(page === "opening" ? "wizard.example.opening" : "wizard.example.story")}
      </h2>
      <div className={styles.page}>
        <Strip siteId={siteId} row={row} colors={colors} />
        <div className={styles.body}>{bodies[page]}</div>
      </div>
    </section>
  );
}

/** The header as it is on every page of the exhibit. */
export function HeaderExample(props: {
  readonly siteId: string;
  readonly row: Shown;
  readonly colors?: Colors;
}) {
  const { siteId, row, colors } = props;
  return (
    <section aria-labelledby="wizard-example">
      <h2 id="wizard-example" className={records.sectionTitle}>
        {t("wizard.example.header")}
      </h2>
      <div className={styles.page}>
        <Strip siteId={siteId} row={row} colors={colors} menu />
        <div className={styles.body} aria-hidden="true">
          <Lines n={3} />
          <div className={styles.large}>
            <Photo siteId={siteId} photo={row.photo} />
          </div>
        </div>
      </div>
    </section>
  );
}
