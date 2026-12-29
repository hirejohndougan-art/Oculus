<?php
/**
 * Plugin Name:       Oculus Collection Embed
 * Description:       Shows an Oculus collection's search, newest records, a collection or one item on this site, in a frame from the Oculus public site.
 * Version:           0.1.0
 * Requires at least: 6.1
 * Requires PHP:      7.4
 * Author:            Oculus contributors
 * License:           MIT
 * License URI:       https://opensource.org/license/mit
 * Text Domain:       oculus-embed
 *
 * T-167b (D-493). The Oculus site shows its embed pages only to the
 * websites its managers list (Design › Search and sharing › Show on other
 * websites), so list this site's address there first. This plugin then
 * adds:
 *
 * - Settings › Oculus Collection: the Oculus public site's address.
 * - The shortcode `[oculus_embed show="search|browse|set|item"
 *   collection="…" item="…" height="…" title="…" site="…"]` (site
 *   overrides the setting).
 * - The block "Oculus collection" with the same choices, drawn on the
 *   server by the same code (no build step: block/editor.js uses
 *   WordPress's own scripts).
 *
 * Nothing is fetched from Oculus by WordPress: the visitor's browser loads
 * the frame, lazily, after the page.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

require_once __DIR__ . '/includes/embed.php';

/** The option holding the Oculus site's address. */
const OCULUS_EMBED_OPTION = 'oculus_embed_site';

/**
 * The frame for a shortcode's or a block's choices, using the saved site
 * when none is given. Editors see why nothing shows; visitors see nothing.
 *
 * @param array $choices show/kind, collection, item, height, title, site.
 * @return string
 */
function oculus_embed_render( $choices ) {
	$site = isset( $choices['site'] ) && '' !== $choices['site']
		? $choices['site']
		: get_option( OCULUS_EMBED_OPTION, '' );
	$kind = isset( $choices['show'] ) ? $choices['show'] : ( isset( $choices['kind'] ) ? $choices['kind'] : 'search' );
	$html = oculus_embed_html(
		array(
			'site'       => $site,
			'kind'       => is_string( $kind ) ? $kind : 'search',
			'collection' => isset( $choices['collection'] ) ? oculus_embed_typed( $choices['collection'] ) : '',
			'item'       => isset( $choices['item'] ) ? $choices['item'] : '',
			'height'     => isset( $choices['height'] ) ? $choices['height'] : '',
			'title'      => isset( $choices['title'] ) && '' !== $choices['title']
				? oculus_embed_typed( $choices['title'] )
				: __( 'The collection', 'oculus-embed' ),
		)
	);
	if ( '' === $html ) {
		if ( current_user_can( 'edit_posts' ) ) {
			return '<p class="oculus-embed-missing">' . esc_html__(
				'Oculus collection: give the Oculus site\'s https address under Settings › Oculus Collection, and a collection\'s name or an item\'s ID when showing one.',
				'oculus-embed'
			) . '</p>';
		}
		return '';
	}
	return $html;
}

add_shortcode(
	'oculus_embed',
	static function ( $atts ) {
		$choices = shortcode_atts(
			array(
				'show'       => 'search',
				'collection' => '',
				'item'       => '',
				'height'     => '',
				'title'      => '',
				'site'       => '',
			),
			$atts,
			'oculus_embed'
		);
		return oculus_embed_render( $choices );
	}
);

add_action(
	'init',
	static function () {
		register_block_type(
			__DIR__ . '/block',
			array(
				'render_callback' => static function ( $attributes ) {
					$html = oculus_embed_render( is_array( $attributes ) ? $attributes : array() );
					// The width, class and anchor chosen in the editor (S-2034).
					return '' === $html ? '' : '<div ' . get_block_wrapper_attributes() . '>' . $html . '</div>';
				},
			)
		);
	}
);

add_action(
	'admin_init',
	static function () {
		register_setting(
			'oculus_embed',
			OCULUS_EMBED_OPTION,
			array(
				'type'              => 'string',
				'default'           => '',
				'sanitize_callback' => static function ( $value ) {
					$address = oculus_embed_site_address( $value );
					if ( null === $address ) {
						if ( '' === trim( is_string( $value ) ? $value : '' ) ) {
							return '';
						}
						add_settings_error(
							OCULUS_EMBED_OPTION,
							'oculus_embed_site',
							__( 'Not saved: the Oculus site\'s address is its https address, such as https://archive.example.org.', 'oculus-embed' )
						);
						// The address in use stays: a slip here must not empty every page showing the collection (S-2035).
						return get_option( OCULUS_EMBED_OPTION, '' );
					}
					return rtrim( $address, '/' );
				},
			)
		);
	}
);

add_action(
	'admin_menu',
	static function () {
		add_options_page(
			__( 'Oculus Collection', 'oculus-embed' ),
			__( 'Oculus Collection', 'oculus-embed' ),
			'manage_options',
			'oculus-embed',
			'oculus_embed_settings_page'
		);
	}
);

/** Settings › Oculus Collection: the site's address and how to use it. */
function oculus_embed_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$value = get_option( OCULUS_EMBED_OPTION, '' );
	?>
	<div class="wrap">
		<h1><?php echo esc_html__( 'Oculus Collection', 'oculus-embed' ); ?></h1>
		<p><?php echo esc_html__( 'Shows your Oculus collection on this site. On the Oculus site, list this site\'s address under Design › Search and sharing › Show on other websites first; Oculus shows its pages only to the websites listed there.', 'oculus-embed' ); ?></p>
		<form method="post" action="options.php">
			<?php settings_fields( 'oculus_embed' ); ?>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="oculus-embed-site"><?php echo esc_html__( 'Oculus site address', 'oculus-embed' ); ?></label></th>
					<td>
						<input id="oculus-embed-site" name="<?php echo esc_attr( OCULUS_EMBED_OPTION ); ?>" type="url" class="regular-text" value="<?php echo esc_attr( $value ); ?>" placeholder="https://archive.example.org" aria-describedby="oculus-embed-site-help" />
						<p id="oculus-embed-site-help" class="description"><?php echo esc_html__( 'The public site\'s https address.', 'oculus-embed' ); ?></p>
					</td>
				</tr>
			</table>
			<?php submit_button(); ?>
		</form>
		<h2><?php echo esc_html__( 'Using it', 'oculus-embed' ); ?></h2>
		<p><?php echo esc_html__( 'Add the "Oculus collection" block, or a shortcode:', 'oculus-embed' ); ?></p>
		<ul>
			<li><code>[oculus_embed show="search"]</code></li>
			<li><code>[oculus_embed show="browse"]</code></li>
			<li><code>[oculus_embed show="set" collection="Harbour papers"]</code></li>
			<li><code>[oculus_embed show="item" item="0190f3a2-1111-7aaa-8bbb-0123456789ab"]</code></li>
		</ul>
	</div>
	<?php
}
