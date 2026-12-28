/** The window over the screen that pictures are added, answered for and cropped in (S-2750, S-2810). */
import type { ReactNode } from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import "../builder/words";
import { Button } from "../components/ui";
import { t } from "../i18n";
import styles from "./PictureDialog.module.css";

export function PictureDialog(props: {
  readonly title: string;
  readonly close: () => void;
  readonly children: ReactNode;
}) {
  return (
    <ModalOverlay
      className={styles.overlay}
      isOpen
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
    >
      <Modal className={styles.modal}>
        <Dialog className={styles.dialog}>
          <div className={styles.head}>
            <Heading slot="title" className={styles.title}>
              {props.title}
            </Heading>
            <Button variant="secondary" onPress={props.close}>
              {t("builder.bp.pick.close")}
            </Button>
          </div>
          {props.children}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
