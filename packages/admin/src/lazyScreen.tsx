/**
 * A screen fetched when it is first shown (S-552): every route's screen is
 * one, except the few the first load really needs (App.tsx's own imports,
 * listed in routes.test.ts, which fails when any other is added). Its code
 * is a file of its own, so a new screen never makes the first download
 * larger.
 *
 *   const Donors = lazyScreen(() => import("./accessions/Donors").then((m) => m.Donors));
 *
 * While it is fetched the page says it is loading. When it can't be fetched
 * (the connection dropped, or the server was updated while this page was
 * open, so the old files are gone), it is asked for once more, and then the
 * page says so and offers to load again, which fetches the new version. The
 * rest of the admin stays as it is.
 */
import {
  Suspense,
  lazy,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from "react";
import { Button, Note } from "./components/ui";
import { screenWordsReady, t } from "./i18n";

/** How long to wait before asking a second time. */
const AGAIN_MS = 400;

/** Set apart so a test can see it asked for. */
export const page = {
  reload: (): void => {
    window.location.reload();
  },
};

function NotLoaded() {
  return (
    <div role="alert">
      <Note tone="amber">{t("common.screen_not_loaded")}</Note>
      <Button
        variant="secondary"
        onPress={() => {
          page.reload();
        }}
      >
        {t("common.load_again")}
      </Button>
    </div>
  );
}

/** Fetches a file's component, asking twice; what says it couldn't be had when it can't. */
async function fetchPart<C>(load: () => Promise<{ default: C }>): Promise<{
  default: C | typeof NotLoaded;
}> {
  const ready = async () => {
    const part = await load();
    // Its words in the person's language too (S-553), so it isn't first drawn in English.
    await screenWordsReady();
    return part;
  };
  try {
    return await ready();
  } catch {
    await new Promise((resolve) => setTimeout(resolve, AGAIN_MS));
  }
  try {
    return await ready();
  } catch {
    return { default: NotLoaded };
  }
}

/**
 * React's `lazy` for a part of a screen, or a screen with a loading line of
 * its own (S-2011): use this one, never React's. With React's, a file that
 * can't be fetched (the server was updated while this page was open) is an
 * error that takes the whole admin off the screen, with whatever was typed
 * and not saved. This asks twice as `lazyScreen` does, then says so in the
 * part's own place.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as React's own `lazy`: any component's props
export function lazyPart<C extends ComponentType<any>>(
  load: () => Promise<{ default: C }>,
): LazyExoticComponent<C> {
  // What stands in for it takes no props, so it fits wherever the part does.
  return lazy(async () => (await fetchPart(load)) as { default: C });
}

export function lazyScreen<P extends object>(
  load: () => Promise<ComponentType<P>>,
): (props: P) => ReactNode {
  const Screen = lazyPart(async () => ({ default: await load() }));
  return function LazyScreen(props: P) {
    return (
      <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
        <Screen {...props} />
      </Suspense>
    );
  };
}
