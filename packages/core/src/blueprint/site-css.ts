/**
 * The stylesheets every page of Blueprint's editor shares (T-199c, D-634):
 * the widgets' own (base-css.ts) and the site's theme as Blueprint's
 * variables. The public site serves them as files; the canvas adopts them.
 */
import { MASKS } from "./art.js";
import { BASE_RULES, PATTERNS } from "./base-css.js";

/** Oculus's own rules: hiding by device, columns on small screens, the fade-in, and forms of address. */
const OWN_RULES = [
  // The edge of a box to type in is the theme's, which can be seen (WCAG 1.4.11).
  ".bpb-search__box{border-color:var(--bpb-c-inputBorder)}",
  // The accent is only sure to be read under the theme's text for it: as words, the link colour is.
  ".bpb-bgroup__btn--secondary,.bpb-bgroup__btn--secondary:hover,.bpb-bgroup__btn--secondary:focus-visible{color:var(--bpb-c-link);background-color:var(--bpb-c-surface);border-color:var(--bpb-c-border)}",
  ".bpb-bgroup__btn--outline,.bpb-bgroup__btn--text,.bpb-bgroup__btn--text:hover,.bpb-bgroup__btn--text:focus-visible{color:var(--bpb-c-link)}",
  ".bpb-bgroup__btn--outline:hover,.bpb-bgroup__btn--outline:focus-visible{color:var(--bpb-c-onAccent)}",
  // T-200: words in the accent take the link colour too, and none are faded below what can be read.
  ".bpb-team__role,.bpb-price-list__price,.bpb-steps__item.is-current .bpb-steps__title{color:var(--bpb-c-link)}",
  ".bpb-team__bio,.bpb-testimonial__job,.bpb-price-list__desc,.bpb-steps--tracked .bpb-steps__item.is-upcoming .bpb-steps__body{opacity:1}",
  ".bpb-steps__text{color:inherit}",
  ".bpb-steps__marker{background:var(--bpb-c-page);color:var(--bpb-c-link)}",
  ".bpb-steps--tracked .bpb-steps__item.is-upcoming .bpb-steps__marker{border-color:var(--bpb-c-inputBorder);color:var(--bpb-c-text)}",
  ".bpb-steps__item.is-current .bpb-steps__marker,.bpb-steps__item.is-done .bpb-steps__marker{color:var(--bpb-c-onAccent)}",
  ".bpb-steps{--bpb-steps-line-c:var(--bpb-c-border)}",
  ".bpb-blockquote--boxed{background-color:var(--bpb-c-surface);color:var(--bpb-c-text)}",
  ".bpb-icon-wrap--stacked{--bpb-icon-secondary:var(--bpb-c-onAccent)}.bpb-icon-wrap--framed{--bpb-icon-secondary:var(--bpb-c-page)}",
  ".bpb-price-list{--bpb-pl-sep-color:var(--bpb-c-inputBorder);--bpb-pl-divider:var(--bpb-c-border)}",
  ".bpb-dheading{--bpb-dh-accent:color-mix(in srgb,var(--bpb-c-highlight) 24%,var(--bpb-c-page))}.bpb-dheading--background{--bpb-dh-accent:var(--bpb-c-accent)}.bpb-dheading--underline,.bpb-dheading--circle,.bpb-dheading--box{--bpb-dh-accent:var(--bpb-c-accent)}",
  ".bpb-dheading__hl{color:var(--bpb-c-link)}.bpb-dheading--marker .bpb-dheading__hl{color:var(--bpb-c-heading)}.bpb-dheading--background .bpb-dheading__hl{color:var(--bpb-c-onAccent)}",
  ".bpb-social--custom.bpb-social--stacked .bpb-social__link{color:var(--bpb-social-fg,var(--bpb-c-onAccent))}",
  // Light brand colours take a dark icon.
  ".bpb-social--official.bpb-social--stacked :is(.bpb-social__link--whatsapp,.bpb-social__link--telegram,.bpb-social__link--vimeo,.bpb-social__link--spotify){color:var(--bpb-social-fg,#000)}",
  ".bpb-price-table{background-color:var(--bpb-c-page);color:var(--bpb-c-text);border-color:var(--bpb-c-border)}.bpb-price-table--featured{border-color:var(--bpb-c-accent)}",
  ".bpb-price-table :is(.bpb-price-table__desc,.bpb-price-table__original,.bpb-price-table__period,.bpb-price-table__info,.bpb-price-table__feature--excluded){opacity:1}",
  ".bpb-price-table__original,.bpb-price-table__feature--excluded,.bpb-price-table__feature--excluded .bpb-price-table__feature-icon{color:var(--bpb-c-muted)}",
  // A heading on a coloured panel takes the panel's words' colour, not the page's headings'.
  ".bpb .bpb-cta__title,.bpb .bpb-hcard__title{color:inherit}.bpb .bpb-cta--classic .bpb-cta__title{color:var(--bpb-c-heading)}",
  ".bpb-cta.bpb-cta--cover.bpb-cta--no-image,a.bpb-cta.bpb-cta--cover.bpb-cta--no-image:hover{color:var(--bpb-c-onAccent)}.bpb-cta--cover.bpb-cta--no-image .bpb-cta__bg{background-image:none}",
  ".bpb-cta--classic{background-color:var(--bpb-c-surface);color:var(--bpb-c-text)}.bpb-cta__desc,.bpb-hcard__text{opacity:1}",
  ".bpb-hcard__tag{font-size:12px;background:rgba(8,12,16,.6)}",
  ".bpb-review{background:var(--bpb-c-page);color:var(--bpb-c-text);border-color:var(--bpb-c-border);--bpb-review-track:var(--bpb-c-border)}",
  ".bpb-review__item,.bpb-review__score-label,.bpb-howto__list-title{color:var(--bpb-c-link)}",
  ".bpb-review__score--box .bpb-review__score-num,.bpb-review__btn,.bpb-review__btn:hover,.bpb-howto__num,.bpb-cmp__badge,.bpb-cmp__btn:hover,.bpb-cmp .is-featured .bpb-cmp__btn{color:var(--bpb-c-onAccent)}",
  ".bpb-review__pc,.bpb-review__footer,.bpb-howto__needs,.bpb-howto__meta-item{background:var(--bpb-c-surface);color:var(--bpb-c-text)}",
  ":is(.bpb-review__summary,.bpb-review__crit-num,.bpb-howto__desc,.bpb-howto__meta-label,.bpb-cmp__note,.bpb-cmp__period,.bpb-cmp__desc,.bpb-cmp__group th,.bpb-cmp__list .bpb-cmp__list-group){opacity:1}",
  ".bpb-howto{--bpb-howto-line:var(--bpb-c-border)}",
  ".bpb-cmp{--bpb-cmp-line:var(--bpb-c-border);--bpb-cmp-stripe:var(--bpb-c-surface);--bpb-cmp-feat-bg:color-mix(in srgb,var(--bpb-c-accent) 6%,transparent);color:var(--bpb-c-text)}",
  ".bpb-cmp__scroll,.bpb-cmp__table tbody th,.bpb-cmp__corner,.bpb-cmp__group th,.bpb-cmp__card{background:var(--bpb-c-page)}",
  ".bpb-cmp__badge{font-size:12px}.bpb-cmp__btn{color:var(--bpb-c-link)}.bpb-cmp__no{color:var(--bpb-c-muted)}.bpb-cmp__yes{color:var(--bpb-c-link);background:color-mix(in srgb,var(--bpb-c-link) 12%,transparent)}",
  ".bpb-iswap__caption:not(.bpb-iswap__caption--overlay){color:var(--bpb-c-text)}",
  // T-200c. Pointed at, a question is underlined: its own colour is the one sure to be read.
  ".bpb-accordion__item,.bpb-accordion__item:first-child{border-color:var(--bpb-c-border)}.bpb-accordion__summary:hover,.bpb-widget-toggle .bpb-accordion__summary:hover{color:inherit;text-decoration:underline}",
  ".bpb-accordion__summary:focus-visible,.bpb-widget-toggle .bpb-accordion__summary:focus-visible{outline-color:currentColor}",
  ".bpb-widget-toggle .bpb-accordion__item{background-color:var(--bpb-c-page);color:var(--bpb-c-text)}.bpb-widget-toggle .bpb-accordion__item,.bpb-widget-toggle .bpb-accordion__item[open]{border-color:var(--bpb-c-border)}",
  ".bpb-widget-toggle .bpb-accordion__icon{background:var(--bpb-c-surface)}.bpb-widget-toggle .bpb-accordion__item[open]>.bpb-accordion__summary .bpb-accordion__icon{color:var(--bpb-c-onAccent)}",
  // A message keeps its own light panel and dark words, headings too.
  ".bpb .bpb-alert__title{color:var(--bpb-alert-accent)}",
  ".bpb-progress{--bpb-progress:calc(var(--bpb-p)*1%);--bpb-progress-track:var(--bpb-c-border)}.bpb-progress__bar{color:var(--bpb-c-onAccent)}",
  ".bpb-progress--info{--bpb-progress-color:#2563a8}.bpb-progress--success{--bpb-progress-color:#1f7a45}.bpb-progress--warning{--bpb-progress-color:#a15c00}.bpb-progress--danger{--bpb-progress-color:#b32d2e}",
  ":is(.bpb-progress--info,.bpb-progress--success,.bpb-progress--warning,.bpb-progress--danger) .bpb-progress__bar{color:#fff}",
  // A bar too short to hold its percentage has it just after its end, and nothing is filled at 0.
  `:is(${Array.from({ length: 13 }, (_, i) => `.bpb-p--${String(i)}`).join(",")})>.bpb-progress__track>.bpb-progress__bar{padding:0;overflow:visible;position:relative}`,
  `:is(${Array.from({ length: 13 }, (_, i) => `.bpb-p--${String(i)}`).join(",")})>.bpb-progress__track .bpb-progress__percent{position:absolute;left:calc(100% + 8px);color:var(--bpb-c-text)}`,
  ".bpb-progress--striped .bpb-progress__bar{background-image:repeating-linear-gradient(45deg,rgba(0,0,0,.12) 0 10px,transparent 10px 20px);background-size:auto}",
  ".bpb-ring{--bpb-ring-pct:var(--bpb-p);--bpb-ring-track:var(--bpb-c-border)}.bpb-ring__value,.bpb-ring__sub,.bpb-ring__desc{color:inherit}.bpb-ring__of{opacity:1}",
  ".bpb-counter__number-wrap{color:var(--bpb-c-link)}",
  ".bpb-stats{--bpb-stats-div-c:var(--bpb-c-border)}.bpb-stats__item{--bpb-stat-accent:var(--bpb-c-link)}.bpb-stats__label,.bpb-stats__desc{color:inherit}",
  // A share of a whole, by hundredths, and a table's columns: the pages take no inline style.
  ...Array.from({ length: 101 }, (_, i) => `.bpb-p--${String(i)}{--bpb-p:${String(i)}}`),
  ".bpb-review__score{--bpb-review-p:var(--bpb-p)}.bpb-review__bar-fill,.bpb-review__stars-on{width:calc(var(--bpb-p)*1%)}",
  ...Array.from(
    { length: 12 },
    (_, i) => `.bpb-cmp--cols-${String(i + 1)}{--bpb-cmp-cols:${String(i + 1)}}`,
  ),
  // How full each mark of a rating is, by tenths.
  ...Array.from(
    { length: 11 },
    (_, i) => `.bpb-rating__icon--f${String(i * 10)}{--bpb-fill:${String(i * 10)}%}`,
  ),
  // How many stars are filled, by halves: the pages take no inline style.
  ...Array.from(
    { length: 11 },
    (_, i) => `.bpb-stars__row--w${String(i * 10)}{width:${String(i * 10)}%}`,
  ),
  ".bpb-section>.bpb-container{flex-wrap:wrap}",
  "@media (max-width:63.99rem){.bpb-section--reverse-tablet>.bpb-container{flex-direction:row-reverse}}",
  "@media (max-width:47.99rem){.bpb .bpb-column{width:100%}.bpb-section--reverse-mobile>.bpb-container{flex-direction:column-reverse}}",
  // Only a fade, and only for visitors whose device allows motion (John, 2026-12-21).
  "@keyframes bpb-fade{from{opacity:0}}",
  "@media (prefers-reduced-motion:no-preference){.bpb-fade{animation:bpb-fade 1s ease both}.bpb-fade--fast{animation-duration:.5s}.bpb-fade--slow{animation-duration:2s}@supports (animation-timeline:view()){.bpb-fade{animation-timeline:view();animation-range:entry 0% entry 60%}}}",
];

const HIDE: readonly (readonly [string, string])[] = [
  ["desktop", "(min-width:64rem)"],
  ["tablet", "(min-width:48rem) and (max-width:63.99rem)"],
  ["mobile", "(max-width:47.99rem)"],
];

/** Every picture the stylesheets name, by file name without `.svg`: masks and divider patterns. */
export const BLUEPRINT_ASSETS: Readonly<Record<string, string>> = Object.freeze({
  ...Object.fromEntries(Object.entries(MASKS).map(([k, v]) => [`mask-${k}`, v])),
  ...PATTERNS,
});

/** The widgets' stylesheet. `asset` gives a picture's address by its name in `BLUEPRINT_ASSETS`. */
export function blueprintBaseCss(options: {
  readonly asset: (name: string) => string;
  /** In the canvas, what is hidden on a device shows faintly instead, so it can still be chosen. */
  readonly editor?: boolean;
}): string {
  const hide = options.editor ? "opacity:.35;outline:1px dashed #9aa3b2" : "display:none!important";
  return [
    ...BASE_RULES,
    ...OWN_RULES,
    ...HIDE.map(([device, query]) => `@media ${query}{.bpb-hidden-${device}{${hide}}}`),
  ]
    .join("\n")
    .replace(/\{\{ASSETS\}\}([a-z-]+)\.svg/g, (_all, name: string) => options.asset(name));
}

/** What the theme gives a page: its colours (checked hex, by role) and font stacks. */
export interface BlueprintTheme {
  readonly colors: Readonly<Record<string, string>>;
  readonly fonts: Readonly<Record<"heading" | "body" | "mono", string>>;
  /** The widest a boxed section's content is, as CSS. */
  readonly contentWidth: string;
}

export function blueprintThemeCss(theme: BlueprintTheme): string {
  const vars = [
    ...Object.entries(theme.colors).map(([role, color]) => `--bpb-c-${role}:${color}`),
    ...Object.entries(theme.fonts).flatMap(([font, stack]) => [
      `--bpb-f-${font}-family:${stack}`,
      `--bpb-f-${font}-weight:${font === "heading" ? "700" : "400"}`,
    ]),
    `--bpb-content-width:${theme.contentWidth}`,
  ];
  return (
    `.bpb{${vars.join(";")}}` +
    ".bpb :is(h2,h3,h4,h5,h6){color:var(--bpb-c-heading);font-family:var(--bpb-f-heading-family)}" +
    ".bpb a:not([class]){color:var(--bpb-c-link)}"
  );
}

/**
 * How a page of these widgets sits on the public site, and the same in the
 * canvas: its sections reach the window's edges; its title, an exhibit's
 * links and a popup keep the other pages' width. Comes after the theme's rules.
 */
export function blueprintFrameCss(contentWidth: string): string {
  const width = `max-width:calc(${contentWidth} + 2.5rem);margin-left:auto;margin-right:auto;padding-left:1.25rem;padding-right:1.25rem;box-sizing:border-box`;
  return [
    "main.blueprint-page{max-width:none;padding:0}",
    `.blueprint-page>:not(.bpb,.site-popup){${width}}`,
    ".blueprint-page>h1{padding-top:2rem}",
    ".site-header-bp{display:block;padding:0}",
    ".site-header-bp .bpb,.site-footer .bpb{width:100%}",
    // On the header's and footer's own colours, unless an element has its own.
    ...(["header", "footer"] as const).map((part) => {
      const [at, words, strong] =
        part === "header"
          ? [":where(.site-header-bp)", "headerText", "headerTitle"]
          : [":where(.site-footer)", "footerText", "footerText"];
      return `${at} .bpb{color:var(--bpb-c-${words})}${at} .bpb :is(h2,h3,h4,h5,h6),${at} .bpb a:not([class]),${at} .bpb-bgroup__btn--outline:not(:hover,:focus-visible),${at} .bpb-bgroup__btn--text{color:var(--bpb-c-${strong})}`;
    }),
  ].join("\n");
}
