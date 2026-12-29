/**
 * The notification bell in the top bar (T-202b, D-820), beside the settings
 * cog and there for people who have no cog. The number is what the person
 * hasn't read; the button's name says it in words. The panel is a chunk of
 * its own, loaded when it is first opened.
 */
import { Suspense, useRef, useState } from "react";
import { Button, Dialog, Popover } from "react-aria-components";
import { t } from "../i18n";
import { useNotificationCount } from "./data";
import styles from "./bell.module.css";
import { lazyPart } from "../lazyScreen";

const Panel = lazyPart(() => import("./Panel"));
const UrgentBanner = lazyPart(() => import("./Urgent"));

/** What is urgent, above every screen; nothing at all otherwise (T-202d). */
export function UrgentNotifications() {
  const urgent = useNotificationCount().data?.urgent ?? [];
  return urgent.length === 0 ? null : (
    <Suspense fallback={null}>
      <UrgentBanner urgent={urgent} />
    </Suspense>
  );
}

export function NotificationBell() {
  const unread = useNotificationCount().data?.unread;
  const [open, setOpen] = useState(false);
  const bell = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        ref={bell}
        className={styles.bell}
        aria-label={
          unread === undefined
            ? t("notifications.title")
            : t("notifications.bell", { count: unread })
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        onPress={() => {
          setOpen((was) => !was);
        }}
      >
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 2a1.75 1.75 0 0 0-1.75 1.75v.54A6.5 6.5 0 0 0 5.5 10.5v4.1L3.6 17.3a.9.9 0 0 0 .74 1.4h15.32a.9.9 0 0 0 .74-1.4l-1.9-2.7v-4.1a6.5 6.5 0 0 0-4.75-6.21v-.54A1.75 1.75 0 0 0 12 2Zm-2.6 18a2.6 2.6 0 0 0 5.2 0Z" />
        </svg>
        {unread === undefined || unread === 0 ? null : (
          <span className={styles.badge} aria-hidden="true">
            {unread > 99 ? "99+" : unread}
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
