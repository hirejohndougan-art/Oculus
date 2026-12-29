/** A chosen picture made into a small square JPEG in the browser: nothing larger ever leaves it. */
import { MAX_STAFF_PHOTO_BYTES } from "@oculus/core/staff-profile-parts";

const SIDE = 512;

export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => {
      reject(new Error("unreadable"));
    };
    reader.readAsDataURL(file);
  });
}

/** The part of a picture shown when its middle square is brought `zoom` times closer. */
export function middleSquare(
  width: number,
  height: number,
  zoom: number,
): { readonly x: number; readonly y: number; readonly side: number } {
  const side = Math.min(width, height) / Math.max(1, zoom);
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}

function loaded(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve(image);
    };
    image.onerror = () => {
      reject(new Error("not a picture"));
    };
    image.src = source;
  });
}

/** The picture's middle square as a JPEG in base64, without the camera's own notes (place, time). */
export async function squarePhoto(source: string, zoom: number): Promise<string> {
  const image = await loaded(source);
  const { x, y, side } = middleSquare(image.naturalWidth, image.naturalHeight, zoom);
  const canvas = document.createElement("canvas");
  canvas.width = SIDE;
  canvas.height = SIDE;
  const paper = canvas.getContext("2d");
  if (paper === null || side <= 0) throw new Error("not a picture");
  // A see-through picture gets a white ground.
  paper.fillStyle = "#fff";
  paper.fillRect(0, 0, SIDE, SIDE);
  paper.drawImage(image, x, y, side, side, 0, 0, SIDE, SIDE);
  for (const quality of [0.88, 0.75, 0.6, 0.4]) {
    const data = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
    if ((data.length * 3) / 4 <= MAX_STAFF_PHOTO_BYTES) return data;
  }
  throw new Error("too large");
}
