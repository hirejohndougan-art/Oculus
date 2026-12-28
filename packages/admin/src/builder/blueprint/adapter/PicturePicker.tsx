/**
 * The picture picker of the page builder (T-199c, S-2750): "Add a photo",
 * over the editor. The page keeps the picture by its ID, never its address
 * (D-634), with the words that say where it is from.
 */
import { AddPicture } from "../../../pictures/AddPicture";
import { PictureDialog } from "../../../pictures/PictureDialog";
import type { PickedMedia } from "../wp";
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
    <PictureDialog title={props.title} close={close}>
      <AddPicture
        siteId={props.siteId}
        pictures={props.pictures}
        done={props.onDone}
        back={close}
        addWords={props.addWords}
      />
    </PictureDialog>
  );
}
