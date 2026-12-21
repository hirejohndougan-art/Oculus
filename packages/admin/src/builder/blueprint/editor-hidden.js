/**
 * Hide in the editor: the eye toggle in the Structure panel. Hidden elements
 * disappear from the canvas only, for this editing session, to get at what
 * is behind or under them. Nothing is saved and the live page is unchanged;
 * that is what "Hide on the live site (draft)" and the per-device "Hide on"
 * settings are for.
 */
import { wp } from './wp';
const { useState, useEffect } = wp.element;

const STYLE_ID = 'bpb-editor-hidden';
let hidden = new Set();
const listeners = new Set();

function frameDoc() {
	const f = document.querySelector( 'iframe.bpb-frame' );
	return f && f.contentDocument ? f.contentDocument : null;
}

/** The CSS that hides the given ids inside the canvas root (pure). */
export function hiddenCss( ids ) {
	const list = Array.from( ids || [] ).filter( ( id ) => /^[A-Za-z0-9_-]+$/.test( id ) );
	return list.length ? list.map( ( id ) => '#bpb-root [data-id="' + id + '"]' ).join( ',' ) + '{display:none!important}' : '';
}

/** Write the hiding rules into the canvas document (call again after the canvas reloads). */
export function applyEditorHidden( doc = frameDoc() ) {
	if ( ! doc || ! doc.head ) {
		return;
	}
	let st = doc.getElementById( STYLE_ID );
	if ( ! st ) {
		st = doc.createElement( 'style' );
		st.id = STYLE_ID;
		doc.head.appendChild( st );
	}
	st.textContent = hiddenCss( hidden );
}

function changed() {
	applyEditorHidden();
	listeners.forEach( ( fn ) => fn( hidden ) );
	// The canvas outlines follow the layout, which just changed.
	const w = document.querySelector( 'iframe.bpb-frame' );
	if ( w && w.contentWindow ) {
		w.contentWindow.dispatchEvent( new w.contentWindow.Event( 'resize' ) );
	}
}

export function isEditorHidden( id ) {
	return hidden.has( id );
}

export function setEditorHidden( id, on ) {
	const next = new Set( hidden );
	if ( on ) {
		next.add( id );
	} else {
		next.delete( id );
	}
	hidden = next;
	changed();
}

export function showAllInEditor() {
	hidden = new Set();
	changed();
}

/** The hidden ids, kept up to date in a component. */
export function useEditorHidden() {
	const [ ids, setIds ] = useState( hidden );
	useEffect( () => {
		const fn = ( h ) => setIds( h );
		listeners.add( fn );
		setIds( hidden );
		return () => listeners.delete( fn );
	}, [] );
	return ids;
}
