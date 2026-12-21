/**
 * Live preview of Site Settings in the canvas. The canvas page prints the
 * saved Site Settings CSS in its own <style id="bpb-kit-inline-css">; the
 * editor puts a copy built from the current, possibly unsaved settings right
 * after it and turns the saved one off, so changes (including dark mode)
 * show at once without reloading the preview, and Undo reverts them.
 */
import { config } from './store';
import { kitCss } from './kit-css';

const SAVED_ID = 'bpb-kit-inline-css';
const LIVE_ID = 'bpb-kit-live-css';

export function kitOptions() {
	return {
		devices: config.devices,
		breakpoints: config.breakpoints,
		stacks: config.fontStacks || {},
		google: ( config.fonts && config.fonts.google ) || [],
	};
}

/**
 * @param {Document|null} doc    The canvas document.
 * @param {Object|null}   canvas The canvas API (setKit loads fonts, and is the fallback for the CSS).
 * @param {Object}        kit    Current Site Settings.
 */
export function applyKit( doc, canvas, kit ) {
	config.kitLive = kit;
	const out = kitCss( kit, kitOptions() );
	const saved = doc ? doc.getElementById( SAVED_ID ) : null;
	if ( ! saved ) {
		// An older canvas without the separate block: the variables still update.
		if ( canvas && canvas.setKit ) {
			canvas.setKit( out.css, out.fonts );
		}
		return;
	}
	let live = doc.getElementById( LIVE_ID );
	if ( ! live ) {
		live = doc.createElement( 'style' );
		live.id = LIVE_ID;
		saved.parentNode.insertBefore( live, saved.nextSibling );
	}
	if ( live.textContent !== out.css ) {
		live.textContent = out.css;
	}
	saved.media = 'not all';
	if ( canvas && canvas.setKit ) {
		canvas.setKit( '', out.fonts );
	}
}

/** Show the canvas in dark mode (or back). Returns true when it is now dark. */
export function toggleDarkPreview( doc, on ) {
	const h = doc && doc.documentElement;
	if ( ! h ) {
		return false;
	}
	const dark = undefined === on ? 'dark' !== h.getAttribute( 'data-bpb-theme' ) : !! on;
	if ( dark ) {
		h.setAttribute( 'data-bpb-theme', 'dark' );
	} else {
		h.removeAttribute( 'data-bpb-theme' );
	}
	return dark;
}

export function isDarkPreview( doc ) {
	return !! ( doc && doc.documentElement && 'dark' === doc.documentElement.getAttribute( 'data-bpb-theme' ) );
}

export function canvasDoc() {
	const f = document.querySelector( 'iframe.bpb-frame' );
	return f && f.contentDocument ? f.contentDocument : null;
}
