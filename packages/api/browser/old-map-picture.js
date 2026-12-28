/**
 * The scan behind an old map (T-215), handed to Allmaps as the tiles it asks
 * for. A shared host starts a process for every request (one picture took 3.4
 * seconds on 2026-12-27), so the page asks for one whole picture and cuts the
 * tiles from it here. Only when a visitor looks closer than that picture can
 * show, and the server makes picture parts at all, are parts asked for, two at
 * a time; the first that fails is the last, and the whole picture does.
 */
let whole;
let source;
let details = true;
let running = 0;
const waiting = [];

/** How much larger a tile may be drawn than the whole picture has it before its own part is asked for. */
const SOFT = 1.3;
const AT_ONCE = 2;

async function bitmapOf(address) {
  const answer = await fetch(address, { credentials: "same-origin" });
  if (!answer.ok) throw new Error(`The picture answered ${String(answer.status)}.`);
  return createImageBitmap(await answer.blob());
}

/** `{ address, width, height, service? }`: the whole picture, the scan's full size, where its parts are. */
export async function openPicture(from) {
  source = from;
  whole = await bitmapOf(from.address);
}

/**
 * A part of a picture as a tile's pixels. A tile at the picture's edge is
 * smaller than the rest (`w` × `h`); Allmaps wants every one the full size,
 * the part in its corner and nothing beside it, never stretched.
 */
function drawn(bitmap, from, w, h, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, ...from, 0, 0, w, h);
  return context.getImageData(0, 0, width, height);
}

/** Runs `work` when fewer than `AT_ONCE` are running. */
async function inTurn(work) {
  if (running >= AT_ONCE) await new Promise((go) => waiting.push(go));
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

/** The pixels of the tile an Image API address names, in `width` × `height`. */
export async function tileOf(address, width, height) {
  const named = /\/(\d+),(\d+),(\d+),(\d+)\/(\d+),(\d+)\/0\/default\.jpg$/.exec(address);
  if (named === null) throw new Error("Not a tile of this picture.");
  const [x, y, w, h, across, down] = named.slice(1).map(Number);
  const scale = whole.width / source.width;
  const cut = () =>
    drawn(whole, [x * scale, y * scale, w * scale, h * scale], across, down, width, height);
  if (across / w <= scale * SOFT || source.service === undefined || !details) return cut();
  return inTurn(async () => {
    if (!details) return cut();
    try {
      const part = await bitmapOf(
        `${source.service}/${[x, y, w, h].join(",")}/${String(across)},/0/default.jpg`,
      );
      return drawn(part, [0, 0, part.width, part.height], across, down, width, height);
    } catch {
      details = false;
      return cut();
    }
  });
}
