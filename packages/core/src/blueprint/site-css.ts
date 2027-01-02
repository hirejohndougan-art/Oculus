/**
 * The stylesheets every page of Blueprint's editor shares (T-199c, D-634):
 * the widgets' own (base-css.ts) and the site's theme as Blueprint's
 * variables. The public site serves them as files; the canvas adopts them.
 */
import { MASKS } from "./art.js";
import { BASE_RULES, PATTERNS } from "./base-css.js";
import { MAX_LIST_ENTRIES } from "./settings.js";

/** Oculus's own rules: hiding by device, columns on small screens, the fade-in, and forms of address. */
const OWN_RULES = [
  // Slides that turn by themselves (S-2510): their Pause button, in a corner over them.
  ".bpb-carousel__pause{position:absolute;inset-block-start:.5rem;inset-inline-end:.5rem;z-index:3;min-height:2.75rem;min-width:2.75rem;padding:.25rem .75rem;font:inherit;font-size:.875rem;cursor:pointer;border:1px solid var(--bpb-c-inputBorder);border-radius:.25rem;background-color:var(--bpb-c-page);color:var(--bpb-c-text)}.bpb-carousel__pause[hidden]{display:none}.bpb-carousel__pause:focus-visible{outline:3px solid var(--bpb-c-accent);outline-offset:2px}",
  // In a header, slides are lower, and words over a picture stand on their slide's own color.
  ".bpb-slides__slide{background-color:var(--bpb-slide-ground,#1f4d3f)}.site-header .bpb-slides{--bpb-slides-h:320px}:where(.site-header .bpb-slides__slide--image) .bpb-slides__content{width:auto;padding:1rem 1.25rem;border-radius:.25rem;background-color:var(--bpb-slide-ground,#1f4d3f)}",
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
  // Tabs: each has a choice in it, and the one chosen shows its panel. With no way to tell, all show.
  ".bpb-tabs{--bpb-tabs-accent:var(--bpb-c-link);--bpb-tabs-line:var(--bpb-c-border)}.bpb-tabs__tab:hover{color:inherit;text-decoration:underline}.bpb-tabs__tab:has(:focus-visible){outline:2px solid currentColor;outline-offset:2px}",
  `@media screen{@supports selector(:has(a)){.bpb-tabs__panel{display:none}${Array.from({ length: MAX_LIST_ENTRIES }, (_, i) => `.bpb-tabs:has(>.bpb-tabs__nav>:nth-child(${String(i + 1)})>:checked)>.bpb-tabs__panels>:nth-child(${String(i + 1)})`).join(",")}{display:block}}}`,
  "@media (max-width:47.99rem){.bpb-tabs--vertical{flex-direction:column;align-items:stretch}.bpb-tabs--vertical>.bpb-tabs__nav{flex:none;max-width:none}.bpb-tabs.bpb-tabs--vertical>.bpb-tabs__panels{margin:0}.bpb-tabs.bpb-tabs--vertical>.bpb-tabs__panels>.bpb-tabs__panel{padding:20px 0}}",
  // A box that turns over: where nothing can be pointed at, both sides show, one under the other.
  ".bpb-flip-box,a.bpb-flip-box,a.bpb-flip-box:hover{color:var(--bpb-c-onAccent)}.bpb-flip-box__back{color:#fff}.bpb .bpb-flip-box__title{color:inherit}.bpb-flip-box__desc{opacity:1}.bpb-flip-box:is(:focus-visible,:has(:focus-visible)){--bpb-fb-p:1}",
  "@media not all and (hover:hover){.bpb-flip-box{height:auto!important;overflow:hidden;perspective:none}.bpb-flip-box .bpb-flip-box__layer{position:relative;min-height:11rem;border-radius:0;transform:none!important;opacity:1;z-index:auto}}",
  "@media print{.bpb-flip-box{height:auto!important}.bpb-flip-box .bpb-flip-box__layer{position:relative;transform:none!important;opacity:1;z-index:auto}}",
  // What a tooltip says opens over the page, beside its button where the browser can place it, or in the middle.
  ".bpb-tooltip--text .bpb-tooltip__trigger,.bpb-tooltip--icon .bpb-tooltip__trigger{color:var(--bpb-c-link);cursor:pointer}.bpb-tooltip--icon .bpb-tooltip__trigger{min-width:24px;min-height:24px}",
  ".bpb-tooltip__bubble{position:fixed;inset:0;margin:auto;height:fit-content;border:0}.bpb-tooltip__bubble:popover-open{display:block}.bpb-tooltip__bubble>:first-child{margin-top:0}.bpb-tooltip__bubble>:last-child{margin-bottom:0}.bpb .bpb-tooltip__bubble a:not([class]){color:inherit}",
  `@supports (position-area:top) and (anchor-scope:all){.bpb-tooltip{anchor-scope:--bpb-tip}.bpb-tooltip__trigger{anchor-name:--bpb-tip}.bpb-tooltip__bubble{position-anchor:--bpb-tip;inset:auto;margin:var(--bpb-tip-offset);position-area:top;position-try-fallbacks:flip-block,flip-inline,bottom,top}${[
    ["top-start", "top span-right"],
    ["top-end", "top span-left"],
    ["bottom", "bottom"],
    ["bottom-start", "bottom span-right"],
    ["bottom-end", "bottom span-left"],
    ["left", "left"],
    ["left-start", "left span-bottom"],
    ["left-end", "left span-top"],
    ["right", "right"],
    ["right-start", "right span-bottom"],
    ["right-end", "right span-top"],
  ]
    .map(
      ([place, area]) =>
        `.bpb-tooltip--${String(place)} .bpb-tooltip__bubble{position-area:${String(area)}}`,
    )
    .join("")}}`,
  ".bpb-hours{--bpb-hours-div-color:var(--bpb-c-border)}.bpb-hours__row.is-closed .bpb-hours__time{color:inherit}.bpb-hours--striped .bpb-hours__row:nth-child(even){background-color:var(--bpb-c-surface)}.bpb-hours--leader .bpb-hours__row::after{border-color:var(--bpb-c-inputBorder)}",
  // A bar read against the page's own colours, whatever is round the table.
  ".bpb-dtable{--bpb-dt-line:var(--bpb-c-border);--bpb-dt-stripe:var(--bpb-c-surface);--bpb-dt-hover:var(--bpb-c-surface);color:var(--bpb-c-text)}.bpb-dtable__scroll{background-color:var(--bpb-c-page)}",
  ".bpb .bpb-dtable__table thead th,.bpb .bpb-dtable__table tfoot td,.bpb .bpb-dtable__table tfoot th{background-color:var(--bpb-c-surface);color:var(--bpb-c-text)}.bpb .bpb-dtable__caption{color:var(--bpb-c-text)}.bpb .bpb-dtable__table a{color:var(--bpb-c-link)}",
  // Credits (T-207o): each role over its names, side by side while there is room. A logo stands on white, as most are drawn for it.
  ".bpb-credits__list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(14rem,100%),1fr));gap:1.5rem}.bpb-credits__list+.bpb-credits__list{margin-top:1.5rem}",
  ".bpb-credits__role{font-weight:700}.bpb-credits__item{margin:.35rem 0 0;padding:0}.bpb-credits__item::before{content:none}",
  ".bpb-credits :is(.bpb-credits__link,.bpb-credits__who){display:inline-flex;flex-direction:column;align-items:flex-start;gap:.4rem;max-width:100%}.bpb .bpb-credits__logo{display:block;width:auto;max-width:min(12rem,100%);max-height:5rem;object-fit:contain;box-sizing:border-box;padding:.4rem;background:#fff;border:1px solid var(--bpb-c-border)}",
  // An exhibit's cards (S-3800): one under another, and a deck of one at a time once /site/cards.js runs. A photo is whole, on the viewer's own dark ground.
  ".bpb-cards{container:bpb-cards/inline-size}.bpb-cards [hidden]{display: none !important}.bpb-cards__track{display:grid;gap:2rem;margin:0;padding:0;list-style:none}",
  ".bpb-cards__card{position:relative;display:flex;box-sizing:border-box;min-width:0;margin:0;padding:0;overflow:hidden;background:var(--bpb-c-surface);color:var(--bpb-c-text);border:1px solid var(--bpb-c-border);border-radius:6px;scroll-margin-top:6rem}.bpb-cards__card::before{content:none}",
  ".bpb-cards__photo{flex:3 1 0;min-width:0;min-height:0;display:flex;flex-direction:column}.bpb-cards__photo .bpb-image{flex:1;min-height:0;display:flex;flex-direction:column;background:#111413}.bpb-cards__photo .bpb-empty-widget{flex:1}",
  ".bpb-cards__photo .photo-larger{flex:1;min-height:0;width:100%;display:flex}.bpb .bpb-cards__photo img{flex:1;min-width:0;min-height:0;width:100%;height:100%;max-height:80vh;object-fit:contain}",
  ".bpb-cards__photo figcaption{flex:none;margin:0;padding:.55rem 1rem;background:var(--bpb-c-surface);color:var(--bpb-c-text);border-top:1px solid var(--bpb-c-border)}",
  ".bpb-cards__story{flex:2 1 0;box-sizing:border-box;min-width:0;display:flex;flex-direction:column;padding:clamp(1.25rem,3cqw,2.5rem)}.bpb-cards__story>div{margin-block:auto}",
  ".bpb .bpb-cards__date{margin:0 0 .25rem;font-weight:700;font-size:1.15em;color:var(--bpb-c-link)}.bpb .bpb-cards__title{margin:0 0 .75rem;color:var(--bpb-c-heading)}.bpb-cards__text>:first-child{margin-top:0}.bpb .bpb-cards__more{margin:1rem 0 0}",
  "@container bpb-cards (max-width:51.99rem){.bpb-cards__card{flex-direction:column}.bpb-cards__photo{flex:none}}",
  "@media print{.bpb-cards__card{break-inside:avoid}.bpb-cards__foot,.bpb-cards__side,.bpb-cards__pick{display:none}}",
  "@media screen{" +
    ".bpb-cards.is-deck .bpb-cards__stage{--w:min(70rem,100cqw - 15rem);--gap:2.5rem;position:relative;overflow:hidden;overflow:clip;height:clamp(27rem,100svh - 12rem,52rem)}" +
    ".bpb-cards.is-deck .bpb-cards__track{display:flex;gap:var(--gap);height:100%;margin-inline-start:calc((100cqw - var(--w))/2);touch-action:pan-y;transform:translateX(calc(var(--bpb-at,0)*(var(--w) + var(--gap)) + var(--bpb-by,0px)))}" +
    ".bpb-cards.is-ready:not(.is-moving) .bpb-cards__track{transition:transform .38s cubic-bezier(.3,.7,.2,1)}" +
    ".bpb-cards.is-deck .bpb-cards__card{flex:0 0 var(--w);height:100%;opacity:.38;transition:opacity .3s}.bpb-cards:is(.is-moving,.is-all) .bpb-cards__card,.bpb-cards__card.is-on{opacity:1!important}" +
    ".bpb-cards.is-deck .bpb-cards__story{overflow-y:auto;overscroll-behavior-y:auto}.bpb-cards__story:focus-visible{outline:3px solid var(--bpb-c-link);outline-offset:-3px}.bpb.bpb .is-deck .bpb-cards__photo img,.bpb-cards.is-deck .bpb-cards__photo img{max-height:none}" +
    // The whole strip beside the card is the button; the arrow in it says so.
    ".bpb-cards__side{position:absolute;inset-block:0;width:calc((100cqw - var(--w))/2);margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}.bpb-cards__side--back{inset-inline-start:0}.bpb-cards__side--next{inset-inline-end:0}" +
    ".bpb-cards__arrow{display:inline-flex;flex-direction:column;align-items:center;gap:.1rem;box-sizing:border-box;min-width:4.25rem;padding:.75rem .7rem .5rem;border:2px solid var(--bpb-c-link);border-radius:6px;background:var(--bpb-c-page);color:var(--bpb-c-link);font-weight:700;line-height:1.3}[dir=rtl] .bpb-cards__arrow svg{transform:scaleX(-1)}" +
    ".bpb-cards__side:hover .bpb-cards__arrow{background:var(--bpb-c-link);color:var(--bpb-c-page)}.bpb-cards__side:focus-visible{outline:0}.bpb-cards__side:focus-visible .bpb-cards__arrow{outline:3px solid var(--bpb-c-link);outline-offset:3px}" +
    ".bpb-cards__foot{display:grid;justify-items:center;gap:.25rem;padding:.25rem 1.125rem .75rem}.bpb-cards__bars{display:flex;gap:.25rem;width:min(35rem,100%)}" +
    ".bpb-cards__bar{flex:1 1 0;min-width:0;height:2rem;margin:0;padding:0 1px;border:0;background:none;cursor:pointer}.bpb-cards__bar>span{display:block;height:5px;border-radius:3px;background:var(--bpb-c-border)}.bpb-cards__bar.is-past>span{background:var(--bpb-c-link)}.bpb-cards__bar:hover>span{height:9px}.bpb-cards__bar:focus-visible{outline:3px solid var(--bpb-c-link)}" +
    ".bpb-cards__line{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:.75rem 1rem;width:100%}.bpb .bpb-cards__count{margin:0;min-width:4.5rem;text-align:center}" +
    ".bpb-cards__small{min-height:2.875rem;margin:0;padding:0 1.1rem;border:2px solid var(--bpb-c-link);border-radius:4px;background:var(--bpb-c-page);color:var(--bpb-c-link);font:inherit;font-weight:700;cursor:pointer}.bpb-cards__small:hover:not(:disabled){text-decoration:underline}.bpb-cards__small:focus-visible{outline:3px solid var(--bpb-c-link);outline-offset:3px}.bpb-cards__small:disabled{opacity:.5;cursor:default}.bpb-cards__small--next{background:var(--bpb-c-link);color:var(--bpb-c-page)}" +
    "@container bpb-cards (min-width:52rem){.bpb-cards__small:not(.bpb-cards__all){display:none}.bpb-cards.is-deck .bpb-cards__stage{height:clamp(24rem,100svh - 26rem,46rem)}}" +
    "@container bpb-cards (max-width:51.99rem){.bpb-cards.is-deck .bpb-cards__stage,.bpb-cards__stage{--w:calc(100cqw - 2.25rem)!important;--gap:.625rem!important}.bpb-cards__side{display:none}.bpb-cards__card .bpb-cards__photo{flex:0 1 auto}.is-deck .bpb-cards__card .bpb-cards__photo{flex:0 0 42%}.is-deck .bpb-cards__card--photo .bpb-cards__photo{flex:1}.is-deck .bpb-cards__story{flex:1 1 0;min-height:0;padding:1.1rem 1.25rem}.is-deck .bpb-cards__story>div{margin-block:0}.bpb-cards__line{gap:.5rem .75rem}.bpb-cards__small:not(.bpb-cards__all){flex:1 1 0}.bpb-cards__all{order:4;flex-basis:100%}}" +
    // All cards: small ones to choose from.
    ".bpb-cards.is-all .bpb-cards__stage{height:auto}.bpb-cards.is-all .bpb-cards__track{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(10.5rem,100%),1fr));gap:1rem;height:auto;margin:0;padding:1rem 1.125rem;transform:none;transition:none}" +
    ".bpb-cards.is-all .bpb-cards__card{flex-direction:column;height:auto}.bpb-cards.is-all .bpb-cards__card.is-on{outline:3px solid var(--bpb-c-link)}.bpb-cards.is-all .bpb-cards__photo{flex:none!important;height:8rem}.bpb-cards.is-all .bpb-cards__photo img{object-fit:cover!important}.bpb-cards.is-all :is(figcaption,.photo-larger-button,.bpb-cards__text,.bpb-cards__more,.bpb-cards__bars,.bpb-cards__small:not(.bpb-cards__all),.bpb-cards__count){display:none}" +
    ".bpb-cards.is-all .bpb-cards__story{flex:none;padding:.7rem .8rem .9rem;overflow:visible}.bpb-cards.is-all .bpb-cards__story>div{margin:0}.bpb-cards.is-all .bpb-cards__date{font-size:.9em}.bpb.bpb .is-all .bpb-cards__title,.bpb-cards.is-all .bpb-cards__title{margin:0;font-size:1.05em}" +
    ".bpb-cards__pick{position:absolute;inset:0;z-index:1;margin:0;padding:0;border:0;background:none;cursor:pointer}.bpb-cards__pick:focus-visible{outline:3px solid var(--bpb-c-link);outline-offset:-5px}}",
  "@media (prefers-reduced-motion:reduce){.bpb-cards .bpb-cards__track,.bpb-cards .bpb-cards__card{transition:none!important}}",
  // Where a picture is from, under its caption, and a page's sources (S-2750).
  ".bpb-image figcaption :is(.bpb-caption,.bpb-source){display:block}.bpb-image .bpb-caption+.bpb-source{margin-top:.15rem}.bpb-image .bpb-source a{display:inline}.bpb-source{overflow-wrap:anywhere}",
  ".bpb-sources__title{margin:0 0 .75rem}.bpb-sources__list{margin:0;padding-inline-start:1.75rem}.bpb-sources__list li{margin:.35rem 0;overflow-wrap:anywhere}",
  // How far down the page someone is: the page's own scrolling moves it, or it isn't there.
  ".bpb-ptrack{--bpb-pt-track:var(--bpb-c-border)}.bpb-ptrack__ring{background-color:var(--bpb-c-page)}.bpb-ptrack--fixed{pointer-events:none}.bpb-ptrack__track{background-color:var(--bpb-c-border)}.bpb-ptrack__fill,.bpb-ptrack__bar{transition:none}.bpb-ptrack--editor{--bpb-pt-p:var(--bpb-p)}",
  // Over what comes after it on the page, not only what is beside it.
  ".bpb :has(.bpb-ptrack--fixed){z-index:50}",
  '@property --bpb-pt-p{syntax:"<number>";inherits:true;initial-value:0}',
  "@keyframes bpb-ptrack{from{--bpb-pt-p:0}to{--bpb-pt-p:100}}",
  "@supports not (animation-timeline:scroll(root)){.bpb-ptrack:not(.bpb-ptrack--editor){display:none}}",
  "@supports (animation-timeline:scroll(root)){.bpb-ptrack:not(.bpb-ptrack--editor){animation:bpb-ptrack linear both;animation-timeline:scroll(root)}}",
  ".bpb-nbar{color:var(--bpb-c-onAccent)}.bpb-nbar__button--button,.bpb-nbar__button--button:hover,.bpb-nbar__button--button:focus-visible{background:var(--bpb-c-onAccent);color:var(--bpb-c-accent)}",
  ".bpb-timeline{--bpb-tl-marker-fg:var(--bpb-c-onAccent);--bpb-tl-marker-border:var(--bpb-c-page);--bpb-tl-line:var(--bpb-c-border);--bpb-tl-card-bg:var(--bpb-c-page)}.bpb-timeline__card{border-color:var(--bpb-c-border);color:var(--bpb-c-text)}.bpb .bpb-timeline__card .bpb-timeline__title{color:var(--bpb-c-heading)}.bpb-timeline__date{color:var(--bpb-c-link)}",
  // Two panels and the choice between them. The switch is drawn from the choice: pressing it makes the other.
  ".bpb-ctoggle__label{opacity:1;position:relative}.bpb-ctoggle__label:has(:checked){text-decoration:underline;text-underline-offset:.3em}.bpb-ctoggle__period,.bpb-ctoggle__note{opacity:1}.bpb-ctoggle__badge{background-color:var(--bpb-c-surface);color:var(--bpb-c-text);font-size:12px}",
  ".bpb-ctoggle{--bpb-ct-track:var(--bpb-c-inputBorder);--bpb-ct-knob:var(--bpb-c-page)}.bpb-ctoggle--buttons .bpb-ctoggle__controls{background-color:var(--bpb-c-surface);color:var(--bpb-c-text)}.bpb-ctoggle__button{position:relative}.bpb-ctoggle__button:hover{background-color:transparent;text-decoration:underline}.bpb-ctoggle__button:has(:checked){background-color:var(--bpb-c-accent);color:var(--bpb-c-onAccent)}",
  ":is(.bpb-ctoggle__label,.bpb-ctoggle__button):has(:focus-visible){outline:2px solid currentColor;outline-offset:3px}",
  ".bpb-ctoggle__controls:not(:has(>:last-child>:checked))>.bpb-ctoggle__switch--on,.bpb-ctoggle__controls:has(>:last-child>:checked)>.bpb-ctoggle__switch:not(.bpb-ctoggle__switch--on){display:none}",
  "@media screen{.bpb-ctoggle:has(>.bpb-ctoggle__controls>:first-child>:checked)>.bpb-ctoggle__panels>:last-child,.bpb-ctoggle:has(>.bpb-ctoggle__controls>:last-child>:checked)>.bpb-ctoggle__panels>:first-child{display:none}}",
  // The rest of some words, behind a tick. A link reached with the keyboard is never left hidden.
  ".bpb-reveal{--bpb-reveal-fade:var(--bpb-c-page)}.bpb-reveal .bpb-reveal__content:has(:focus-visible){max-height:none}.bpb-reveal__button{position:relative}.bpb-reveal__button--link{color:var(--bpb-c-link)}.bpb-reveal__button:has(:focus-visible){outline:2px solid currentColor;outline-offset:3px}",
  ".bpb-reveal__label--less,.bpb-reveal__button:has(:checked) .bpb-reveal__label--more{display:none}.bpb-reveal__button:has(:checked) .bpb-reveal__label--less{display:inline}",
  "@supports not selector(:has(a)){.bpb-reveal__actions{display:none}}@media print{.bpb-reveal .bpb-reveal__content.bpb-reveal__content{max-height:none}.bpb-reveal__actions{display:none}}",
  // Pictures side by side, one of them open. A picture's words stand on a dark band of their own.
  ".bpb .bpb-iacc__title{color:inherit}.bpb-iacc__desc{opacity:1}.bpb-iacc__toggle:has(:focus-visible){outline:3px solid #fff;outline-offset:-6px}.bpb-iacc__overlay,.bpb-iacc__item:not(:has(> .bpb-iacc__toggle > :checked)):hover .bpb-iacc__overlay{background-color:rgba(10,14,13,.55)}.bpb-iacc__label{text-shadow:0 1px 3px #000}",
  "@supports not selector(:has(a)){.bpb-iacc{flex-direction:column;height:auto}.bpb-iacc>.bpb-iacc__item{flex:none;height:auto;min-height:320px}.bpb-iacc .bpb-iacc__content{position:relative;visibility:visible;opacity:1;transform:none}.bpb-iacc .bpb-iacc__label{display:none}}",
  // Two pictures and a line between them, which goes where one of eleven strips across them is pressed.
  ".bpb-ba{cursor:pointer}.bpb-ba__stops{position:absolute;inset:0;z-index:2;display:flex}.bpb-ba--vertical .bpb-ba__stops{flex-direction:column}.bpb-ba__stop{flex:1 1 0;min-width:0;min-height:0;margin:0;appearance:none;opacity:0;cursor:inherit}",
  ".bpb-ba:has(:focus-visible) .bpb-ba__knob{outline:3px solid var(--bpb-c-accent);outline-offset:3px;box-shadow:0 0 0 3px #fff}",
  ...Array.from(
    { length: 11 },
    (_, i) =>
      `.bpb-ba:has(>.bpb-ba__stops>:nth-child(${String(i + 1)}):checked){--bpb-ba-pos:${String(i * 10)}%}`,
  ),
  "@media (prefers-reduced-motion:no-preference){.bpb-ba__before{transition:clip-path .3s ease}.bpb-ba__handle{transition:left .3s ease,top .3s ease}}",
  // Marks on a picture, each opening its words over the page, as a tooltip does.
  ".bpb-hotspot{--bpb-pin-color:var(--bpb-c-onAccent);--bpb-tip-bg:var(--bpb-c-page)}.bpb-hotspot__tip{position:fixed;inset:0;margin:auto;height:fit-content;border:0;color:var(--bpb-c-text)}.bpb-hotspot__tip-link{color:var(--bpb-c-link)}.bpb-hotspot__list-item{background:var(--bpb-c-surface);color:var(--bpb-c-text)}",
  `@supports (position-area:top) and (anchor-scope:all){.bpb-hotspot__spot{anchor-scope:--bpb-pin}.bpb-hotspot__pin{anchor-name:--bpb-pin}.bpb-hotspot__tip{position-anchor:--bpb-pin;inset:auto;margin:var(--bpb-tip-gap);position-area:top;position-try-fallbacks:flip-block,flip-inline,bottom,top}${["bottom", "left", "right"].map((place) => `.bpb-hotspot__spot--${place} .bpb-hotspot__tip{position-area:${place}}`).join("")}}`,
  // It draws the eye twice, then stops (WCAG 2.2.2).
  "@keyframes bpb-hotspot-pulse{0%{transform:scale(1);opacity:.55}80%,100%{transform:scale(2);opacity:0}}@media (prefers-reduced-motion:no-preference){.bpb-hotspot--pulse .bpb-hotspot__spot::before{animation-iteration-count:2}}",
  // A carousel is a row that scrolls, one slide after another. Browsers that can draw its arrows and dots.
  ".bpb-carousel{--bpb-dot:var(--bpb-c-inputBorder);--bpb-dot-active:var(--bpb-c-link);--bpb-arrow-bg:var(--bpb-c-page);--bpb-arrow-color:var(--bpb-c-text)}.bpb-carousel__viewport{overflow:auto hidden;touch-action:auto;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scrollbar-width:thin}.bpb-carousel__track{will-change:auto}.bpb-carousel__slide{scroll-snap-align:start}",
  ".bpb-carousel__viewport:focus-visible{outline:2px solid var(--bpb-c-link);outline-offset:2px}@media (prefers-reduced-motion:no-preference){.bpb-carousel__viewport{scroll-behavior:smooth}}",
  '@supports selector(::scroll-button(right)){.bpb-carousel--arrows>.bpb-carousel__viewport,.bpb-carousel--dots>.bpb-carousel__viewport{scrollbar-width:none}.bpb-carousel--arrows>.bpb-carousel__viewport::scroll-button(left){content:"\\2039" / attr(data-previous)}.bpb-carousel--arrows>.bpb-carousel__viewport::scroll-button(right){content:"\\203A" / attr(data-next)}.bpb-carousel__viewport::scroll-button(*){line-height:1}}',
  '@supports selector(::scroll-marker){.bpb-carousel--dots>.bpb-carousel__viewport{scroll-marker-group:after}.bpb-carousel__viewport::scroll-marker-group{gap:14px}.bpb-carousel--dots>.bpb-carousel__viewport .bpb-carousel__slide::scroll-marker{content:"" / attr(data-name)}.bpb-carousel--dots-inside>.bpb-carousel__viewport::scroll-marker-group{position:absolute;left:0;right:0;bottom:14px;margin:0;z-index:3}}',
  "@media print{.bpb-carousel__viewport{overflow:visible}.bpb-carousel__track{flex-wrap:wrap}}",
  ".bpb-gallery-empty{display:none}.bpb-ic__media{background-color:var(--bpb-c-surface)}",
  ".bpb-tc--default .bpb-tc__card{background-color:var(--bpb-c-page);color:var(--bpb-c-text);border-color:var(--bpb-c-border)}.bpb-tc{--bpb-tc-bubble:var(--bpb-c-page)}.bpb-tc__bubble{color:var(--bpb-c-text);border:1px solid var(--bpb-c-border)}.bpb-tc__job{opacity:1}.bpb-tc__mark{color:var(--bpb-c-link)}",
  ".bpb-tc.bpb-carousel .bpb-carousel__viewport{margin:0;padding:6px 8px 14px;scroll-padding-inline:8px}@media (min-width:48rem){@supports selector(::scroll-button(right)){.bpb-tc.bpb-carousel--arrows:not(.bpb-carousel--arrows-outside)>.bpb-carousel__viewport{margin:0 44px}}}",
  ".bpb-logos__wordmark{color:var(--bpb-c-text)}.bpb-logos__logo.bpb-logos__wordmark,.bpb-logos__name{opacity:1}.bpb-logos--grayscale .bpb-logos__item:hover .bpb-logos__wordmark{color:inherit}.bpb-logos--boxes .bpb-logos__box{background-color:var(--bpb-c-page);color:var(--bpb-c-text);border-color:var(--bpb-c-border)}",
  "@supports not selector(::scroll-button(right)){.bpb-logos.bpb-carousel .bpb-carousel__viewport{margin:0}}",
  ".bpb-slides{--bpb-arrow-bg:rgba(8,12,16,.6);--bpb-arrow-color:#fff;--bpb-dot:rgba(255,255,255,.75);--bpb-dot-active:#fff}.bpb-slides:not(.bpb-carousel--dots-inside){--bpb-dot:var(--bpb-c-inputBorder);--bpb-dot-active:var(--bpb-c-link)}.bpb .bpb-slides__title{color:inherit}.bpb-slides__desc{opacity:1}.bpb-slides__slide--image .bpb-slides__overlay{background-color:rgba(0,0,0,.5)}.bpb-carousel--dots-inside .bpb-slides__inner{padding-bottom:72px}",
  // The shape of each picture in a row that fills its width, by tenths.
  ...Array.from(
    { length: 49 },
    (_, i) => `.bpb-r--${String(i + 2)}{--bpb-r:${String((i + 2) / 10)}}`,
  ),
  ".bpb-toc{background-color:var(--bpb-c-page);color:var(--bpb-c-text);border-color:var(--bpb-c-border);--bpb-toc-marker:var(--bpb-c-muted);--bpb-toc-active:var(--bpb-c-link)}.bpb-toc__header{border-color:var(--bpb-c-border);list-style:none}.bpb-toc__header::-webkit-details-marker{display:none}summary.bpb-toc__header{cursor:pointer}.bpb-toc__header:focus-visible{outline:2px solid var(--bpb-c-link);outline-offset:-2px}",
  ".bpb .bpb-toc__link{color:var(--bpb-c-text)}.bpb .bpb-toc__link:hover{color:var(--bpb-c-text);background-color:var(--bpb-c-surface);text-decoration:underline}.bpb .bpb-toc__toggle{color:inherit}details:not([open])>.bpb-toc__header .bpb-toc__toggle svg{transform:rotate(-90deg)}",
  // Networks' own colours, darkened where white words on them couldn't be read.
  ".bpb-share{--bpb-share-text:currentcolor}.bpb-share--custom{--bpb-share-secondary:var(--bpb-c-onAccent)}.bpb-share--official :is(.bpb-share__btn--facebook){--bpb-share-brand:#0f62d0}.bpb-share--official .bpb-share__btn--pinterest{--bpb-share-brand:#c9001f}.bpb-share--official .bpb-share__btn--reddit{--bpb-share-brand:#c23600}.bpb-share--official .bpb-share__btn--telegram{--bpb-share-brand:#146f99}.bpb-share--official .bpb-share__btn--whatsapp{--bpb-share-brand:#12783c}",
  ".bpb .bpb-share--gradient .bpb-share__btn{background-image:linear-gradient(135deg,transparent 45%,rgba(0,0,0,.16))}.bpb .bpb-share--framed .bpb-share__btn:not(:hover,:focus-visible){color:currentcolor}.bpb-share--minimal .bpb-share__icon{color:color-mix(in srgb,var(--bpb-share-c) 60%,currentcolor)}",
  ".bpb .bpb-share--boxed .bpb-share__btn,.bpb .bpb-share--boxed.bpb-share--view-text .bpb-share__btn{background-color:var(--bpb-c-page);color:var(--bpb-share-text)}.bpb-share--boxed{color:var(--bpb-c-text)}.bpb .bpb-share__btn:focus-visible{outline-color:currentcolor}",
  // A tall picture in a short frame: it moves to its other end when pointed at, or as the page scrolls.
  ".bpb-scrollimg__frame{background-color:var(--bpb-c-surface);border-color:var(--bpb-c-border)}.bpb-scrollimg__caption{opacity:1}.bpb-scrollimg:not(.bpb-scrollimg--manual) .bpb-scrollimg__img{width:100%;height:100%;object-fit:cover;object-position:0 0;transition:object-position 4s linear}.bpb-scrollimg--down .bpb-scrollimg__img.bpb-scrollimg__img.bpb-scrollimg__img{object-position:0 100%}.bpb-scrollimg--right .bpb-scrollimg__img.bpb-scrollimg__img.bpb-scrollimg__img{object-position:100% 0}",
  ...(
    [
      ["up", "0 100%"],
      ["down", "0 0"],
      ["left", "100% 0"],
      ["right", "0 0"],
    ] as const
  ).flatMap(([way, end]) => [
    `.bpb-scrollimg--hover.bpb-scrollimg--${way} .bpb-scrollimg__frame:is(:hover,:focus-visible) .bpb-scrollimg__img.bpb-scrollimg__img{object-position:${end}}`,
    `@keyframes bpb-scrollimg-${way}{to{object-position:${end}}}`,
    `@media (prefers-reduced-motion:no-preference){@supports (animation-timeline:view()){.bpb-scrollimg--scroll.bpb-scrollimg--${way} .bpb-scrollimg__img{animation:bpb-scrollimg-${way} linear both;animation-timeline:view()}}}`,
  ]),
  // By touch, and for people who asked for less motion, the frame scrolls instead.
  "@media (hover:none),(prefers-reduced-motion:reduce){.bpb-scrollimg--hover .bpb-scrollimg__frame{overflow:auto;overscroll-behavior:contain}.bpb-scrollimg--hover .bpb-scrollimg__img.bpb-scrollimg__img.bpb-scrollimg__img{height:auto;transition:none}.bpb-scrollimg--hover.bpb-scrollimg--axis-x .bpb-scrollimg__img.bpb-scrollimg__img.bpb-scrollimg__img{width:auto;height:100%}.bpb-scrollimg__badge{display:none}}",
  ".bpb-menu-anchor{scroll-margin-top:1rem}",
  // A chart: its colours in an order neighbours are told apart in, on white and on near-black.
  ...["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"].map(
    (color, i) =>
      `.bpb-chart__c--${String(i + 1)}{--bpb-chart-c:${color};--bpb-chart-on:${[0, 5, 6].includes(i) ? "#ffffff" : "#191919"}}`,
  ),
  ".bpb-chart{--bpb-chart-text:currentcolor;container-type:inline-size}.bpb-chart__title{margin:0 0 .5rem;font-weight:700;color:var(--bpb-chart-title,inherit);font-size:calc(var(--bpb-chart-title-size,18)*1px)}.bpb-chart__canvas{height:auto;min-height:0}.bpb-chart svg{display:block;width:100%;height:auto;overflow:visible}.bpb-chart__round svg{max-width:22rem;margin:auto}.bpb-chart__narrow{display:none}@container (max-width:30rem){.bpb-chart__wide{display:none}.bpb-chart__narrow{display:block}}",
  ".bpb-chart__words{font-size:12px;fill:var(--bpb-chart-text)}@container (min-width:56rem){.bpb-chart__wide .bpb-chart__words{font-size:9.5px}}.bpb-chart__on{fill:var(--bpb-chart-on);font-weight:600;pointer-events:none}.bpb-chart__grid,.bpb-chart__axis{stroke:var(--bpb-chart-grid,var(--bpb-c-border));stroke-width:1}.bpb-chart__axis{stroke:var(--bpb-chart-grid,var(--bpb-c-inputBorder))}.bpb-chart__mark{fill:var(--bpb-chart-c)}.bpb-chart__slice{fill:var(--bpb-chart-c);stroke:var(--bpb-c-page);stroke-width:2}.bpb-chart__line{fill:none;stroke:var(--bpb-chart-c);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}.bpb-chart__area{fill:var(--bpb-chart-c);fill-opacity:.12}.bpb-chart__dot{fill:var(--bpb-chart-c);stroke:var(--bpb-c-page);stroke-width:2}.bpb-chart__near{fill:transparent}.bpb-chart__point:hover .bpb-chart__dot{r:6px}.bpb-chart__mark:hover,.bpb-chart__slice:hover{filter:brightness(.9)}",
  ".bpb .bpb-chart__legend{display:flex;flex-wrap:wrap;gap:.25rem 1rem;margin:0 0 .5rem;padding:0;list-style:none;font-size:.875rem;color:var(--bpb-chart-text)}.bpb-chart__key{display:inline-block;width:.75rem;height:.75rem;margin-inline-end:.4rem;border-radius:3px;background:var(--bpb-chart-c);print-color-adjust:exact;forced-color-adjust:none}.bpb-chart--round .bpb-chart__legend{justify-content:center}.bpb-chart__more{margin-top:.5rem}.bpb-chart__more>summary{cursor:pointer;width:fit-content;font-size:.875rem;color:var(--bpb-c-link)}.bpb .bpb-chart__table th,.bpb .bpb-chart__table td{border-color:var(--bpb-c-border)}.bpb .bpb-chart__table thead th{background-color:var(--bpb-c-surface);color:var(--bpb-c-text)}@media (forced-colors:active){.bpb-chart__mark,.bpb-chart__slice,.bpb-chart__line,.bpb-chart__dot{forced-color-adjust:none}}",
  // The link back to the top: shown, and its ring filled, by the page's own scrolling.
  ".bpb-btt{color:var(--bpb-c-onAccent);opacity:1;visibility:visible;translate:none;--bpb-btt-ring:var(--bpb-c-onAccent)}.bpb-btt:is(:hover,:focus-visible){color:var(--bpb-c-onAccent)}.bpb-btt__ring{display:none}@keyframes bpb-btt-show{0%,99%{opacity:0;visibility:hidden}100%{opacity:1;visibility:visible}}@keyframes bpb-btt-fill{to{stroke-dashoffset:0}}@supports (animation-timeline:scroll()){.bpb-btt--later{animation:bpb-btt-show linear both;animation-timeline:scroll(root);animation-range:0 400px}.bpb-btt__ring{display:block}.bpb-btt__bar{transition:none;animation:bpb-btt-fill linear both;animation-timeline:scroll(root)}}",
  ".bpb :has(.bpb-btt:not(.bpb-btt--inline)){z-index:40}",
  // The site's name, where a page is in it, and its pages.
  ".bpb .bpb-site-title__name a{color:inherit}.bpb-breadcrumbs{color:currentcolor}.bpb-breadcrumbs__sep{color:var(--bpb-c-muted)}.bpb a.bpb-breadcrumbs__link{color:var(--bpb-c-link)}.bpb-breadcrumbs__current{color:currentcolor}.bpb-breadcrumbs__current,.bpb-breadcrumbs__link{overflow-wrap:anywhere}",
  ".bpb-sitemap{--bpb-sitemap-marker:var(--bpb-c-muted)}.bpb .bpb-sitemap__title{border-bottom-color:var(--bpb-c-border)}.bpb .bpb-sitemap__link{color:var(--bpb-c-link);overflow-wrap:anywhere}.bpb .bpb-sitemap__link:is(:hover,:focus-visible){color:var(--bpb-c-link)}",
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
  /** The footer's, where they differ: the site's, on an exhibit's pages (T-207h). */
  readonly footer?: Pick<BlueprintTheme, "colors" | "fonts">;
}

export function blueprintThemeCss(theme: BlueprintTheme): string {
  const varsOf = ({ colors, fonts }: Pick<BlueprintTheme, "colors" | "fonts">) => [
    ...Object.entries(colors).map(([role, color]) => `--bpb-c-${role}:${color}`),
    ...Object.entries(fonts).flatMap(([font, stack]) => [
      `--bpb-f-${font}-family:${stack}`,
      `--bpb-f-${font}-weight:${font === "heading" ? "700" : "400"}`,
    ]),
  ];
  const vars = [...varsOf(theme), `--bpb-content-width:${theme.contentWidth}`];
  return (
    `.bpb{${vars.join(";")}}` +
    (theme.footer === undefined ? "" : `.site-footer .bpb{${varsOf(theme.footer).join(";")}}`) +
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
    // Kept for screen readers where the first section stands in its place (S-3720).
    ".blueprint-page>h1.title-over{position:absolute;width:1px;height:1px;margin:0;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}",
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
