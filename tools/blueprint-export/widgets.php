<?php
/**
 * Prints, as JSON, the settings Blueprint gives its editor for the widgets of
 * Phase 9 (design/blueprint-port.md, part 6): what the TypeScript drawing
 * engine is written and tested against (T-199e).
 *
 *   php tools/blueprint-export/widgets.php ../blueprint > widgets.json
 */
require __DIR__ . '/shims.php';
$manager = new BPB\Elements_Manager();
$out = array();
foreach (array('section', 'inner-section', 'column', 'container', 'page-settings', 'heading', 'text-editor', 'button-group', 'icon-list', 'search-form', 'image', 'spacer', 'divider',
	// T-200, group 1: words, pictures and links, with no script.
	'icon', 'icon-box', 'image-box', 'blockquote', 'testimonial', 'team-member', 'process-steps', 'price-list',
	// Group 2.
	'dual-heading', 'rating', 'social-icons', 'price-table', 'call-to-action', 'hover-card',
	// Group 3.
	'review-box', 'comparison-table', 'how-to', 'copyright', 'image-swap',
	// Group 4: Blueprint runs a script for these; here they need none.
	'accordion', 'toggle', 'alert', 'progress-bar', 'progress-ring', 'counter', 'stats-grid',
	// Group 5, the same.
	'tabs', 'flip-box', 'tooltip', 'business-hours', 'data-table', 'progress-tracker', 'notification-bar',
	// Group 6, the same.
	'timeline', 'content-toggle', 'content-reveal', 'image-accordion', 'before-after', 'hotspot',
	// Group 7, the same: pictures and cards that scroll.
	'gallery', 'image-carousel', 'testimonial-carousel', 'logo-carousel', 'slides', 'table-of-contents',
	// Group 8: the last that need no script.
	'share-buttons', 'device-mockup', 'scrolling-image', 'menu-anchor',
	// Group 9: the site's name and pages.
	'site-title', 'breadcrumbs', 'sitemap',
	// Group 10: drawn without the script they had.
	'chart', 'text-path', 'back-to-top') as $name) {
	$out[$name] = $manager->get($name)->get_editor_config();
}
echo json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), "\n";
