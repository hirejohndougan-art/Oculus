<?php
/**
 * The embed code (T-167b, D-493): pure functions with no WordPress calls, so
 * they can be checked on their own (scripts/wordpress-plugin.test.mjs).
 *
 * An Oculus public site answers its embed pages (`/embed/search`,
 * `/embed/browse`, `/embed/records/<id>`) only to the websites its managers
 * list under Design › Search and sharing › Show on other websites, and
 * frames them for those websites only. This file only builds the frame's
 * address and its `<iframe>`: it fetches nothing and runs nothing.
 *
 * MIT licence, like Oculus itself (see LICENSE beside this plugin).
 */

/** The kinds of embed page, as the shortcode and the block name them. */
const OCULUS_EMBED_KINDS = array( 'search', 'browse', 'set', 'item' );

/** The longest collection name an embed address carries, in characters (Oculus's MAX_EMBED_TEXT). */
const OCULUS_EMBED_MAX_TEXT = 200;

/**
 * A choice as it was typed: WordPress's editors keep "&" as "&amp;" in a
 * shortcode, and in a block saved by someone who may not write raw HTML, so
 * "Letters & Diaries" would look for a collection of another name and be
 * read aloud as "amp" (S-2033). What is drawn is escaped again after this.
 *
 * @param mixed $text The value as WordPress hands it over.
 * @return mixed
 */
function oculus_embed_typed( $text ) {
	return is_string( $text ) ? html_entity_decode( $text, ENT_QUOTES | ENT_HTML5, 'UTF-8' ) : $text;
}

/**
 * Whether a collection's name is one an embed address can carry: 1 to 200
 * characters (not bytes: an accented letter is two of those, S-2033), none
 * of them a control character.
 *
 * @param string $name The name.
 * @return bool
 */
function oculus_embed_name_fits( $name ) {
	return 1 === preg_match( '/^[^\x00-\x1f\x7f]{1,' . OCULUS_EMBED_MAX_TEXT . '}$/Du', $name );
}

/**
 * The Oculus site's public address as the plugin keeps it: https only, a
 * host name, an optional port and an optional path of plain segments (a
 * site at a path, such as https://host.example.org/harbour), no query,
 * fragment or user name, always ending in one `/`. Null for anything else.
 *
 * @param mixed $text The address typed.
 * @return string|null
 */
function oculus_embed_site_address( $text ) {
	if ( ! is_string( $text ) ) {
		return null;
	}
	$given = strtolower( trim( $text ) );
	$given = rtrim( $given, '/' );
	$pattern = '#^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?(/[a-z0-9]+(-[a-z0-9]+)*)*$#';
	if ( 1 !== preg_match( $pattern, $given ) ) {
		return null;
	}
	return $given . '/';
}

/**
 * The embed page's address for a site, or null when what it needs is
 * missing or malformed (no site, an empty collection name, an item that
 * isn't a record ID, an unknown kind).
 *
 * @param string|null $site       The site's address (oculus_embed_site_address).
 * @param string      $kind       search, browse, set or item.
 * @param string      $collection The collection's name, for a set.
 * @param string      $item       The record's ID, for an item.
 * @return string|null
 */
function oculus_embed_src( $site, $kind, $collection = '', $item = '' ) {
	$home = oculus_embed_site_address( $site );
	if ( null === $home || ! in_array( $kind, OCULUS_EMBED_KINDS, true ) ) {
		return null;
	}
	if ( 'search' === $kind ) {
		return $home . 'embed/search';
	}
	if ( 'browse' === $kind ) {
		return $home . 'embed/browse';
	}
	if ( 'set' === $kind ) {
		$name = is_string( $collection ) ? trim( $collection ) : '';
		if ( ! oculus_embed_name_fits( $name ) ) {
			return null;
		}
		return $home . 'embed/search?' . http_build_query( array( 'collection' => $name ), '', '&', PHP_QUERY_RFC1738 );
	}
	$id = is_string( $item ) ? strtolower( trim( $item ) ) : '';
	if ( 1 !== preg_match( '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id ) ) {
		return null;
	}
	return $home . 'embed/records/' . $id;
}

/**
 * The frame's height in pixels: the one given when it is a whole number
 * from 200 to 2000, else 420 for an item and 640 for the rest.
 *
 * @param mixed  $height The height given.
 * @param string $kind   The kind of page.
 * @return int
 */
function oculus_embed_height( $height, $kind ) {
	if ( is_int( $height ) || ( is_string( $height ) && 1 === preg_match( '/^[0-9]{3,4}$/', $height ) ) ) {
		$n = (int) $height;
		if ( $n >= 200 && $n <= 2000 ) {
			return $n;
		}
	}
	return 'item' === $kind ? 420 : 640;
}

/**
 * The `<iframe>` to put in the page, every value escaped, or '' when the
 * address can't be made (an editor sees why from the block's notice).
 *
 * @param array $args site, kind, collection, item, height, title.
 * @return string
 */
function oculus_embed_html( $args ) {
	$kind = isset( $args['kind'] ) && is_string( $args['kind'] ) ? $args['kind'] : 'search';
	$src  = oculus_embed_src(
		isset( $args['site'] ) ? $args['site'] : null,
		$kind,
		isset( $args['collection'] ) ? $args['collection'] : '',
		isset( $args['item'] ) ? $args['item'] : ''
	);
	if ( null === $src ) {
		return '';
	}
	$title = isset( $args['title'] ) && is_string( $args['title'] ) && '' !== trim( $args['title'] )
		? trim( $args['title'] )
		: 'The collection';
	$attr  = static function ( $value ) {
		return htmlspecialchars( (string) $value, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8' );
	};
	$height = oculus_embed_height( isset( $args['height'] ) ? $args['height'] : null, $kind );
	return '<iframe class="oculus-embed" src="' . $attr( $src ) . '" title="' . $attr( $title )
		. '" width="100%" height="' . $height . '" loading="lazy" style="border:0;max-width:100%"></iframe>';
}
