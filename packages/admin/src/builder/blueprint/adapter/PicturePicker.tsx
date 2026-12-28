/**
 * The picture picker of the page builder (T-199c, S-2750): "Add a photo",
 * over the editor. The page keeps the picture by its ID, never its address
 * (D-634), with the words that say where it is from.
 */
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { Button } from "../../../components/ui";
import { t } from "../../../i18n";
import { AddPicture } from "../../../pictures/AddPicture";
import type { PickedMedia } from "../wp";
import styles from "./PicturePicker.module.css";
import type { Pictures } from "./pictures";

export function PicturePicker(props: {
  readonly siteId: string;
  readonly pictures: Pictures;
  readonly title: string;
  readonly addWords?: string;
  /** Undefined when the person closes the picker without choosing. */
  readonly onDone: (picked: PickedMedia | undefined) => void;
}) {
  const close = () => {
    props.onDone(undefined);
  };
  return (
    <ModalOverlay
      className={styles.overlay}
      isOpen
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Modal className={styles.modal}>
        <Dialog className={styles.dialog}>
          <div className={styles.head}>
            <Heading slot="title" className={styles.title}>
              {props.title}
            </Heading>
            <Button variant="secondary" onPress={close}>
              {t("builder.bp.pick.close")}
            </Button>
          </div>
          <AddPicture
            siteId={props.siteId}
            pictures={props.pictures}
            done={props.onDone}
            back={close}
            addWords={props.addWords}
          />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
