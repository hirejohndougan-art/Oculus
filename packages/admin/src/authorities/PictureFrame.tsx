/**
 * The main picture of a card in its upright frame, like a photo print
 * (S-2880, John: never a circle, never a silhouette), showing the part of it
 * staff chose, or else the person where they are tagged, or its middle.
 */
import { useState } from "react";
import { thumbUrl } from "../photoviewer/thumbs";
import { DrawnPhoto, useNaturalSize } from "../photoviewer/DrawnPhoto";
import type { TagRegion } from "../phototags/model";
import { fileUrl } from "../records/FileViewer";
import { partFor, type AuthorityPhoto } from "./pictures";
import styles from "./Card.module.css";

/** A part narrower than this would be blurred from the small copy: the file itself is drawn. */
const SMALL_PART = 0.4;

/** The picture without its recipe, for a copy made with it. */
function asShown(photo: AuthorityPhoto): AuthorityPhoto {
  const { fileId, recordId, title, state, source, tag } = photo;
  return { fileId, recordId, title, state, source, ...(tag === undefined ? {} : { tag }) };
}

export function PictureFrame(props: {
  readonly photo: AuthorityPhoto;
  readonly part?: TagRegion | undefined;
}) {
  const { photo } = props;
  const [failed, setFailed] = useState(false);
  // The small copy is the picture as shown already; its file needs the recipe,
  // and a tag, drawn on the file as uploaded, is found on a turned one only there.
  const turnedTag =
    props.part === undefined && photo.tag !== undefined && photo.adjust !== undefined;
  const whole = failed || turnedTag || ((props.part ?? photo.tag)?.w ?? 1) < SMALL_PART;
  const src = whole
    ? fileUrl(photo.recordId, photo.fileId, "view")
    : thumbUrl(photo.recordId, photo.fileId, photo.adjust);
  const size = useNaturalSize(src, true, () => {
    setFailed(true);
  });
  if (size === undefined) return <span className={styles.framePicture} aria-busy={!failed} />;
  return (
    <DrawnPhoto
      className={styles.framePicture}
      src={src}
      adjust={whole ? photo.adjust : undefined}
      part={props.part ?? partFor(whole ? photo : asShown(photo), size)}
      alt=""
    />
  );
}
