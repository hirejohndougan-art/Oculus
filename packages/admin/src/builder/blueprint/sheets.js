/**
 * Styles written while the editor runs (T-199c, D-634): stylesheets made by
 * the document they style, which the security policy allows, in place of
 * Blueprint's `<style>` tags, whose text it blocks. Each has a name, and is
 * replaced whole. Ours; the copied files call it.
 */
const all = new WeakMap();
const FIRST = [ 'site', 'base', 'theme' ];

/** Sets the named stylesheet of a document (`''` empties it). The canvas has its own window, so its own constructor. */
export function setSheet( doc, name, css ) {
	const view = doc && doc.defaultView;
	if ( ! view || ! view.CSSStyleSheet || ! ( 'adoptedStyleSheets' in doc ) ) {
		return;
	}
	let sheets = all.get( doc );
	if ( ! sheets ) {
		all.set( doc, ( sheets = {} ) );
	}
	let sheet = sheets[ name ];
	if ( ! sheet ) {
		sheet = sheets[ name ] = new view.CSSStyleSheet();
		// The widgets' and theme's styles come before the page's own, which are as specific.
		const rest = Array.from( doc.adoptedStyleSheets );
		const at = FIRST.includes( name ) ? FIRST.slice( 0, FIRST.indexOf( name ) ).filter( ( n ) => sheets[ n ] ).length : rest.length;
		rest.splice( at, 0, sheet );
		doc.adoptedStyleSheets = rest;
	}
	if ( sheet.bpbText !== css ) {
		sheet.replaceSync( css || '' );
		sheet.bpbText = css;
	}
}

/** Every stylesheet of a document but the named one. */
export function sheetsExcept( doc, name ) {
	const own = ( all.get( doc ) || {} )[ name ];
	return [ ...Array.from( doc.styleSheets ), ...Array.from( doc.adoptedStyleSheets || [] ).filter( ( s ) => s !== own ) ];
}
