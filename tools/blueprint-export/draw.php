<?php
/**
 * Draws a page with Blueprint's own code: reads its elements as JSON from
 * standard input and prints { html, css }. The TypeScript engine's answers are
 * compared with these (T-199e, T-199h).
 *
 *   php tools/blueprint-export/draw.php ../blueprint < elements.json
 */
require __DIR__ . '/shims.php';
$manager  = new BPB\Elements_Manager();
$elements = BPB\Document::sanitize_elements(json_decode(stream_get_contents(STDIN), true), $manager);
$css      = new BPB\Css_Generator($manager);
echo json_encode(array(
	'html' => (new BPB\Renderer($manager, false, 1))->render($elements),
	'css'  => $css->generate($elements),
), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), "\n";
