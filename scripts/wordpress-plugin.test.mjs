// The WordPress plugin (T-167b, D-493): integrations/wordpress/oculus-embed.
// Its PHP is checked by the PHP command line when one is installed (skipped
// otherwise): every file parses, the pure embed functions make only the
// addresses Oculus's embed pages answer with every value escaped, and the
// plugin's own file, run against small stand-ins for the WordPress
// functions it calls, registers its shortcode, block and setting and draws
// the same frame. Every address and name is invented.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const plugin = join(root, "integrations", "wordpress", "oculus-embed");
const php = spawnSync("php", ["--version"], { encoding: "utf8" });
const hasPhp = php.status === 0;

/** Runs PHP code (from stdin) and returns what it printed, as JSON. */
function run(code) {
  const out = spawnSync("php", ["-d", "display_errors=stderr", "--"], {
    input: code,
    encoding: "utf8",
  });
  if (out.status !== 0) throw new Error(out.stderr || out.stdout);
  expect(out.stderr).toBe("");
  return JSON.parse(out.stdout);
}

const phpString = (text) => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

const ITEM = "0190f3a2-1111-7aaa-8bbb-0123456789ab";

describe("the WordPress plugin's files", () => {
  it("are all here, MIT-licensed, and the block names its editor script and its needs", () => {
    const files = readdirSync(plugin, { recursive: true }).map(String).sort();
    expect(files).toEqual(
      expect.arrayContaining([
        "LICENSE",
        "oculus-embed.php",
        "readme.txt",
        join("includes", "embed.php"),
        join("block", "block.json"),
        join("block", "editor.js"),
        join("block", "editor.asset.php"),
      ]),
    );
    expect(readFileSync(join(plugin, "LICENSE"), "utf8")).toMatch(/^MIT License/);
    expect(readFileSync(join(plugin, "oculus-embed.php"), "utf8")).toMatch(/License:\s+MIT/);
    const block = JSON.parse(readFileSync(join(plugin, "block", "block.json"), "utf8"));
    expect(block.name).toBe("oculus/collection");
    expect(block.editorScript).toBe("file:./editor.js");
    expect(Object.keys(block.attributes).sort()).toEqual(
      ["collection", "height", "item", "show", "site", "title"].sort(),
    );
  });
});

describe.skipIf(!hasPhp)("the WordPress plugin's PHP", () => {
  it("parses in every file", () => {
    for (const file of readdirSync(plugin, { recursive: true }).map(String)) {
      if (!file.endsWith(".php")) continue;
      const lint = spawnSync("php", ["-l", join(plugin, file)], { encoding: "utf8" });
      expect(lint.status, `${file}: ${lint.stdout}${lint.stderr}`).toBe(0);
    }
  });

  it("keeps only an https site address, with an optional path, ending in one slash", () => {
    const given = [
      "https://Archive.Example.org",
      " https://archive.example.org/ ",
      "https://host.example.org:8443/harbour",
      "http://archive.example.org",
      "https://archive.example.org/?x=1",
      "https://user@archive.example.org",
      "https://localhost",
      "javascript:alert(1)",
      "https://archive.example.org/a b",
      "",
    ];
    const out = run(`<?php require ${phpString(join(plugin, "includes", "embed.php"))};
      echo json_encode(array_map('oculus_embed_site_address', ${`array(${given.map(phpString).join(",")})`}));`);
    expect(out).toEqual([
      "https://archive.example.org/",
      "https://archive.example.org/",
      "https://host.example.org:8443/harbour/",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  it("makes the embed pages' addresses and escaped frames, and nothing for what's missing", () => {
    const out = run(`<?php require ${phpString(join(plugin, "includes", "embed.php"))};
      $site = 'https://archive.example.org';
      echo json_encode(array(
        oculus_embed_src($site, 'search'),
        oculus_embed_src($site, 'browse'),
        oculus_embed_src($site, 'set', ' Harbour & <tide> papers '),
        oculus_embed_src($site, 'item', '', '${ITEM.toUpperCase()}'),
        oculus_embed_src('https://host.example.org/harbour', 'browse'),
        oculus_embed_src($site, 'set', '  '),
        oculus_embed_src($site, 'item', '', '../x'),
        oculus_embed_src($site, 'other'),
        oculus_embed_src('http://archive.example.org', 'search'),
        oculus_embed_html(array('site' => $site, 'kind' => 'search', 'title' => '"><script>')),
        oculus_embed_html(array('site' => $site, 'kind' => 'item', 'item' => '${ITEM}', 'height' => '999')),
        oculus_embed_html(array('site' => $site, 'kind' => 'browse', 'height' => '50')),
        oculus_embed_html(array('site' => '', 'kind' => 'search')),
      ));`);
    expect(out.slice(0, 9)).toEqual([
      "https://archive.example.org/embed/search",
      "https://archive.example.org/embed/browse",
      "https://archive.example.org/embed/search?collection=Harbour+%26+%3Ctide%3E+papers",
      `https://archive.example.org/embed/records/${ITEM}`,
      "https://host.example.org/harbour/embed/browse",
      null,
      null,
      null,
      null,
    ]);
    expect(out[9]).toBe(
      '<iframe class="oculus-embed" src="https://archive.example.org/embed/search" title="&quot;&gt;&lt;script&gt;" width="100%" height="640" loading="lazy" style="border:0;max-width:100%"></iframe>',
    );
    expect(out[10]).toContain(
      `/embed/records/${ITEM}" title="The collection" width="100%" height="999"`,
    );
    expect(out[11]).toContain('height="640"');
    expect(out[12]).toBe("");
  });

  it("measures a collection's name in characters, as Oculus does (S-2033)", () => {
    const out = run(`<?php require ${phpString(join(plugin, "includes", "embed.php"))};
      $site = 'https://archive.example.org';
      echo json_encode(array(
        null !== oculus_embed_src($site, 'set', str_repeat('\u00e9', 200)),
        null !== oculus_embed_src($site, 'set', str_repeat('\u00e9', 201)),
        null !== oculus_embed_src($site, 'set', "a\\nb"),
        null !== oculus_embed_src($site, 'set', "\\xff"),
      ));`);
    expect(out).toEqual([true, false, false, false]);
  });

  it("registers its shortcode, block and setting, and draws the frame from the saved address", () => {
    const out = run(`<?php
      define('ABSPATH', '/');
      $GLOBALS['t167'] = array('shortcodes' => array(), 'actions' => array(), 'blocks' => array(), 'settings' => array(), 'can' => false);
      function add_shortcode($tag, $fn) { $GLOBALS['t167']['shortcodes'][$tag] = $fn; }
      function add_action($hook, $fn) { $GLOBALS['t167']['actions'][$hook][] = $fn; }
      function register_block_type($path, $args) { $GLOBALS['t167']['blocks'][basename($path)] = $args; }
      function register_setting($group, $name, $args) { $GLOBALS['t167']['settings'][$name] = $args; }
      function add_settings_error() { $GLOBALS['t167']['error'] = true; }
      function shortcode_atts($defaults, $atts) { return array_merge($defaults, array_intersect_key((array) $atts, $defaults)); }
      function get_option($name, $default = '') { return $name === 'oculus_embed_site' ? 'https://archive.example.org' : $default; }
      function current_user_can($cap) { return $GLOBALS['t167']['can']; }
      function get_block_wrapper_attributes() { return 'class="wp-block-oculus-collection alignwide"'; }
      function __($text) { return $text; }
      function esc_html__($text) { return htmlspecialchars($text, ENT_QUOTES); }
      require ${phpString(join(plugin, "oculus-embed.php"))};
      foreach ($GLOBALS['t167']['actions']['init'] as $fn) { $fn(); }
      foreach ($GLOBALS['t167']['actions']['admin_init'] as $fn) { $fn(); }
      $short = $GLOBALS['t167']['shortcodes']['oculus_embed'];
      $block = $GLOBALS['t167']['blocks']['block']['render_callback'];
      $sanitize = $GLOBALS['t167']['settings']['oculus_embed_site']['sanitize_callback'];
      $visitor = $short(array('show' => 'set', 'collection' => ''));
      $visitorBlock = $block(array('show' => 'set', 'collection' => ''));
      $GLOBALS['t167']['can'] = true;
      echo json_encode(array(
        'shortcode' => $short(array('show' => 'browse', 'height' => '700', 'title' => 'Harbour finds')),
        'other' => $short(array('show' => 'search', 'site' => 'https://other.example.org')),
        'block' => $block(array('show' => 'item', 'item' => '${ITEM}')),
        'named' => $short(array('show' => 'set', 'collection' => 'Letters &amp; Diaries', 'title' => 'Letters &amp; Diaries')),
        'visitor' => $visitor,
        'visitorBlock' => $visitorBlock,
        'editor' => $short(array('show' => 'set', 'collection' => '')),
        'saved' => $sanitize(' https://Archive.example.org/ '),
        'cleared' => $sanitize(' '),
        'quiet' => !isset($GLOBALS['t167']['error']),
        'refused' => $sanitize('http://slip.example.org'),
        'error' => isset($GLOBALS['t167']['error']),
      ));`);
    expect(out.shortcode).toBe(
      '<iframe class="oculus-embed" src="https://archive.example.org/embed/browse" title="Harbour finds" width="100%" height="700" loading="lazy" style="border:0;max-width:100%"></iframe>',
    );
    expect(out.other).toContain('src="https://other.example.org/embed/search"');
    expect(out.block).toContain(`src="https://archive.example.org/embed/records/${ITEM}"`);
    // The width and class chosen in the editor reach the page (S-2034).
    expect(out.block).toMatch(
      /^<div class="wp-block-oculus-collection alignwide"><iframe [^>]*><\/iframe><\/div>$/,
    );
    // The editors keep "&" as "&amp;" (S-2033).
    expect(out.named).toContain('/embed/search?collection=Letters+%26+Diaries" ');
    expect(out.named).toContain('title="Letters &amp; Diaries"');
    expect(out.visitor).toBe("");
    expect(out.visitorBlock).toBe("");
    expect(out.editor).toContain('class="oculus-embed-missing"');
    expect(out.saved).toBe("https://archive.example.org");
    expect(out.cleared).toBe("");
    expect(out.quiet).toBe(true);
    // A slip leaves the address in use, and says so (S-2035).
    expect(out.refused).toBe("https://archive.example.org");
    expect(out.error).toBe(true);
  });
});
