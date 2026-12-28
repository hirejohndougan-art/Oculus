/**
 * A picture as it is shown to everyone: the file as uploaded, turned,
 * mirrored, cropped and toned by its recipe (D-430), and only a part of it
 * when one is given. Drawn by the browser with core's `adjustedDrawing`, as
 * the public pages draw one, so nothing is made on the server and a recipe
 * can be tried before it is saved. With no recipe and no part it is a plain
 * image.
 */
import { useEffect, useId, useState } from "react";
import {
  NO_IMAGE_ADJUSTMENT,
  adjustedDrawing,
  isNoImageAdjustment,
  type ImageAdjustment,
} from "@oculus/core/image-adjustments";
import type { TagRegion } from "../phototags/model";

export interface PhotoSize {
  readonly width: number;
  readonly height: number;
}

/** The size of a picture's own file once it has loaded; undefined until then. */
export function useNaturalSize(
  src: string,
  wanted = true,
  onError?: () => void,
): PhotoSize | undefined {
  const [read, setRead] = useState<{ readonly src: string; readonly size: PhotoSize }>();
  useEffect(() => {
    if (!wanted) return undefined;
    const image = new Image();
    let live = true;
    image.onload = () => {
      if (live && image.naturalWidth > 0) {
        setRead({ src, size: { width: image.naturalWidth, height: image.naturalHeight } });
      }
    };
    image.onerror = () => {
      if (live) onError?.();
    };
    image.src = src;
    return () => {
      live = false;
    };
    // A new way to say it failed is no reason to load the picture again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, wanted]);
  return read?.src === src ? read.size : undefined;
}

export interface DrawnPhotoProps {
  readonly src: string;
  readonly adjust?: ImageAdjustment | undefined;
  /** In fractions of the picture as shown; left out for all of it. */
  readonly part?: TagRegion | undefined;
  /** `""` when the words beside it say what it is. */
  readonly alt: string;
  readonly className?: string | undefined;
  readonly onError?: (() => void) | undefined;
}

export function DrawnPhoto(props: DrawnPhotoProps) {
  const { src, part, alt, className } = props;
  const adjust = props.adjust ?? NO_IMAGE_ADJUSTMENT;
  const plain = part === undefined && isNoImageAdjustment(adjust);
  const size = useNaturalSize(src, !plain, props.onError);
  const filterId = useId();
  if (plain) {
    return (
      <img
        className={className}
        src={src}
        alt={alt}
        draggable={false}
        onError={() => props.onError?.()}
      />
    );
  }
  // A crop that no longer fits its file is left out, as everywhere else.
  const drawn =
    size === undefined
      ? undefined
      : (adjustedDrawing(adjust, size) ?? adjustedDrawing(NO_IMAGE_ADJUSTMENT, size));
  if (size === undefined || drawn === undefined) {
    return <span className={className} aria-busy="true" />;
  }
  const [left = 0, top = 0] = drawn.viewBox.split(" ").map(Number);
  const box =
    part === undefined
      ? drawn.viewBox
      : [
          left + part.x * drawn.width,
          top + part.y * drawn.height,
          part.w * drawn.width,
          part.h * drawn.height,
        ].join(" ");
  const filtered = drawn.greyscale || drawn.tone !== undefined;
  return (
    <svg
      className={className}
      viewBox={box}
      preserveAspectRatio={part === undefined ? "xMidYMid meet" : "xMidYMid slice"}
      focusable="false"
      {...(alt === "" ? { "aria-hidden": true } : { role: "img", "aria-label": alt })}
    >
      {filtered ? (
        <filter id={filterId} colorInterpolationFilters="sRGB">
          {drawn.greyscale ? <feColorMatrix type="saturate" values="0" /> : null}
          {drawn.tone === undefined ? null : (
            <feComponentTransfer>
              <feFuncR type="table" tableValues={drawn.tone} />
              <feFuncG type="table" tableValues={drawn.tone} />
              <feFuncB type="table" tableValues={drawn.tone} />
            </feComponentTransfer>
          )}
        </filter>
      ) : null}
      <image
        href={src}
        width={size.width}
        height={size.height}
        preserveAspectRatio="none"
        {...(drawn.transform === "" ? {} : { transform: drawn.transform })}
        {...(filtered ? { filter: `url(#${filterId})` } : {})}
      />
    </svg>
  );
}
