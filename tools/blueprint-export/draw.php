<?php
/**
 * Draws a page with Blueprint's own code: reads its elements as JSON from
 * standard input and prints { html, css }. The TypeScript engine's answers are
 * compared with these (T-199e, T-199h). Given { pages: [elements, …] }, draws each.
 *
 *   php tools/blueprint-export/draw.php ../blueprint < elements.json
 */
require __DIR__ . '/shims.php';
$manager  = new BPB\Elements_Manager();
$css      = new BPB\Css_Generator($manager);
$draw     = static function ($page) use ($manager, $css) {
	$elements = BPB\Document::sanitize_elements($page, $manager);
	return array(
		'html' => (new BPB\Renderer($manager, false, 1))->render($elements),
		'css'  => $css->generate($elements),
	);
};
$input    = json_decode(stream_get_contents(STDIN), true);
echo json_encode(isset($input['pages']) ? array_map($draw, $input['pages']) : $draw($input), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), "\n";
