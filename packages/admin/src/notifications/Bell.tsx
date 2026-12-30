/**
 * The notification bell in the top bar (T-202b, D-820), beside the settings
 * cog and there for people who have no cog. The number is what the person
 * hasn't read; the button's name says it in words. The panel is a chunk of
 * its own, loaded when it is first opened.
 */
import { Suspense, useRef, useState } from "react";
import { Button, Dialog, Popover } from "react-aria-components";
import { useLocation } from "react-router";
import { t } from "../i18n";
import { useNotificationCount } from "./data";
import styles from "./bell.module.css";
import { lazyPart } from "../lazyScreen";

const Panel = lazyPart(() => import("./Panel"));
const Pulse = lazyPart(() => import("./Pulse"));
/**
 * Whether the bell pulses, and which time (S-3400; John, 2026-12-30: the bell
 * says it, not a box over the page): when a page is first opened with
 * something unread or urgent, each time more comes, and on every screen
 * gone to while something is urgent. Not once the bell has been opened,
 * until more comes. Each time it is over in under five seconds, and never
 * runs for people who ask for less motion (pulse.module.css).
 */
function usePulse(waiting: number, urgent: boolean, open: boolean): string | undefined {
  const { pathname } = useLocation();
  const [was, setWas] = useState({ waiting: 0, turn: 0, seen: 0 });
  if (waiting !== was.waiting || (open && was.seen !== was.turn)) {
    const turn = waiting > was.waiting ? was.turn + 1 : was.turn;
    setWas({ waiting, turn, seen: open ? turn : was.seen });
  }
  if (open || waiting === 0 || was.seen === was.turn) return undefined;
  return `${String(was.turn)}${urgent ? pathname : ""}`;
}

export function NotificationBell() {
  const count = useNotificationCount().data;
  const unread = count?.unread;
  const urgent = count?.urgent.length ?? 0;
  const [open, setOpen] = useState(false);
  // One that is urgent waits until it is dealt with, read or not.
  const pulse = usePulse(
    (unread ?? 0) + (count?.urgent.filter((n) => n.read).length ?? 0),
    urgent > 0,
    open,
  );
  const bell = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={bell}
        className={styles.bell}
        aria-label={
          unread === undefined
            ? t("notifications.title")
            : t("notifications.bell", { count: unread, urgent })
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        onPress={() => {
          setOpen((was) => !was);
        }}
      >
        {pulse === undefined ? null : (
          <Suspense fallback={null}>
            <Pulse key={pulse} urgent={urgent > 0} />
          </Suspense>
        )}
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 2a1.75 1.75 0 0 0-1.75 1.75v.54A6.5 6.5 0 0 0 5.5 10.5v4.1L3.6 17.3a.9.9 0 0 0 .74 1.4h15.32a.9.9 0 0 0 .74-1.4l-1.9-2.7v-4.1a6.5 6.5 0 0 0-4.75-6.21v-.54A1.75 1.75 0 0 0 12 2Zm-2.6 18a2.6 2.6 0 0 0 5.2 0Z" />
        </svg>
        {unread === undefined || (unread === 0 && urgent === 0) ? null : (
          <span className={styles.badge} aria-hidden="true">
            {unread > 99 ? "99+" : unread === 0 ? "!" : unread}
          </span>
        )}
      </Button>
      {/* Not modal: the page behind stays there for a screen reader, and a press on it closes this. */}
      <Popover
        isNonModal
        triggerRef={bell}
        isOpen={open}
        onOpenChange={setOpen}
        shouldCloseOnInteractOutside={(on) => bell.current?.contains(on) !== true}
        className={styles.popover}
        placement="bottom end"
        offset={6}
        containerPadding={8}
      >
        <Dialog className={styles.dialog} aria-label={t("notifications.title")}>
          <Suspense fallback={<p role="status">{t("common.loading")}</p>}>
            <Panel
              onClose={() => {
                setOpen(false);
              }}
            />
          </Suspense>
        </Dialog>
      </Popover>
    </>
  );
}
