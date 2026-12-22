<?php
/**
 * Prints Blueprint's icons, shape dividers and masks as JSON (T-199e), for
 * settings.mjs to write into packages/core.
 *
 *   php tools/blueprint-export/art.php ../blueprint
 */
require __DIR__ . '/shims.php';
$shapes = array();
foreach (BPB\Element_Styles::shapes() as $name => $shape) {
	$shapes[ $name ] = is_array($shape[1]) ? $shape[1] : array(array(1, $shape[1]));
}
echo json_encode(array(
	'icons'  => BPB\Icons::all(),
	'shapes' => $shapes,
	'masks'  => array_map(static fn($m) => $m[1], BPB\Element_Styles::mask_shapes()),
), JSON_UNESCAPED_SLASHES), "\n";
