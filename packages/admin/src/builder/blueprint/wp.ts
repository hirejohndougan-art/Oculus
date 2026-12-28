/**
 * What the copied Blueprint files use in place of WordPress (T-199b,
 * design/blueprint-port.md): React, the words, the server and the picture
 * picker. Every copied file that used the `wp` global imports this instead.
 *
 * The server (`apiFetch`) and the picker (`media`) are given by whoever
 * opens the editor (open.ts), so nothing here knows an address.
 */
import * as React from "react";

/** One call the editor makes, with Blueprint's own path (`/bpb/v1/save`). */
export interface BlueprintRequest {
  readonly path: string;
  readonly method?: string;
  readonly data?: unknown;
}

export interface PickedMedia {
  readonly id: string | number;
  readonly url: string;
  readonly alt: string;
  /** Oculus: what goes under it and in the page's sources (S-2750). */
  readonly caption?: string;
  readonly source?: string;
  readonly entry?: string;
  /** What a site picture's own citation says, where the page doesn't reword it (S-2760). */
  readonly cited?: { readonly line: string; readonly entry: string };
  /** On no live page yet: nobody is sure it may be shown. */
  readonly held?: true;
}

export interface MediaRequest {
  readonly title: string;
  readonly type?: string;
  readonly multiple: boolean;
  readonly selection: readonly unknown[];
}

export interface BlueprintHost {
  readonly fetch: (request: BlueprintRequest) => Promise<unknown>;
  /** The pictures chosen; empty when the person closes the picker. */
  readonly media: (request: MediaRequest) => Promise<readonly PickedMedia[]>;
  /** The words in the person's language; English is the key. */
  readonly translate?: (english: string) => string;
}

let host: BlueprintHost | undefined;

export function setBlueprintHost(next: BlueprintHost): void {
  host = next;
}

function theHost(): BlueprintHost {
  if (host === undefined) throw new Error("The page builder was used before it was opened.");
  return host;
}

const translate = (english: string): string => host?.translate?.(english) ?? english;

/** WordPress's `sprintf`, for the forms Blueprint's words use: %s, %d, %1$s, %%. */
export function sprintf(format: string, ...values: readonly unknown[]): string {
  let next = 0;
  return format.replace(/%(?:(\d+)\$)?([sd%])/g, (_match, position: string | undefined, kind) => {
    if (kind === "%") return "%";
    const value = values[position === undefined ? next++ : Number(position) - 1];
    return kind === "d" ? String(Math.trunc(Number(value))) : String(value);
  });
}

export const wp = {
  element: React,
  i18n: {
    __: (english: string): string => translate(english),
    _n: (one: string, many: string, count: number): string => translate(count === 1 ? one : many),
    sprintf,
  },
  apiFetch: (request: BlueprintRequest): Promise<unknown> => theHost().fetch(request),
  media: (request: MediaRequest): Promise<readonly PickedMedia[]> => theHost().media(request),
};
