/**
 * A topic's text (S-3320): the guides' Markdown drawn as React's own
 * elements, never as HTML. A link to another guide opens that topic in help;
 * any other opens in a new tab.
 */
import type { ReactNode } from "react";
import { linkTarget, type Block, type Inline } from "./guides";
import { helpPath } from "./places";
import css from "./help.module.css";

interface Shared {
  /** The topic the text is from, which its links are relative to. */
  readonly from: string;
  /** Whether a topic can be opened: a managers' guide isn't linked for others. */
  readonly has: (topic: string) => boolean;
  readonly onTopic: (topic: string) => void;
}

function Words(props: Shared & { readonly inside: readonly Inline[] }): ReactNode {
  const { inside, ...shared } = props;
  return inside.map((i, n) => {
    if (i.type === "text") return i.text;
    if (i.type === "code") return <code key={n}>{i.text}</code>;
    const words = <Words {...shared} inside={i.inside} />;
    if (i.type !== "link") {
      return i.type === "strong" ? <strong key={n}>{words}</strong> : <em key={n}>{words}</em>;
    }
    const to = linkTarget(shared.from, i.href);
    if (to === undefined || ("topic" in to && !shared.has(to.topic))) {
      return <span key={n}>{words}</span>;
    }
    return "topic" in to ? (
      <a
        key={n}
        href={helpPath(to.topic)}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          shared.onTopic(to.topic);
        }}
      >
        {words}
      </a>
    ) : (
      <a key={n} href={to.url} target="_blank" rel="noopener noreferrer">
        {words}
      </a>
    );
  });
}

export function GuideText(props: Shared & { readonly blocks: readonly Block[] }): ReactNode {
  const { blocks, ...shared } = props;
  return blocks.map((b, n) => {
    switch (b.type) {
      case "heading":
        return (
          <h3 key={n} className={css.part}>
            <Words {...shared} inside={b.inside} />
          </h3>
        );
      case "paragraph":
        return (
          <p key={n}>
            <Words {...shared} inside={b.inside} />
          </p>
        );
      case "code":
        return (
          // It scrolls sideways on its own, so the keyboard must reach it.
          <pre key={n} className={css.code} tabIndex={0}>
            <code>{b.text}</code>
          </pre>
        );
      case "list": {
        const items = b.items.map((item, k) => (
          <li key={k}>
            <GuideText {...shared} blocks={item} />
          </li>
        ));
        return b.start === undefined ? (
          <ul key={n}>{items}</ul>
        ) : (
          <ol key={n} start={b.start}>
            {items}
          </ol>
        );
      }
      case "table":
        return (
          <div key={n} className={css.wide} tabIndex={0} role="group">
            <table>
              <thead>
                <tr>
                  {b.head.map((cell, k) => (
                    <th key={k} scope="col">
                      <Words {...shared} inside={cell} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {b.rows.map((row, k) => (
                  <tr key={k}>
                    {row.map((cell, c) => (
                      <td key={c}>
                        <Words {...shared} inside={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}
