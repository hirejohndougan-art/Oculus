/**
 * Preview width helpers (pure, tested in Node): snapping a dragged canvas
 * width to the site's breakpoints, and the desktop zoom levels.
 */

export const MIN_W = 280;
export const MAX_W = 2560;

/** The widths a drag snaps to: each breakpoint (its last width) and the first width past it. */
export function snapPoints( bp ) {
	const out = [];
	[ 'mobile', 'mobile_extra', 'tablet', 'tablet_extra', 'laptop' ].forEach( ( d ) => {
		const v = parseInt( ( bp || {} )[ d ], 10 );
		if ( v > 0 ) {
			out.push( v, v + 1 );
		}
	} );
	const ws = parseInt( ( bp || {} ).widescreen, 10 );
	if ( ws > 0 ) {
		out.push( ws );
	}
	return out.sort( ( a, b ) => a - b );
}

/**
 * A dragged width, kept in range and snapped to the nearest breakpoint
 * within the tolerance (in canvas px).
 *
 * @return {{w: number, snapped: (number|null)}}
 */
export function snapWidth( w, bp, tol ) {
	const v = Math.max( MIN_W, Math.min( MAX_W, Math.round( w ) ) );
	let best = null;
	snapPoints( bp ).forEach( ( p ) => {
		if ( Math.abs( p - v ) <= ( tol || 0 ) && ( null === best || Math.abs( p - v ) < Math.abs( best - v ) ) ) {
			best = p;
		}
	} );
	return null === best ? { w: v, snapped: null } : { w: best, snapped: best };
}

/** Desktop zoom choices. "auto" is 100%, zoomed out only when the stage is too narrow for desktop styles. */
export const DESK_ZOOMS = [ 'auto', 'fit', '0.75', '0.5' ];

/** The typical desktop width "Fit" shows in full. */
export const FIT_DESKTOP = 1440;

/**
 * Layout of the desktop canvas for a zoom choice.
 *
 * @param {string} mode       One of DESK_ZOOMS.
 * @param {number} areaW      Stage width (px).
 * @param {number} desktopMin Narrowest width that still gets desktop styles.
 * @return {{scale: number, width: (number|null)}} width null = fill the stage at 100%.
 */
export function deskLayout( mode, areaW, desktopMin ) {
	const min = Math.max( 0, desktopMin || 0 );
	if ( ! areaW ) {
		return { scale: 1, width: null };
	}
	const floor = ( s ) => Math.max( 0.1, Math.floor( s * 1000 ) / 1000 );
	if ( 'fit' === mode ) {
		const w = Math.max( min, FIT_DESKTOP );
		return areaW >= w ? { scale: 1, width: null } : { scale: floor( areaW / w ), width: w };
	}
	const z = parseFloat( mode );
	if ( z > 0 && z < 1 ) {
		// Never so little zoom-out that desktop styles stop applying.
		const s = min > 0 ? Math.min( z, floor( areaW / min ) ) : z;
		return { scale: s, width: Math.max( min, Math.ceil( areaW / s ) ) };
	}
	// Auto: zoom out only when the stage is narrower than desktop styles need.
	return min > 0 && areaW < min ? { scale: floor( areaW / min ), width: min } : { scale: 1, width: null };
}
