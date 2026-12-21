/**
 * Colour maths for the colour picker (pure, no DOM).
 *
 * Colours are { r, g, b, a } with r/g/b 0-255 and a 0-1. The picker works
 * in HSV (h 0-360, s and v 0-100) so the saturation/brightness square and
 * the hue strip map straight onto it.
 */

const clamp = ( n, lo, hi ) => Math.min( hi, Math.max( lo, n ) );
const round = ( n, d = 0 ) => {
	const f = Math.pow( 10, d );
	return Math.round( n * f ) / f;
};

/** Parse a CSS colour (hex, rgb(), rgba(), hsl(), hsla(), transparent). Null when it isn't one. */
export function parseColor( input ) {
	const s = String( input || '' ).trim().toLowerCase();
	if ( ! s ) {
		return null;
	}
	if ( 'transparent' === s ) {
		return { r: 0, g: 0, b: 0, a: 0 };
	}
	let m = s.match( /^#?([0-9a-f]{3,8})$/ );
	if ( m && [ 3, 4, 6, 8 ].includes( m[ 1 ].length ) ) {
		let h = m[ 1 ];
		if ( h.length < 5 ) {
			h = h.split( '' ).map( ( c ) => c + c ).join( '' );
		}
		return {
			r: parseInt( h.slice( 0, 2 ), 16 ),
			g: parseInt( h.slice( 2, 4 ), 16 ),
			b: parseInt( h.slice( 4, 6 ), 16 ),
			a: 8 === h.length ? round( parseInt( h.slice( 6, 8 ), 16 ) / 255, 2 ) : 1,
		};
	}
	m = s.match( /^(rgba?|hsla?)\(\s*([^)]*)\)$/ );
	if ( ! m ) {
		return null;
	}
	const parts = m[ 2 ].split( /\s*[,/]\s*|\s+/ ).filter( Boolean );
	if ( parts.length < 3 || parts.length > 4 ) {
		return null;
	}
	const alpha = undefined === parts[ 3 ] ? 1 : ( /%$/.test( parts[ 3 ] ) ? parseFloat( parts[ 3 ] ) / 100 : parseFloat( parts[ 3 ] ) );
	if ( Number.isNaN( alpha ) ) {
		return null;
	}
	if ( 'r' === m[ 1 ][ 0 ] ) {
		const ch = parts.slice( 0, 3 ).map( ( p ) => ( /%$/.test( p ) ? parseFloat( p ) * 2.55 : parseFloat( p ) ) );
		if ( ch.some( Number.isNaN ) ) {
			return null;
		}
		return { r: Math.round( clamp( ch[ 0 ], 0, 255 ) ), g: Math.round( clamp( ch[ 1 ], 0, 255 ) ), b: Math.round( clamp( ch[ 2 ], 0, 255 ) ), a: round( clamp( alpha, 0, 1 ), 2 ) };
	}
	const h = parseFloat( parts[ 0 ] );
	const sl = parseFloat( parts[ 1 ] );
	const l = parseFloat( parts[ 2 ] );
	if ( [ h, sl, l ].some( Number.isNaN ) ) {
		return null;
	}
	return { ...hslToRgb( h, sl, l ), a: round( clamp( alpha, 0, 1 ), 2 ) };
}

function hslToRgb( h, s, l ) {
	s = clamp( s, 0, 100 ) / 100;
	l = clamp( l, 0, 100 ) / 100;
	const k = ( n ) => ( n + h / 30 ) % 12;
	const a = s * Math.min( l, 1 - l );
	const f = ( n ) => l - a * Math.max( -1, Math.min( k( n ) - 3, Math.min( 9 - k( n ), 1 ) ) );
	return { r: Math.round( f( 0 ) * 255 ), g: Math.round( f( 8 ) * 255 ), b: Math.round( f( 4 ) * 255 ) };
}

export function rgbToHsv( { r, g, b } ) {
	const rn = r / 255;
	const gn = g / 255;
	const bn = b / 255;
	const max = Math.max( rn, gn, bn );
	const min = Math.min( rn, gn, bn );
	const d = max - min;
	let h = 0;
	if ( d ) {
		if ( max === rn ) {
			h = ( ( gn - bn ) / d ) % 6;
		} else if ( max === gn ) {
			h = ( bn - rn ) / d + 2;
		} else {
			h = ( rn - gn ) / d + 4;
		}
		h *= 60;
		if ( h < 0 ) {
			h += 360;
		}
	}
	return { h: round( h, 1 ), s: max ? round( ( d / max ) * 100, 1 ) : 0, v: round( max * 100, 1 ) };
}

export function hsvToRgb( { h, s, v } ) {
	const sn = clamp( s, 0, 100 ) / 100;
	const vn = clamp( v, 0, 100 ) / 100;
	const f = ( n ) => {
		const k = ( n + ( ( ( h % 360 ) + 360 ) % 360 ) / 60 ) % 6;
		return vn - vn * sn * Math.max( 0, Math.min( k, 4 - k, 1 ) );
	};
	return { r: Math.round( f( 5 ) * 255 ), g: Math.round( f( 3 ) * 255 ), b: Math.round( f( 1 ) * 255 ) };
}

const hex2 = ( n ) => clamp( Math.round( n ), 0, 255 ).toString( 16 ).padStart( 2, '0' );

/** #rrggbb (alpha left out). */
export function toHex6( c ) {
	return '#' + hex2( c.r ) + hex2( c.g ) + hex2( c.b );
}

/** The value saved in a setting: #rrggbb when opaque, rgba(r, g, b, a) otherwise. */
export function formatColor( c ) {
	const a = undefined === c.a ? 1 : round( clamp( c.a, 0, 1 ), 2 );
	return a >= 1 ? toHex6( c ) : 'rgba(' + Math.round( c.r ) + ', ' + Math.round( c.g ) + ', ' + Math.round( c.b ) + ', ' + a + ')';
}

/** Same colour (ignoring how it is written). */
export function sameColor( a, b ) {
	const x = parseColor( a );
	const y = parseColor( b );
	return !! x && !! y && x.r === y.r && x.g === y.g && x.b === y.b && Math.abs( x.a - y.a ) < 0.005;
}

/** Most recent first, no repeats, at most max entries. Globals are kept as "globals/<id>". */
export function pushRecent( list, color, max = 10 ) {
	const v = String( color || '' ).trim();
	if ( ! v || ( 0 !== v.indexOf( 'globals/' ) && ! parseColor( v ) ) ) {
		return Array.isArray( list ) ? list.slice( 0, max ) : [];
	}
	const rest = ( Array.isArray( list ) ? list : [] ).filter( ( c ) => c !== v && ! ( 0 !== v.indexOf( 'globals/' ) && sameColor( c, v ) ) );
	return [ v, ...rest ].slice( 0, max );
}
