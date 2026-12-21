/**
 * @mentions in notes (pure, tested in Node). A mention is "@" and the
 * person's profile slug (user_nicename), the same rule the server uses.
 */

const SLUG = /[a-z0-9][a-z0-9._-]*/i;

/**
 * The mention being typed just before the caret, or null.
 *
 * @return {null|{start: number, query: string}} start = index of the "@".
 */
export function mentionQuery( text, caret ) {
	const before = String( text || '' ).slice( 0, Math.max( 0, caret ) );
	const m = /(^|[\s(])@([a-z0-9._-]{0,40})$/i.exec( before );
	if ( ! m ) {
		return null;
	}
	return { start: before.length - m[ 2 ].length - 1, query: m[ 2 ].toLowerCase() };
}

/** People whose name or slug matches, best first, at most six. Not the writer. */
export function matchPeople( people, query ) {
	const q = String( query || '' ).toLowerCase();
	const scored = [];
	( people || [] ).forEach( ( p ) => {
		if ( ! p || p.me ) {
			return;
		}
		const name = String( p.name || '' ).toLowerCase();
		const slug = String( p.slug || '' ).toLowerCase();
		let score = -1;
		if ( ! q ) {
			score = 1;
		} else if ( slug.startsWith( q ) || name.startsWith( q ) ) {
			score = 3;
		} else if ( name.split( /\s+/ ).some( ( w ) => w.startsWith( q ) ) ) {
			score = 2;
		} else if ( slug.includes( q ) || name.includes( q ) ) {
			score = 1;
		}
		if ( score > 0 ) {
			scored.push( [ score, p ] );
		}
	} );
	return scored.sort( ( a, b ) => b[ 0 ] - a[ 0 ] || String( a[ 1 ].name ).localeCompare( String( b[ 1 ].name ) ) ).slice( 0, 6 ).map( ( x ) => x[ 1 ] );
}

/** Put "@slug " in place of the mention being typed. */
export function insertMention( text, q, slug ) {
	const t = String( text || '' );
	const end = q.start + 1 + q.query.length;
	const out = t.slice( 0, q.start ) + '@' + slug + ' ' + t.slice( end ).replace( /^ /, '' );
	return { text: out, caret: q.start + slug.length + 2 };
}

/**
 * Note text in parts, with the mentions of known people picked out.
 *
 * @return {Array<{text: string, person?: Object}>}
 */
export function splitMentions( text, people ) {
	const t = String( text || '' );
	const bySlug = {};
	( people || [] ).forEach( ( p ) => ( bySlug[ String( p.slug ).toLowerCase() ] = p ) );
	const out = [];
	const re = new RegExp( '(^|[^\\w.@])@(' + SLUG.source + ')', 'gi' );
	let last = 0;
	let m;
	while ( ( m = re.exec( t ) ) ) {
		let slug = m[ 2 ];
		// A full stop or dash at the end belongs to the sentence.
		const trail = /[._-]+$/.exec( slug );
		if ( trail ) {
			slug = slug.slice( 0, -trail[ 0 ].length );
		}
		const person = bySlug[ slug.toLowerCase() ];
		if ( ! person ) {
			continue;
		}
		const at = m.index + m[ 1 ].length;
		if ( at > last ) {
			out.push( { text: t.slice( last, at ) } );
		}
		out.push( { text: '@' + slug, person } );
		last = at + 1 + slug.length;
		re.lastIndex = last;
	}
	if ( last < t.length ) {
		out.push( { text: t.slice( last ) } );
	}
	return out;
}
