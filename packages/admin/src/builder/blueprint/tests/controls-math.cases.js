/**
 * Colour picker maths, number steps and unit conversion.
 */
import assert from 'node:assert/strict';
import { parseColor, rgbToHsv, hsvToRgb, toHex6, formatColor, sameColor, pushRecent } from '../color-math';
import { stepValue, convertUnit } from '../units';

export const tests = [];
const test = ( name, fn ) => tests.push( [ name, fn ] );

test( 'parseColor reads hex, rgb(a), hsl and transparent; rejects junk', () => {
	assert.deepEqual( parseColor( '#fff' ), { r: 255, g: 255, b: 255, a: 1 } );
	assert.deepEqual( parseColor( '#1F4D3F' ), { r: 31, g: 77, b: 63, a: 1 } );
	assert.deepEqual( parseColor( '#00000080' ), { r: 0, g: 0, b: 0, a: 0.5 } );
	assert.deepEqual( parseColor( 'rgba(10, 20, 30, .25)' ), { r: 10, g: 20, b: 30, a: 0.25 } );
	assert.deepEqual( parseColor( 'rgb(10 20 30 / 50%)' ), { r: 10, g: 20, b: 30, a: 0.5 } );
	assert.deepEqual( parseColor( 'hsl(0, 100%, 50%)' ), { r: 255, g: 0, b: 0, a: 1 } );
	assert.equal( parseColor( 'transparent' ).a, 0 );
	assert.equal( parseColor( 'red; background:url(x)' ), null );
	assert.equal( parseColor( '#12' ), null );
	assert.equal( parseColor( '' ), null );
} );

test( 'HSV round trip and formatting', () => {
	for ( const hex of [ '#000000', '#ffffff', '#ff0000', '#1f4d3f', '#c0392b', '#7f7f7f' ] ) {
		const c = parseColor( hex );
		assert.equal( toHex6( hsvToRgb( rgbToHsv( c ) ) ), hex, hex );
	}
	assert.deepEqual( rgbToHsv( { r: 255, g: 0, b: 0 } ), { h: 0, s: 100, v: 100 } );
	assert.equal( formatColor( { r: 255, g: 0, b: 0, a: 1 } ), '#ff0000' );
	assert.equal( formatColor( { r: 255, g: 0, b: 0, a: 0.456 } ), 'rgba(255, 0, 0, 0.46)' );
	assert.ok( sameColor( '#ff0000', 'rgb(255,0,0)' ) );
	assert.ok( ! sameColor( '#ff0000', 'rgba(255,0,0,.5)' ) );
} );

test( 'recent colours: newest first, no repeats, capped, junk ignored', () => {
	let list = [];
	list = pushRecent( list, '#ff0000' );
	list = pushRecent( list, '#00ff00' );
	list = pushRecent( list, 'rgb(255, 0, 0)' );
	assert.deepEqual( list, [ 'rgb(255, 0, 0)', '#00ff00' ] );
	list = pushRecent( list, 'globals/primary' );
	assert.equal( list[ 0 ], 'globals/primary' );
	assert.deepEqual( pushRecent( list, 'not a colour' ), list );
	let many = [];
	for ( let i = 0; i < 15; i++ ) {
		many = pushRecent( many, '#0000' + String( i ).padStart( 2, '0' ), 10 );
	}
	assert.equal( many.length, 10 );
	assert.equal( many[ 0 ], '#000014' );
} );

test( 'stepValue: Shift is x10, Alt is x0.1, decimals stay tidy, min/max respected', () => {
	assert.equal( stepValue( 10, 1, { step: 1 } ), 11 );
	assert.equal( stepValue( 10, 1, { step: 1, shift: true } ), 20 );
	assert.equal( stepValue( 10, -1, { step: 1, alt: true } ), 9.9 );
	assert.equal( stepValue( 0.3, 1, { step: 0.1, alt: true } ), 0.31 );
	assert.equal( stepValue( 1.2, 3, { step: 0.1 } ), 1.5 );
	assert.equal( stepValue( '', 1, { step: 1, shift: true } ), 10 );
	assert.equal( stepValue( '', 1, { step: 1, from: 16 } ), 17 );
	assert.equal( stepValue( 95, 1, { step: 1, shift: true, max: 100 } ), 100 );
	assert.equal( stepValue( 2, -1, { step: 1, shift: true, min: 0 } ), 0 );
} );

test( 'convertUnit keeps the size when switching units', () => {
	const ctx = { root: 16, font: 20, parentFont: 18, parentWidth: 800, parentHeight: 400, vw: 1200, vh: 900 };
	assert.equal( convertUnit( 32, 'px', 'rem', ctx ), 2 );
	assert.equal( convertUnit( 2, 'rem', 'px', ctx ), 32 );
	assert.equal( convertUnit( 40, 'px', 'em', ctx ), 2, 'em follows the element font size' );
	assert.equal( convertUnit( 36, 'px', 'em', { ...ctx, basis: 'font' } ), 2, 'a font size em follows the parent font size' );
	assert.equal( convertUnit( 200, 'px', '%', ctx ), 25, '% of the parent width' );
	assert.equal( convertUnit( 100, 'px', '%', { ...ctx, basis: 'height' } ), 25, '% of the parent height' );
	assert.equal( convertUnit( 50, '%', 'px', ctx ), 400 );
	assert.equal( convertUnit( 600, 'px', 'vw', ctx ), 50 );
	assert.equal( convertUnit( 1.5, '', 'px', ctx ), 30, 'unitless line height' );
	assert.equal( convertUnit( 30, 'px', '', ctx ), 1.5 );
	assert.equal( convertUnit( 1.5, 's', 'ms', ctx ), 1500 );
	assert.equal( convertUnit( 0, 'px', 'em', ctx ), 0 );
	assert.equal( convertUnit( '', 'px', 'em', ctx ), '' );
	assert.equal( convertUnit( 10, 'px', 'px', ctx ), 10 );
} );

test( 'convertUnit gives up (null) when the size it needs is unknown', () => {
	assert.equal( convertUnit( 50, '%', 'px', {} ), null, 'no parent width' );
	assert.equal( convertUnit( 10, 'deg', 'px', {} ), null );
	assert.equal( convertUnit( 24, 'px', 'rem', {} ), 1.5, 'root defaults to 16px' );
} );
