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
import { Suspense, lazy, type ComponentType, type ReactNode } from "react";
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
        onPress={() => {
          page.reload();
        }}
      >
        {t("common.load_again")}
      </Button>
    </div>
  );
}

async function fetchScreen<P extends object>(
  load: () => Promise<ComponentType<P>>,
): Promise<{ default: ComponentType<P> }> {
  const ready = async () => {
    const screen = await load();
    // Its words in the person's language too (S-553), so it isn't first drawn in English.
    await screenWordsReady();
    return { default: screen };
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

export function lazyScreen<P extends object>(
  load: () => Promise<ComponentType<P>>,
): (props: P) => ReactNode {
  const Screen = lazy(() => fetchScreen(load));
  return function LazyScreen(props: P) {
    return (
      <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
        <Screen {...props} />
      </Suspense>
    );
  };
}
