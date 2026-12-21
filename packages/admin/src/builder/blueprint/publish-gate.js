/**
 * Which audit findings stop a publish ("Check before publishing"). Pure, so
 * Node tests can run it.
 *
 * Every accessibility error counts, plus heading level skips and low text
 * contrast (reported by the audit as warnings when they are close to the
 * limit, but they still fail WCAG AA). The server adds images over 1 MB and
 * repeats the checks it can do without a browser.
 */

export const GATE_CODES = [ 'heading-skip', 'contrast' ];

export function isBlocking( issue ) {
	return !! issue && ( 'error' === issue.level || GATE_CODES.indexOf( issue.code ) >= 0 );
}

/**
 * Merge canvas audit results and server results into one list of blocking
 * problems, one per element and kind of problem.
 */
export function gateIssues( audit, server ) {
	const out = [];
	const seen = {};
	const add = ( i ) => {
		const key = ( i.id || '' ) + '|' + i.code;
		if ( seen[ key ] ) {
			return;
		}
		seen[ key ] = true;
		out.push( { id: i.id || null, code: i.code, level: 'error', msg: i.msg, text: i.text || '' } );
	};
	( audit || [] ).filter( isBlocking ).forEach( add );
	( server || [] ).forEach( ( i ) => i && i.code && add( i ) );
	return out;
}

/** The site's setting: 'off', 'warn' (default) or 'block'. */
export function checkMode( cfg ) {
	const m = cfg && cfg.publishCheck && cfg.publishCheck.mode;
	return 'off' === m || 'block' === m ? m : 'warn';
}

/** May this person publish even though problems were found? */
export function canPublishAnyway( cfg ) {
	const pc = ( cfg && cfg.publishCheck ) || {};
	// People who can't publish only submit for review, which is never blocked.
	const canPublish = ! cfg || ! cfg.post || false !== cfg.post.canPublish;
	return 'block' !== checkMode( cfg ) || !! pc.canOverride || ! canPublish;
}
