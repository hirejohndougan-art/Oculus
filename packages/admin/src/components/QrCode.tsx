/**
 * A QR code drawn as SVG from the `otpauth://` link (D-077: the server
 * returns the link only; the browser draws it). The encoder is `uqr` (MIT,
 * no dependencies, D-081). The picture is built from React elements, never
 * from markup text, so nothing is injected and no inline style is needed
 * under the admin's CSP. Screen readers get a label; the same key is
 * offered as text beside it for anyone who can't scan.
 */
import { encode } from "uqr";

function drawn(value: string): { readonly size: number; readonly path: string } {
  const qr = encode(value, { ecc: "M", border: 4 });
  let path = "";
  qr.data.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (dark) path += `M${String(x)} ${String(y)}h1v1h-1z`;
    });
  });
  return { size: qr.size, path };
}

/** The code as a picture file for a sign maker (T-207r): sharp at any size. Only numbers go into it. */
export function qrPicture(value: string): string {
  const { size, path } = drawn(value);
  const n = String(size);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="50mm" height="50mm" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}

export function QrCode(props: { readonly value: string; readonly label: string }) {
  const { size, path } = drawn(props.value);
  return (
    <svg
      role="img"
      aria-label={props.label}
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      width="220"
      height="220"
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#111111" />
    </svg>
  );
}
