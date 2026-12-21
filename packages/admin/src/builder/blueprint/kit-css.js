/**
 * Site Settings CSS for the live preview (pure, no WordPress). Mirrors
 * Kit::kit_css() in PHP: global color and font variables, design variables
 * per device, the theme style and the dark palette. The canvas swaps the
 * saved copy of this CSS for this one, so unsaved changes show at once.
 */

/** Strip anything that could end a declaration or a style block. */
const clean = ( v ) => String( null === v || undefined === v ? '' : v ).replace( /[;{}<>\\]/g, '' ).trim();

/** A color value as CSS: "globals/<id>" points at the global color variable. */
export function colorCss( v ) {
	const c = clean( v );
	if ( 0 === c.indexOf( 'globals/' ) ) {
		return 'var(--bpb-c-' + c.slice( 8 ).replace( /[^a-z0-9_-]/gi, '' ) + ')';
	}
	return c;
}

const safeId = ( id ) => String( id || '' ).toLowerCase().replace( /[^a-z0-9_-]/g, '' );
const absint = ( v ) => Math.abs( parseInt( v, 10 ) || 0 );

/** The font-family stack for a family, as Kit::font_stack() builds it. */
export function fontStack( family, stacks = {} ) {
	if ( stacks[ family ] ) {
		return stacks[ family ];
	}
	return "'" + String( family ).replace( /['"]/g, '' ) + "', sans-serif";
}

/**
 * @param {Object} kit  Site Settings.
 * @param {Object} opts { devices: [], breakpoints: {}, stacks: { family: stack }, google: [] }
 * @return {{css: string, fonts: string[]}} The CSS and the Google families to load.
 */
export function kitCss( kit, opts = {} ) {
	const k = kit || {};
	const stacks = opts.stacks || {};
	const devices = opts.devices && opts.devices.length ? opts.devices : [ 'desktop', 'tablet', 'mobile' ];
	const bp = opts.breakpoints || { tablet: 1024, mobile: 767 };
	const vars = [];
	[ ...( k.colors || [] ), ...( k.custom_colors || [] ) ].forEach( ( c ) => {
		if ( c && c.color && safeId( c._id ) ) {
			vars.push( '--bpb-c-' + safeId( c._id ) + ':' + colorCss( c.color ) );
		}
	} );
	( k.fonts || [] ).forEach( ( f ) => {
		const id = safeId( f && f._id );
		if ( ! id ) {
			return;
		}
		vars.push( '--bpb-f-' + id + '-family:' + ( f.family ? clean( fontStack( f.family, stacks ) ) : 'inherit' ) );
		vars.push( '--bpb-f-' + id + '-weight:' + ( clean( f.weight ) || '400' ) );
	} );
	vars.push( '--bpb-content-width:' + absint( k.content_width ) + 'px' );
	vars.push( '--bpb-widgets-space:' + absint( k.widgets_space ) + 'px' );

	const per = {};
	( k.variables || [] ).forEach( ( v ) => {
		const id = safeId( v && v._id );
		if ( ! id ) {
			return;
		}
		if ( clean( v.value ) ) {
			vars.push( '--bpb-v-' + id + ':' + clean( v.value ) );
		}
		devices.forEach( ( d ) => {
			if ( 'desktop' !== d && clean( v[ 'value_' + d ] ) ) {
				( per[ d ] = per[ d ] || [] ).push( '--bpb-v-' + id + ':' + clean( v[ 'value_' + d ] ) );
			}
		} );
	} );

	let css = ':root{' + vars.join( ';' ) + '}';
	devices.forEach( ( d ) => {
		if ( ! per[ d ] || ! bp[ d ] ) {
			return;
		}
		const q = 'widescreen' === d ? '(min-width:' + absint( bp.widescreen ) + 'px)' : '(max-width:' + absint( bp[ d ] ) + 'px)';
		css += '@media ' + q + '{:root{' + per[ d ].join( ';' ) + '}}';
	} );

	const body = [];
	if ( k.body_color ) {
		body.push( 'color:' + colorCss( k.body_color ) );
	}
	if ( safeId( k.body_font ) ) {
		body.push( 'font-family:var(--bpb-f-' + safeId( k.body_font ) + '-family)' );
	}
	if ( body.length ) {
		css += 'body{' + body.join( ';' ) + '}';
	}
	const head = [];
	if ( k.heading_color ) {
		head.push( 'color:' + colorCss( k.heading_color ) );
	}
	if ( safeId( k.heading_font ) ) {
		head.push( 'font-family:var(--bpb-f-' + safeId( k.heading_font ) + '-family)' );
		head.push( 'font-weight:var(--bpb-f-' + safeId( k.heading_font ) + '-weight)' );
	}
	if ( head.length ) {
		css += '.bpb h1,.bpb h2,.bpb h3,.bpb h4,.bpb h5,.bpb h6{' + head.join( ';' ) + '}';
	}
	if ( k.link_color ) {
		css += '.bpb a:not([class]){color:' + colorCss( k.link_color ) + '}';
	}
	if ( k.link_hover_color ) {
		css += '.bpb a:not([class]):hover{color:' + colorCss( k.link_hover_color ) + '}';
	}
	if ( k.button_bg ) {
		css += '.bpb .bpb-button{background-color:' + colorCss( k.button_bg ) + '}';
	}
	if ( k.button_color ) {
		css += '.bpb .bpb-button{color:' + colorCss( k.button_color ) + '}';
	}
	css += darkCss( k );

	const google = opts.google || [];
	const fonts = 'off' === k.google_fonts ? [] : ( k.fonts || [] ).map( ( f ) => f && f.family ).filter( ( f ) => f && google.includes( f ) );
	return { css, fonts: [ ...new Set( fonts ) ] };
}

/** The dark palette, applied while <html data-bpb-theme="dark">. */
export function darkCss( k ) {
	if ( ! k || 'off' === ( k.dark_mode || 'off' ) ) {
		return '';
	}
	const root = 'html[data-bpb-theme=dark]';
	const vars = [ 'color-scheme:dark' ];
	const dc = k.dark_colors && ! Array.isArray( k.dark_colors ) ? k.dark_colors : {};
	Object.keys( dc ).forEach( ( id ) => {
		if ( dc[ id ] && /^[a-z0-9_-]+$/.test( id ) ) {
			vars.push( '--bpb-c-' + id + ':' + colorCss( dc[ id ] ) );
		}
	} );
	vars.push( '--bpb-dark-bg:' + colorCss( k.dark_bg || '#111418' ) );
	vars.push( '--bpb-dark-text:' + colorCss( k.dark_text || '#e6e8ea' ) );
	let css = root + '{' + vars.join( ';' ) + '}';
	css += root + ' body{background-color:var(--bpb-dark-bg);color:var(--bpb-dark-text)}';
	css += root + ' .bpb{color:var(--bpb-dark-text)}';
	if ( k.dark_heading ) {
		css += [ 1, 2, 3, 4, 5, 6 ].map( ( n ) => root + ' .bpb h' + n ).join( ',' ) + '{color:' + colorCss( k.dark_heading ) + '}';
	}
	if ( k.dark_link ) {
		css += root + ' .bpb a:not([class]){color:' + colorCss( k.dark_link ) + '}';
	}
	return css;
}

/** True when a breakpoint changed, which needs the preview (and editor) reloaded. */
export function breakpointsChanged( a, b ) {
	return Object.keys( { ...( a || {} ), ...( b || {} ) } ).some( ( key ) => 0 === key.indexOf( 'bp_' ) && String( ( a || {} )[ key ] ?? '' ) !== String( ( b || {} )[ key ] ?? '' ) );
}
