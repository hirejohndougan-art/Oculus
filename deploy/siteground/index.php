<?php
// Oculus on shared hosting (SiteGround and similar): one request at a time.
// The host forbids Node from opening a port, so this file hands each web
// request to packages/api/dist/cgi.js and sends back its answer.
// Copy this file and .htaccess into the subdomain's public_html.
// BUILT, NOT REVIEWED (John, 2026-12-01).

$home = dirname(__DIR__, 3);              // ~/www/<subdomain>/public_html -> ~
$envFile = $home . '/oculus.env';         // settings, kept outside public_html

// The settings file's one rule (D-225), the same as packages/api/src/with-env.ts
// (cron and commands run by hand): skip blank lines and # comments; NAME=value
// with NAME letters, digits and _; the value trimmed, then one surrounding
// pair of single quotes removed. Nothing else: no escapes, no $ expansion,
// spaces and # $ ! & @ kept. Write values as NAME='value'.
$env = [];
if (is_readable($envFile)) {
    foreach (preg_split('/\r?\n/', (string) file_get_contents($envFile)) as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#') continue;
        $eq = strpos($line, '=');
        if ($eq === false) continue;
        $name = trim(substr($line, 0, $eq));
        if (!preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $name)) continue;
        $value = trim(substr($line, $eq + 1));
        if (strlen($value) >= 2 && $value[0] === "'" && substr($value, -1) === "'") {
            $value = substr($value, 1, -1);
        }
        $env[$name] = $value;
    }
}
$node = $env['OCULUS_NODE_BIN'] ?? 'node';
$app = $env['OCULUS_APP_DIR'] ?? ($home . '/oculus-src');
// One version for the whole request (S-3371): the folder is a link an update
// turns to the new version, and a Node start that met both answered nothing.
// Read afresh, since PHP remembers where a link led.
clearstatcache(true, $app);
$app = realpath($app) ?: $app;
$env['PATH'] = $env['PATH'] ?? '/usr/local/bin:/usr/bin:/bin';
$env['HOME'] = $env['HOME'] ?? $home;
// Shared hosting caps the threads an account may run (fork/pthread_create
// fail past it, and Oculus answers "Something went wrong"). Node starts about
// ten threads by default; one request needs few: one in libuv's pool, one for
// V8's (with --v8-pool-size=1 below). Set to more in oculus.env if needed.
$env['UV_THREADPOOL_SIZE'] = $env['UV_THREADPOOL_SIZE'] ?? '1';
// One malloc arena: glibc otherwise reserves about 64 MB for each thread, and
// a request past the host's memory limit died with "Oculus gave no answer"
// (2026-12-23). Set to more in oculus.env if needed.
$env['MALLOC_ARENA_MAX'] = $env['MALLOC_ARENA_MAX'] ?? '1';

// The host's page cache (SiteGround's Dynamic Cache) must never keep an
// answer for the next visitor: everything is private and unstored unless
// Oculus itself says it is public (D-225).
function fail($status, $text) {
    http_response_code($status);
    header('Cache-Control: private, no-store');
    header('Content-Type: text/plain; charset=utf-8');
    echo $text;
    exit;
}

if (!is_readable($envFile)) fail(503, 'Oculus is not configured yet (oculus.env is missing).');

// PHP's own limits (T-111g, D-245), passed to Oculus with each request: the
// largest upload that can really arrive becomes the files cap staff see.
// A shorthand like "64M" in bytes; -1 stays -1 (no limit), null if unreadable.
function iniBytes($name) {
    $text = trim((string) ini_get($name));
    if ($text === '-1') return -1;
    if (!preg_match('/^(\d{1,13})\s*([KMG]?)$/i', $text, $m)) return null;
    $n = (int) $m[1];
    switch (strtoupper($m[2])) {
        case 'G': $n *= 1024;
        // fall through
        case 'M': $n *= 1024;
        // fall through
        case 'K': $n *= 1024;
    }
    return $n;
}
$phpLimits = [];
foreach ([
    'postMaxBytes' => 'post_max_size',
    'uploadMaxBytes' => 'upload_max_filesize',
    'memoryLimitBytes' => 'memory_limit',
] as $key => $name) {
    $bytes = iniBytes($name);
    if ($bytes !== null) $phpLimits[$key] = $bytes;
}
$seconds = trim((string) ini_get('max_execution_time'));
if (preg_match('/^\d{1,9}$/', $seconds)) $phpLimits['maxExecutionSeconds'] = (int) $seconds;
// This front copies large bodies to a file (S-199, below): memory_limit
// then limits no upload, and Oculus counts only post_max_size.
$phpLimits['spoolsBodies'] = true;

// A body over post_max_size is thrown away by PHP before this script runs:
// say so plainly, as Oculus would, instead of handing Oculus an empty body.
$postMax = $phpLimits['postMaxBytes'] ?? 0;
if ($postMax > 0 && isset($_SERVER['CONTENT_LENGTH']) && (int) $_SERVER['CONTENT_LENGTH'] > $postMax) {
    http_response_code(413);
    header('Cache-Control: private, no-store');
    header('Content-Type: application/json; charset=utf-8');
    echo '{"error":"payload_too_large"}';
    exit;
}

$headers = [];
foreach ($_SERVER as $key => $value) {
    if (strpos($key, 'HTTP_') === 0) {
        $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = $value;
    }
}
// The Claude connector's token (T-128): where .htaccess passed it on.
if (!isset($headers['authorization']) && isset($_SERVER['REDIRECT_HTTP_AUTHORIZATION'])) {
    $headers['authorization'] = $_SERVER['REDIRECT_HTTP_AUTHORIZATION'];
}
if (isset($_SERVER['CONTENT_TYPE'])) $headers['content-type'] = $_SERVER['CONTENT_TYPE'];
if (isset($_SERVER['CONTENT_LENGTH'])) $headers['content-length'] = $_SERVER['CONTENT_LENGTH'];
// Headers the web server's own proxying may have added are not the client's.
unset($headers['x-forwarded-for'], $headers['x-forwarded-proto'], $headers['x-forwarded-host'], $headers['x-real-ip']);

// A page saved for a visitor like any other (S-1004, D-983): answered here,
// without starting Oculus. Anyone with one of Oculus's cookies (a sign-in,
// an unlock, the edit bar, a chosen language) always gets Oculus itself.
$oculusSavable = oculusMaySavePage($headers, $env);
$oculusCode = oculusCodeVersion($app);
if ($oculusSavable && oculusSendSavedPage($env, $home, $app)) exit;

// The body (S-199, D-282): up to 256 KiB goes inline, base64 in the
// request. A larger one is copied in small pieces to a file of its own in
// the body folder (outside public_html; the folder mode 700, the file 600)
// and only its path is passed, so neither PHP nor Node ever holds a whole
// upload in memory (a 6 MB PDF ran the host's memory out, 2026-12-04).
// The file is deleted when this script ends, however it ends; cron
// deletes any left behind by a script that was killed.
$inlineMax = 256 * 1024;
$bodyInline = '';
$bodyFile = null;
$input = @fopen('php://input', 'rb');
if ($input !== false) {
    $bodyInline = (string) stream_get_contents($input, $inlineMax + 1);
    if (strlen($bodyInline) > $inlineMax) {
        $bodyFile = oculusSpoolBody(oculusBodyDir($env), $bodyInline, $input);
        $bodyInline = '';
        if ($bodyFile === null) {
            fclose($input);
            fail(503, 'Oculus could not take this upload just now (no room to keep it for a moment). Try again later.');
        }
    }
    fclose($input);
}

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
// What a counted page sends as it is left (T-203): kept for the background
// job where Oculus said it may be, without starting Oculus (S-1428).
$oculusHit = $method === 'POST' && oculusMayKeepHit($headers, $env);
if ($oculusHit && $bodyFile === null && oculusKeepHit($bodyInline, $headers, $home, $app)) {
    http_response_code(204);
    header('Cache-Control: private, no-store');
    exit;
}
// Public cards' copies (S-258): any request that may change something
// (oculusIsStray says which can't), whoever sends it, takes them all away,
// before Oculus answers it and again after, however this script ends, so a
// withdrawal never leaves a card the web server still serves. A card being
// copied remembers the generation it started under (oculusCardGeneration).
if (!oculusIsStray((string) ($_SERVER['REQUEST_URI'] ?? ''), $method)) {
    // Only Oculus knows whether a message to the Claude connector changed
    // anything (S-1425), and most only read: those are taken away after it,
    // unless it says nothing was (x-oculus-unchanged). Oculus itself takes
    // them away as soon as a change is made, before it answers.
    $oculusAsksClaude = preg_match('#^/api/mcp(?:\?|$)#D', (string) ($_SERVER['REQUEST_URI'] ?? '')) === 1;
    if (!$oculusAsksClaude) oculusClearCards(false);
    register_shutdown_function(function () use ($oculusAsksClaude) {
        if ($oculusAsksClaude && !empty($GLOBALS['oculusUnchanged'])) return;
        oculusClearCards(true);
    });
}
// The folder is made first (S-1004): a change marks its generation only in
// one that is there, so without it the very first copy couldn't tell that a
// change came while it was drawn.
$oculusCardGen = ($method === 'GET' && ($oculusSavable || oculusIsCardUri((string) ($_SERVER['REQUEST_URI'] ?? ''))
        || oculusIsMediaUri((string) ($_SERVER['REQUEST_URI'] ?? ''))
        || oculusIsStyleUri((string) ($_SERVER['REQUEST_URI'] ?? ''))
        || oculusIsSitemapUri((string) ($_SERVER['REQUEST_URI'] ?? ''))))
    || $oculusHit
    ? oculusCardGeneration()
    : null;
$request = json_encode([
    'method' => $method,
    'url' => $_SERVER['REQUEST_URI'] ?? '/',
    'headers' => (object) $headers,
    'body' => base64_encode($bodyInline),
    'bodyFile' => $bodyFile,
    // A large answer comes back in a file of this body folder (S-199).
    'answerToFile' => oculusBodyDir($env),
    'remoteAddress' => $_SERVER['REMOTE_ADDR'] ?? '',
    'https' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
    'phpLimits' => (object) $phpLimits,
    // Who this front is, for the always-running app (S-186b): it answers
    // only for the same Oculus version and the same files folder.
    'frontVersion' => $oculusCode,
    'filesId' => oculusFilesId($env['OCULUS_FILES_DIR'] ?? ''),
    // This front takes x-oculus-path-site off and keeps copies by it
    // (S-233): an older one would send it on to the browser.
    'pathSiteMarks' => true,
    // This front saves whole pages for the next visitors (S-1004).
    'pageCopies' => $oculusSavable,
    // This front keeps its copies for an answer that says nothing changed (S-1425).
    'unchangedMarks' => true,
    // This front keeps a counted page's messages for the background job (S-1428).
    'keepsHits' => $oculusHit,
    // A header or address holding bytes that aren't UTF-8 (another program's
    // cookie on this domain, an old link): without this json_encode gives
    // nothing at all, and Oculus answered every such request 400 (S-1556).
], JSON_INVALID_UTF8_SUBSTITUTE);

// The always-running app (S-186b, D-254), when one is set up: the request
// goes to it, and only if it can't take it (not running, not ready, another
// version or files folder) does this script start Oculus for it as below.
$alwaysUrl = trim((string) ($env['OCULUS_ALWAYS_ON_URL'] ?? ''));
$alwaysToken = trim((string) ($env['OCULUS_ALWAYS_ON_TOKEN'] ?? ''));
if ($alwaysUrl !== '' && $alwaysToken !== '' && function_exists('curl_init')) {
    $answer = oculusAlwaysOn($alwaysUrl, $alwaysToken, $request, $home, $method);
    if ($answer !== null) {
        oculusSend($answer, $env);
        exit;
    }
}

// At most OCULUS_MAX_PROCESSES (default 6) copies of Oculus at once, each
// holding a lock on one slot file; others wait their turn (up to 25 s), so a
// page firing many requests can't run the account out of threads. A lock is
// let go when this script ends, however it ends.
$slots = max(1, min(20, (int) ($env['OCULUS_MAX_PROCESSES'] ?? '6')));
$slotDir = $home . '/.oculus-slots';
if (!is_dir($slotDir)) @mkdir($slotDir, 0700);
$slot = null;
$deadline = microtime(true) + 25;
while ($slot === null) {
    for ($i = 0; $i < $slots && $slot === null; $i++) {
        $handle = @fopen($slotDir . '/' . $i, 'c');
        if ($handle !== false && flock($handle, LOCK_EX | LOCK_NB)) $slot = $handle;
        elseif ($handle !== false) fclose($handle);
    }
    if ($slot === null) {
        if (microtime(true) > $deadline) fail(503, 'Oculus is busy. Try again in a moment.');
        usleep(100000);
    }
}

$script = oculusCgiScript($app, $env, $home);
$exit = 0;
$out = oculusRunNode($node, $script, $app, $env, $home, $request, $exit);

// S-560: the one-file bundle must never be the reason a request fails. If it
// is what ran and it died without writing an answer (the host stopped it for
// memory, or it aborted: a sign-in code step did this on 2026-12-15), keep
// a mark that turns the bundle off until the next build, say so in the log,
// and answer this request again with the unbundled files. The unbundled run
// is told, so Oculus records a problem in its list. A body copied to a file
// is read once, so a request whose file is gone is not repeated.
if ($out === '' && $script !== oculusPlainScript($app) && ($bodyFile === null || (is_string($bodyFile) && is_file($bodyFile)))) {
    @file_put_contents(
        $home . '/oculus-cgi.log',
        gmdate('c') . ' index.php: the bundle gave no answer (exit status ' . (int) $exit
            . ', ' . $method . '); using the unbundled files until the next build.' . "\n",
        FILE_APPEND
    );
    @file_put_contents(oculusBundleOffMark($home), gmdate('c') . ' exit ' . (int) $exit . "\n");
    // Only a request that changes nothing is answered again (train-M3-16's
    // review): a POST, PUT, PATCH or DELETE may have been written before the
    // bundle died, and running it twice could write it twice. The bundle is
    // off from now on, so the person's own retry goes to cgi.js.
    if ($method !== 'GET' && $method !== 'HEAD') {
        fail(503, 'Oculus could not finish that. Please try again.');
    }
    $again = json_decode($request, true);
    if (is_array($again)) {
        $again['bundleFailed'] = (int) $exit;
        $request = json_encode($again);
    }
    $exit = 0;
    $out = oculusRunNode($node, oculusPlainScript($app), $app, $env, $home, $request, $exit);
    // The unbundled files died of it too: the request is what the host
    // stops, not the bundle (S-1429). The bundle stays on, or one heavy
    // request anybody sends would slow every page until the next update.
    if ($out === '') {
        @unlink(oculusBundleOffMark($home));
        @file_put_contents(
            $home . '/oculus-cgi.log',
            gmdate('c') . ' index.php: the unbundled files gave no answer to it either; the bundle stays on.' . "\n",
            FILE_APPEND
        );
    }
}

$answer = json_decode($out, true);
if (!is_array($answer) || !isset($answer['status'])) {
    // Why there was no answer, for whoever reads the host's log (S-438):
    // Node's exit status and how much it wrote, never the request or a path.
    // A status of -1 or above 128 usually means the host stopped it (memory
    // or time).
    @file_put_contents(
        $home . '/oculus-cgi.log',
        gmdate('c') . ' index.php: Oculus gave no answer (exit status ' . (int) $exit
            . ', ' . strlen((string) $out) . ' bytes written, ' . $method . ').' . "\n",
        FILE_APPEND
    );
    fail(502, 'Oculus gave no answer.');
}
oculusSend($answer, $env);

/**
 * Starts Node on $script with the request on its standard input and returns
 * what it wrote (S-560: a function so a request can be answered twice).
 * $exit is Node's exit status.
 */
function oculusRunNode($node, $script, $app, $env, $home, $request, &$exit) {
    // 2048 pages (128 MB), as the background jobs (D-982, S-3370): Node reserves
    // it whole for a reader of its own and again for a password check, and at
    // 1 GB each a sign-in stood at the host's limit (about 2 GB a process).
    $proc = proc_open(
        [$node, '--v8-pool-size=1', '--disable-wasm-trap-handler', '--wasm-max-mem-pages=2048', $script],
        [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['file', $home . '/oculus-cgi.log', 'a']],
        $pipes,
        $app,
        $env
    );
    if (!is_resource($proc)) fail(503, 'Oculus could not be started.');
    fwrite($pipes[0], $request);
    fclose($pipes[0]);
    $out = stream_get_contents($pipes[1]);
    fclose($pipes[1]);
    $exit = proc_close($proc);
    return (string) $out;
}

/** The unbundled entry (packages/api/dist/cgi.js). */
function oculusPlainScript($app) {
    return $app . '/packages/api/dist/cgi.js';
}

/** The mark kept when the bundle died without an answer (S-560). */
function oculusBundleOffMark($home) {
    return $home . '/.oculus-bundle-failed';
}

/**
 * The file that answers one request (S-268, D-495): the bundle (the whole
 * server in one file, built with `npm run build`) when it is there and no
 * older than cgi.js, since a Node start spends most of its time finding and
 * compiling about 320 module files; cgi.js with its modules otherwise (no
 * bundle, a bundle left behind by an older build, OCULUS_CGI_BUNDLE=off in
 * oculus.env to turn it off, or a mark that this bundle died without an
 * answer, S-560: a bundle built after the mark is tried again).
 */
function oculusCgiScript($app, $env, $home) {
    $dir = $app . '/packages/api/dist/';
    $plain = $dir . 'cgi.js';
    $bundle = $dir . 'cgi.bundle.js';
    if (strtolower(trim((string) ($env['OCULUS_CGI_BUNDLE'] ?? ''))) === 'off') return $plain;
    if (!is_file($bundle) || is_link($bundle)) return $plain;
    $plainTime = @filemtime($plain);
    $bundleTime = @filemtime($bundle);
    if ($plainTime === false || $bundleTime === false || $bundleTime < $plainTime) return $plain;
    $mark = oculusBundleOffMark($home);
    if (is_file($mark) && !is_link($mark)) {
        $markTime = @filemtime($mark);
        if ($markTime !== false && $markTime >= $bundleTime) return $plain;
        @unlink($mark);
    }
    return $bundle;
}

/**
 * The body folder (S-199, D-282): OCULUS_BODY_DIR, else .oculus-bodies in
 * the home folder; the same rule as Oculus's spooled-body.ts.
 */
function oculusBodyDir($env) {
    $own = trim((string) ($env['OCULUS_BODY_DIR'] ?? ''));
    if ($own !== '') return $own;
    return rtrim((string) $env['HOME'], '/') . '/.oculus-bodies';
}

/**
 * Whether the body folder can be used, by the same rule as Oculus's
 * spooled-body.ts: an absolute path to a real folder (not a link), this
 * account's, that nobody else may write to.
 */
function oculusBodyDirUsable($dir) {
    if ($dir === '' || $dir[0] !== '/' || !is_dir($dir) || is_link($dir)) return false;
    clearstatcache(true, $dir);
    if ((fileperms($dir) & 0077) !== 0) return false;
    if (function_exists('posix_geteuid') && fileowner($dir) !== posix_geteuid()) return false;
    // Never under the web server's folder, where a file could be fetched.
    $real = realpath($dir);
    $web = realpath(__DIR__);
    if ($real === false || ($web !== false && ($real === $web || strpos($real . '/', $web . '/') === 0))) return false;
    return true;
}

/**
 * The path of an answer's body file Oculus wrote (S-199), checked: a file
 * named like Oculus's, directly in the body folder, a plain file and not a
 * link. Null otherwise.
 */
function oculusAnswerFile($path, $env) {
    if (!is_string($path) || !preg_match('#/body-[0-9a-f]{32}\.tmp$#', $path)) return null;
    if (!oculusBodyDirUsable(oculusBodyDir($env))) return null;
    $dir = realpath(oculusBodyDir($env));
    if ($dir === false || realpath(dirname($path)) !== $dir) return null;
    $file = $dir . '/' . basename($path);
    if (is_link($file) || !is_file($file)) return null;
    return $file;
}

/**
 * Copies a body into a new file in $dir: $head (already read), then the
 * rest of $input in small pieces. The file's path, or null when it can't be
 * written whole (no room, no folder). The file is deleted when this script
 * ends. Made with mode 600 by a new random name, never over another file
 * or through a link (fopen 'x').
 */
function oculusSpoolBody($dir, $head, $input) {
    $mask = umask(0077);
    if ($dir !== '' && $dir[0] === '/' && !is_dir($dir)) @mkdir($dir, 0700, true);
    if (!oculusBodyDirUsable($dir)) {
        umask($mask);
        return null;
    }
    $path = rtrim($dir, '/') . '/body-' . bin2hex(random_bytes(16)) . '.tmp';
    $out = @fopen($path, 'xb');
    umask($mask);
    if ($out === false) return null;
    register_shutdown_function(function () use ($path) {
        @unlink($path);
    });
    $ok = @fwrite($out, $head) === strlen($head);
    if ($ok) $ok = @stream_copy_to_stream($input, $out) !== false;
    $ok = @fclose($out) && $ok;
    if (!$ok) {
        @unlink($path);
        return null;
    }
    return $path;
}

/**
 * The commit this front's copy of Oculus is at: .git/HEAD (detached, as
 * update.sh leaves it) or the branch it names; null if neither says.
 */
function oculusCodeVersion($app) {
    $head = trim((string) @file_get_contents($app . '/.git/HEAD'));
    if (preg_match('/^[0-9a-f]{40}$/', $head)) return $head;
    if (preg_match('#^ref: (refs/[A-Za-z0-9._/-]{1,200})$#', $head, $m) && strpos($m[1], '..') === false) {
        $sha = trim((string) @file_get_contents($app . '/.git/' . $m[1]));
        if (preg_match('/^[0-9a-f]{40}$/', $sha)) return $sha;
        foreach (preg_split('/\r?\n/', (string) @file_get_contents($app . '/.git/packed-refs')) as $line) {
            $parts = explode(' ', trim($line));
            if (count($parts) === 2 && $parts[1] === $m[1] && preg_match('/^[0-9a-f]{40}$/', $parts[0])) return $parts[0];
        }
    }
    return null;
}

/** Which install the files folder belongs to: 16 hex digits of its marker, null without one. */
function oculusFilesId($dir) {
    if (trim((string) $dir) === '') return null;
    $marker = @file_get_contents(rtrim($dir, '/') . '/.oculus-store-id');
    if (!is_string($marker) || $marker === '' || strlen($marker) > 4096) return null;
    return substr(hash('sha256', $marker), 0, 16);
}

/**
 * Hands the request to the always-running app. Its answer, or null when it
 * did nothing with the request (not reachable, or it answered other than
 * 200: not ready, busy, another version or files folder), and the app is
 * then skipped for 30 seconds (a file in the home folder says since when).
 * A request cut off after it was sent is tried again here only when it
 * changes nothing (GET, HEAD); anything else would risk doing it twice.
 */
function oculusAlwaysOn($url, $token, $body, $home, $method) {
    $down = $home . '/.oculus-always-on-down';
    $since = @filemtime($down);
    if ($since !== false && $since > time() - 30) return null;
    $ch = curl_init(rtrim($url, '/') . '/oculus-always-on/answer');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $body,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'X-Oculus-Always-On-Token: ' . $token,
            'Expect:',
        ],
        CURLOPT_CONNECTTIMEOUT_MS => 800,
        CURLOPT_TIMEOUT => 300,
        CURLOPT_NOSIGNAL => true,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROXY => '',
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
    ]);
    $out = curl_exec($ch);
    $errno = curl_errno($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $sent = (float) curl_getinfo($ch, CURLINFO_PRETRANSFER_TIME) > 0;
    curl_close($ch);
    if ($errno === 0 && $code === 200) {
        $answer = json_decode((string) $out, true);
        if (is_array($answer) && isset($answer['status']) && is_array($answer['headers'] ?? null)) {
            if ($since !== false) @unlink($down);
            return $answer;
        }
        fail(502, 'Oculus gave no answer.');
    }
    // A body file the app couldn't take (S-199): one-request mode takes it;
    // the app itself is fine, so it isn't skipped for the next requests.
    if ($errno === 0 && $code === 409 && strpos((string) $out, '"body_file_unusable"') !== false) {
        return null;
    }
    if ($errno === 0 || !$sent || $method === 'GET' || $method === 'HEAD') {
        @file_put_contents($down, $errno === 0 ? 'status ' . $code : 'error ' . $errno);
        @touch($down);
        return null;
    }
    @file_put_contents($down, 'error ' . $errno);
    fail(502, 'Oculus gave no answer.');
}

/**
 * Sends Oculus's answer: its status and headers (the host's page cache kept
 * off unless Oculus says public and sets no cookie, D-225), and its body.
 * An answer Oculus marks as a public site's fixed file (x-oculus-static) is
 * also copied for the web server (S-186a, D-254).
 */
function oculusSend($answer, $env) {
    http_response_code((int) $answer['status']);
    $headers = is_array($answer['headers'] ?? null) ? $answer['headers'] : [];
    $cachePublic = false;
    $setsCookie = false;
    $mark = null;
    $keep = null;
    $hitKeep = null;
    $pathSite = null;
    // Byte ranges are Oculus's alone (S-352, D-433). Oculus answers a Range
    // itself where a route takes one (T-141a: a 206 with Content-Range); a
    // 200 is the whole answer, and to a request that carried Range it is
    // Oculus declining it (D-356). The web server must never cut a 200 into
    // its own 206 or multipart/byteranges: "Accept-Ranges: none" stops
    // Apache's byterange filter (and a front proxy's). Oculus's own
    // Accept-Ranges stands only on a 200 to a request without Range.
    $whole = (int) $answer['status'] === 200;
    $askedRange = isset($_SERVER['HTTP_RANGE']) && (string) $_SERVER['HTTP_RANGE'] !== '';
    $saysRanges = false;
    foreach ($headers as $name => $value) {
        $lower = strtolower($name);
        if ($lower === 'accept-ranges') {
            if ($whole && $askedRange) continue;
            $saysRanges = true;
        }
        if ($lower === 'set-cookie') $setsCookie = true;
        if ($lower === 'x-oculus-static') {
            $mark = (string) (is_array($value) ? reset($value) : $value);
            continue;
        }
        // Nothing was changed (S-1425); never sent on.
        if ($lower === 'x-oculus-unchanged') {
            $GLOBALS['oculusUnchanged'] = (string) (is_array($value) ? reset($value) : $value) === '1';
            continue;
        }
        // How long a page may be saved and what a visit counts as (S-1004); never sent on.
        if ($lower === 'x-oculus-page-keep') {
            $keep = (string) (is_array($value) ? reset($value) : $value);
            continue;
        }
        // Whose page's messages may be kept, not asked about (S-1428); never sent on.
        if ($lower === 'x-oculus-hit-keep') {
            $hitKeep = (string) (is_array($value) ? reset($value) : $value);
            continue;
        }
        // Which site holds this path name now (S-233, D-310); never sent on.
        if ($lower === 'x-oculus-path-site') {
            $pathSite = oculusPathSiteOf($value);
            continue;
        }
        if ($lower === 'content-length' || $lower === 'transfer-encoding' || $lower === 'connection') continue;
        if ($lower === 'cache-control') {
            // Kept only when Oculus says public (and sets no cookie, below).
            $cachePublic = stripos(implode(',', (array) $value), 'public') !== false;
            if (!$cachePublic) continue;
        }
        foreach ((array) $value as $one) header($name . ': ' . $one, false);
    }
    if (!$cachePublic || $setsCookie) {
        header_remove('Cache-Control');
        header('Cache-Control: private, no-store');
    }
    if ($whole && !$saysRanges) header('Accept-Ranges: none');
    oculusCheckCopies($pathSite, (int) $answer['status']);
    if ($hitKeep !== null && (int) $answer['status'] === 204) oculusSaveHitNote($hitKeep, $pathSite);
    // A large answer in a file Oculus wrote (S-199, D-282): sent a piece at
    // a time and deleted, never held whole here.
    if (isset($answer['bodyFile'])) {
        $file = oculusAnswerFile($answer['bodyFile'], $env);
        if ($file === null) {
            header_remove();
            fail(502, 'Oculus gave no answer.');
        }
        register_shutdown_function(function () use ($file) {
            @unlink($file);
        });
        $size = filesize($file);
        if ($mark !== null && !$setsCookie && (int) $answer['status'] === 200 && $size <= oculusMostKept($mark)) {
            if ($mark === 'page') oculusSavePage((string) file_get_contents($file), $headers, $keep, $env, $pathSite);
            else oculusKeepCopy($mark, (string) file_get_contents($file), $env, $pathSite);
        }
        // With PHP's own compression on, its buffer compresses the file as
        // it passes (no length, never ended here); otherwise the length is
        // the file's and the bytes go straight out.
        $zlib = strtolower(trim((string) ini_get('zlib.output_compression')));
        if (in_array($zlib, ['', '0', 'off', 'false', 'no'], true)) {
            if ($size !== false) header('Content-Length: ' . $size);
            for ($level = ob_get_level(); $level > 0; $level--) {
                if (!@ob_end_flush()) break;
            }
        }
        readfile($file);
        return;
    }
    $body = base64_decode((string) ($answer['body'] ?? ''));
    if ($mark !== null && !$setsCookie && (int) $answer['status'] === 200) {
        if ($mark === 'page') oculusSavePage($body, $headers, $keep, $env, $pathSite);
        else oculusKeepCopy($mark, $body, $env, $pathSite);
    }
    echo $body;
}

// The web server's own rules for the copies (S-186a, D-254), written into
// oculus-cache/.htaccess: no rewriting there, and the headers Oculus sends
// with these files (types, no sniffing, no referrer, a policy that runs
// nothing in them, same-origin only); a year's caching for a versioned
// copy, whose address never means other bytes, a day for the rest.
function oculusCacheRules() {
    return <<<'HTACCESS'
# Written by Oculus's index.php (S-186a, D-254): copies of public sites'
# fixed files, served by the web server. Safe to delete: Oculus makes them
# again when asked.
RewriteEngine Off
Options -Indexes
AddType "text/css; charset=utf-8" .css
AddType "text/javascript; charset=utf-8" .js
AddType font/woff2 .woff2
AddType image/svg+xml .svg
AddType image/x-icon .ico
AddType image/png .png
AddType image/jpeg .jpg
AddType image/webp .webp
AddType "text/plain; charset=utf-8" .txt
AddType "application/xml; charset=utf-8" .xml
<FilesMatch "\.(css|js|woff2|svg|ico|png|jpg|webp|txt|xml)$">
    Header always set X-Content-Type-Options "nosniff"
    Header always set Referrer-Policy "no-referrer"
    Header always set Cross-Origin-Resource-Policy "same-origin"
    Header always unset Cross-Origin-Opener-Policy
    Header always set Content-Security-Policy "default-src 'none'; sandbox; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
    Header always set Cache-Control "public, max-age=86400"
</FilesMatch>
<If "%{REQUEST_URI} =~ m#/v/[0-9a-f]{16}/#">
    Header always set Cache-Control "public, max-age=31536000, immutable"
</If>
# Public cards (S-258), and a site's sitemap kept with them (S-440b): kept
# by the visitor's own browser five minutes, never by a shared cache.
<If "%{REQUEST_URI} =~ m#^/oculus-cache/[a-z0-9-]+/card/#">
    Header always set Cache-Control "private, max-age=300"
</If>
# A site's own pictures (S-996), at their version: a day, as Oculus says.
<If "%{REQUEST_URI} =~ m#^/oculus-cache/[a-z0-9-]+/card/media/#">
    Header always set Cache-Control "private, max-age=86400"
</If>
# The page builder's stylesheet (S-1290), at its version, as Oculus says.
<If "%{REQUEST_URI} =~ m#^/oculus-cache/[a-z0-9-]+/card/style/#">
    Header always set Cache-Control "public, max-age=31536000, immutable"
</If>
<FilesMatch "^(\.ht.*|\.cards-gen|\.pages-off|.*\.(php|html?|tmp))$">
    Require all denied
</FilesMatch>
HTACCESS;
}

/**
 * The path site an answer names (S-233, D-310): x-oculus-path-site's
 * "<name> <owner>", the owner 16 hex digits Oculus made from the site's ID.
 * Null when absent or not of that shape.
 */
function oculusPathSiteOf($value) {
    $text = (string) (is_array($value) ? reset($value) : $value);
    // Oculus routed the request and found no path site under this name.
    if ($text === 'none') return ['name' => null, 'owner' => null];
    if (!preg_match('/^([a-z0-9]+(?:-[a-z0-9]+)*) ([0-9a-f]{16})$/', $text, $m)) return null;
    if (strlen($m[1]) > 40) return null;
    return ['name' => $m[1], 'owner' => $m[2]];
}

/** The first segment of this request's path when it could be a site's name, else null. */
function oculusFirstSegment() {
    $uri = (string) ($_SERVER['REQUEST_URI'] ?? '');
    if (!preg_match('#^/([a-z0-9]+(?:-[a-z0-9]+)*)(?:[/?]|$)#', $uri, $m)) return null;
    return strlen($m[1]) <= 40 ? $m[1] : null;
}

/**
 * Keeps the copies of oculus-cache/<name>/ only while the same site holds
 * the name (S-233, D-310). Each copy folder carries its owner in .htowner
 * (the web server refuses .ht files); an answer for the name that gives
 * another owner (the name changed hands), or "none" (Oculus routed the
 * request and the name is nobody's now: a page answered, not a redirect or
 * a failure), clears
 * the folder, so the web server never serves one site's files for another.
 * A folder without an owner (made before S-233) is cleared too.
 */
function oculusCheckCopies($pathSite, $status) {
    $name = oculusFirstSegment();
    if ($name === null) return;
    $dir = __DIR__ . '/oculus-cache/' . $name;
    if (!is_dir($dir)) return;
    // No mark: an answer given before routing (a refused method, a
    // failure, a redirect) says nothing about the name.
    if ($pathSite === null) return;
    if ($pathSite['name'] === null) {
        // Routed and nobody's: a page answered, not a redirect or a failure.
        if (($status >= 300 && $status < 400) || $status >= 500) return;
    } elseif ($pathSite['name'] !== $name) {
        return;
    } elseif (!is_link($dir) && @file_get_contents($dir . '/.htowner') === $pathSite['owner']) {
        return;
    }
    oculusClearCopies($name);
}

/** A version 4 UUID, as Oculus's record and file IDs are (a function: the script calls it before this point). */
function oculusUuid4() {
    return '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
}

/** Whether an address is a public card's: /<site>/site/images/<record>/<file>?size=card (S-258). */
function oculusIsCardUri($uri) {
    return preg_match('#^/[a-z0-9]+(?:-[a-z0-9]+)*/site/images/' . oculusUuid4() . '/' . oculusUuid4() . '\?size=card$#', $uri) === 1;
}

/** Whether an address is a site's page builder stylesheet at a version: /<site>/site/blueprint.css?v=<16 hex> (S-1290). */
function oculusIsStyleUri($uri) {
    return preg_match('#^/[a-z0-9]+(?:-[a-z0-9]+)*/site/blueprint\.css\?v=[0-9a-f]{16}$#D', $uri) === 1;
}

/** Whether an address is one of a site's own pictures at its version: /<site>/site/media/<id>?v=<n> (S-996). */
function oculusIsMediaUri($uri) {
    return preg_match('#^/[a-z0-9]+(?:-[a-z0-9]+)*/site/media/' . oculusUuid4() . '\?v=[1-9][0-9]{0,8}$#D', $uri) === 1;
}

/** The most bytes of a copy: a site's own picture may be 5 MiB, anything else 4. */
function oculusMostKept($mark) {
    return ($mark === 'media' ? 5 : 4) * 1024 * 1024;
}

/** The ending the web server knows a picture's type by, from its first bytes; null for any other file. */
function oculusPictureEnding($body) {
    if (strncmp($body, "\xff\xd8\xff", 3) === 0) return 'jpg';
    if (strncmp($body, "\x89PNG\r\n\x1a\n", 8) === 0) return 'png';
    if (strncmp($body, 'RIFF', 4) === 0 && substr($body, 8, 4) === 'WEBP') return 'webp';
    return null;
}

/** Whether an address is a path site's sitemap: /<site>/sitemap.txt (S-440b) or .xml (S-440d; a big site's part, S-440c), kept with the cards. */
function oculusIsSitemapUri($uri) {
    return preg_match('#^/[a-z0-9]+(?:-[a-z0-9]+)*/sitemap\.(?:txt|xml(?:\?part=[1-9][0-9]{0,3})?)$#', $uri) === 1;
}

/** The card copies' generation (S-258): changes each time they are all taken away. */
function oculusCardGeneration() {
    $root = __DIR__ . '/oculus-cache';
    if (!is_dir($root)) @mkdir($root, 0755);
    $file = $root . '/.cards-gen';
    clearstatcache(true, $file);
    if (is_link($file)) return 'link';
    $text = @file_get_contents($file);
    return $text === false ? '' : $text;
}

/**
 * Takes every site's card copies away at once (S-258; Oculus's
 * clearCardCopies does the same after an infected scan): a new generation
 * first, then each oculus-cache/<name>/card folder renamed away in one step,
 * so the web server stops finding them at once. With $removeOld, the
 * renamed folders are deleted too (after the answer, never following a link).
 */
function oculusClearCards($removeOld) {
    $root = __DIR__ . '/oculus-cache';
    if (is_link($root) || !is_dir($root)) return;
    $gen = $root . '/.cards-gen';
    if (is_link($gen)) @unlink($gen);
    $tmp = $gen . '.' . getmypid() . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, bin2hex(random_bytes(8))) !== false) {
        if (!@rename($tmp, $gen)) @unlink($tmp);
    } else {
        // No room to write one: the old one goes instead, so nothing made under it is shown.
        @unlink($tmp);
        @unlink($gen);
    }
    foreach (glob($root . '/*/card', GLOB_NOSORT | GLOB_ONLYDIR) ?: [] as $dir) {
        if (is_link($dir) || is_link(dirname($dir))) continue;
        @rename($dir, $root . '/.old-' . bin2hex(random_bytes(8)));
    }
    if (!$removeOld) return;
    foreach (glob($root . '/.old-*', GLOB_NOSORT | GLOB_ONLYDIR) ?: [] as $gone) {
        if (preg_match('#/\.old-[0-9a-f]{16}$#', $gone)) oculusRemoveTree($gone);
    }
}

/**
 * Removes oculus-cache/<name>/: first renamed away in one step (so the web
 * server stops finding its files at once), then deleted, never following a
 * link. Leftovers of a removal that was cut off go too.
 */
function oculusClearCopies($name) {
    $root = __DIR__ . '/oculus-cache';
    $dir = $root . '/' . $name;
    if (is_link($dir)) {
        @unlink($dir);
        return;
    }
    $old = $root . '/.old-' . bin2hex(random_bytes(8));
    if (!@rename($dir, $old)) return;
    foreach (glob($root . '/.old-*', GLOB_NOSORT | GLOB_ONLYDIR) ?: [] as $gone) {
        if (preg_match('#/\.old-[0-9a-f]{16}$#', $gone)) oculusRemoveTree($gone);
    }
}

/** Deletes a folder and what it holds; a link is removed, never followed. */
function oculusRemoveTree($dir) {
    if (is_link($dir) || !is_dir($dir)) {
        @unlink($dir);
        return;
    }
    foreach (scandir($dir) ?: [] as $entry) {
        if ($entry === '.' || $entry === '..') continue;
        oculusRemoveTree($dir . '/' . $entry);
    }
    @rmdir($dir);
}

/**
 * Copies a marked answer into public_html/oculus-cache/<site name>/…, where
 * .htaccess sends the next request for the same address. Only a path site's
 * own fixed files (the name the answer gives, x-oculus-path-site, S-233;
 * the same addresses as Oculus's staticMarkOf), at most 4 MiB, written
 * whole (a temporary file, then a rename), in a folder marked with the
 * site's owner stamp. Any failure only means the next request goes to
 * Oculus again.
 */
function oculusKeepCopy($mark, $body, $env, $pathSite) {
    if (($env['OCULUS_STATIC_CACHE'] ?? 'on') === 'off') return;
    if (in_array($mark, ['card', 'media', 'style', 'sitemap'], true) && !oculusReachesCopies($env)) return;
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') return;
    if ($body === '' || strlen($body) > oculusMostKept($mark)) return;
    $uri = (string) ($_SERVER['REQUEST_URI'] ?? '');
    $q = strpos($uri, '?');
    $path = $q === false ? $uri : substr($uri, 0, $q);
    $query = $q === false ? '' : substr($uri, $q + 1);
    if (!preg_match('#^/([a-z0-9]+(?:-[a-z0-9]+)*)/(.+)$#', $path, $m)) return;
    $name = $m[1];
    $rest = $m[2];
    // The name Oculus answered for, not the settings file's list: names
    // kept in Oculus (D-289) are path sites too (S-233).
    if ($pathSite === null || $pathSite['name'] === null || $pathSite['name'] !== $name) return;
    if ($mark === 'versioned') {
        if (!in_array($rest, ['site.css', 'site/zoom.js', 'site/search.js', 'site/random.js', 'site/lists.js', 'site/year-map.js', 'site/tour.js', 'site/old-map.js', 'site/old-map.css', 'site/live-map.js', 'site/live-map.css', 'site/exhibit.js', 'site/tags.js', 'site/in-person.css', 'site/insights.js', 'site/exhibit-cards.css', 'site/exhibit-cards.js', 'site/slides.js', 'site/cards.js'], true)) return;
        if (!preg_match('/^v=([0-9a-f]{16})$/', $query, $v)) return;
        // Oculus checked the version against the bytes it made; the copy
        // is of what visitors get, so it is never checked here again.
        $relative = $name . '/v/' . $v[1] . '/' . $rest;
    } elseif ($mark === 'card') {
        // A public card (S-258): only a card address, only under the
        // generation this request started with.
        if ($query !== 'size=card') return;
        if (!preg_match('#^site/images/(' . oculusUuid4() . ')/(' . oculusUuid4() . ')$#', $rest, $c)) return;
        if (!isset($GLOBALS['oculusCardGen']) || $GLOBALS['oculusCardGen'] !== oculusCardGeneration()) return;
        $relative = $name . '/card/' . $c[1] . '/' . $c[2] . '.jpg';
    } elseif ($mark === 'media') {
        // One of the site's own pictures (S-996), at its version: with the
        // cards, so whatever takes them away takes it too.
        if (!oculusIsMediaUri($uri)) return;
        $ending = oculusPictureEnding($body);
        if ($ending === null) return;
        if (!isset($GLOBALS['oculusCardGen']) || $GLOBALS['oculusCardGen'] !== oculusCardGeneration()) return;
        $relative = $name . '/card/media/' . substr($rest, strlen('site/media/')) . '-' . substr($query, 2) . '.' . $ending;
    } elseif ($mark === 'style') {
        // The page builder's stylesheet (S-1290), at its version: the site's
        // own header and footer are in it, so it is kept with the cards.
        if (!oculusIsStyleUri($uri)) return;
        if (!isset($GLOBALS['oculusCardGen']) || $GLOBALS['oculusCardGen'] !== oculusCardGeneration()) return;
        $relative = $name . '/card/style/' . substr($query, 2) . '.css';
    } elseif ($mark === 'sitemap') {
        // A path site's sitemap (S-440b): in the cards' folder, so any
        // change takes it away with them; only under this request's generation.
        // A big site's part (S-440c), /sitemap.xml?part=2, is kept as sitemap-2.xml.
        if ($rest === 'sitemap.xml' && preg_match('#^part=([1-9][0-9]{0,3})$#D', $query, $p)) $kept = 'sitemap-' . $p[1] . '.xml';
        elseif ($query === '' && ($rest === 'sitemap.txt' || $rest === 'sitemap.xml')) $kept = $rest;
        else return;
        if (!isset($GLOBALS['oculusCardGen']) || $GLOBALS['oculusCardGen'] !== oculusCardGeneration()) return;
        $relative = $name . '/card/' . $kept;
    } elseif ($mark === 'fixed') {
        if ($query !== '') return;
        if (!preg_match('#^(?:site/fonts/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.woff2|site/(?:artifact-icons|blueprint)/[a-z0-9][a-z0-9-]{0,60}\.svg|favicon\.ico|oculus-icon\.svg|apple-touch-icon\.png)$#', $rest)) return;
        $relative = $name . '/' . $rest;
    } else {
        return;
    }
    $root = __DIR__ . '/oculus-cache';
    $target = $root . '/' . $relative;
    if (is_file($target) && filesize($target) === strlen($body)) return;
    $siteDir = oculusCopyFolder($name, $pathSite);
    if ($siteDir === null) return;
    if (!oculusWriteCopy($target, $body)) return;
    // The folder may have changed hands (cleared and made again for another
    // site) while this copy was written: then the copy isn't left in it.
    if (!oculusOwnsCopies($siteDir, $pathSite['owner'])) @unlink($target);
    // A card whose copies were all taken away while it was written (a
    // change, S-258) isn't left either: what it shows may be withdrawn.
    if (in_array($mark, ['card', 'media', 'style', 'sitemap'], true) && $GLOBALS['oculusCardGen'] !== oculusCardGeneration()) @unlink($target);
}

/**
 * A path site's copy folder, oculus-cache/<name>, with the web server's
 * rules above it and marked for the site that holds the name (S-233); null
 * when it can't be made or is another site's.
 */
function oculusCopyFolder($name, $pathSite) {
    $root = __DIR__ . '/oculus-cache';
    if (!is_dir($root) && !@mkdir($root, 0755)) return null;
    $rules = $root . '/.htaccess';
    if (@file_get_contents($rules) !== oculusCacheRules()) {
        $tmp = $rules . '.' . getmypid() . '.tmp';
        if (@file_put_contents($tmp, oculusCacheRules()) === false || !@rename($tmp, $rules)) {
            @unlink($tmp);
            return null;
        }
    }
    // The folder's owner first (S-233): copies are never kept in a folder
    // marked for another site.
    $siteDir = $root . '/' . $name;
    if (is_link($siteDir) || (!is_dir($siteDir) && !@mkdir($siteDir, 0755))) return null;
    // Made once, never replaced (fopen 'x'): two answers for different
    // owners can't both mark the folder; the one that lost writes nothing.
    $ownerFile = $siteDir . '/.htowner';
    if (!is_file($ownerFile) || is_link($ownerFile)) {
        $handle = @fopen($ownerFile, 'xb');
        if ($handle !== false) {
            $ok = @fwrite($handle, $pathSite['owner']) === 16;
            $ok = @fclose($handle) && $ok;
            if (!$ok) {
                @unlink($ownerFile);
                return null;
            }
        }
    }
    return oculusOwnsCopies($siteDir, $pathSite['owner']) ? $siteDir : null;
}

/** Writes a copy whole (a temporary file, then a rename); whether it did. */
function oculusWriteCopy($target, $body) {
    $dir = dirname($target);
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) return false;
    $tmp = $target . '.' . getmypid() . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, $body) !== strlen($body)) {
        @unlink($tmp);
        return false;
    }
    @chmod($tmp, 0644);
    if (!@rename($tmp, $target)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

// ---- Saved pages (S-1004, D-983) ------------------------------------------
// A public page Oculus says is everyone's is saved in
// oculus-cache/<site>/card/page/, in the cards' folder, so whatever takes the
// cards away (any change made through Oculus, an infected scan, the holds
// pass, a name changing hands) takes every saved page with it. The web server
// never serves these files itself (their names start with .ht, which it
// refuses): this script does, after asking who is asking.

/**
 * A request that can change no public page, so it takes no copy away
 * (Oculus's isStrayRequest): visitor analytics' own messages (T-203), sent
 * as each page is left; anything but a change's four methods (S-1424); and
 * one to an address no change is ever sent to, as robots try all day: every
 * change Oculus takes is under /api/, /site/, /deed-of-gift/ or
 * /shared-report/, after a path
 * site's name or not.
 */
function oculusIsStray($uri, $method) {
    if (!in_array($method, ['POST', 'PUT', 'PATCH', 'DELETE'], true)) return true;
    if (preg_match('#^/(?:[a-z0-9]+(?:-[a-z0-9]+)*/)?site/insights/(?:hit|choice)$#D', $uri)) return true;
    if (preg_match('~^/[^?#%;]{0,300}(?:[?#]|$)~D', $uri) !== 1) return false;
    return preg_match('~^/(?:[^/?#]+/)?(?:api|site|deed-of-gift|shared-report)(?:[/?#]|$)~iD', $uri) !== 1;
}

/** The most pages saved for one site. */
function oculusMostSavedPages() {
    return 4000;
}

/** The addresses a page is saved under: Oculus's pageCopyKind, after the site's name. */
function oculusIsPageUri($uri) {
    if (strlen($uri) > 700) return false;
    // Browse with one filter (S-1060).
    if (preg_match('#^/[a-z0-9]+(?:-[a-z0-9]+)*/browse\\?(?:type|decade|subject)=(?:[A-Za-z0-9_.!~*\'()-]|%[0-9A-F]{2})+(?:&page=(?:[2-9]|[1-9][0-9]{1,3}))?$#D', $uri)) return true;
    return preg_match('#^/[a-z0-9]+(?:-[a-z0-9]+)*/(?:[a-z0-9-]{1,80}(?:/[a-z0-9-]{1,80}){0,7})?(?:\\?page=[1-9][0-9]{0,3})?$#D', $uri) === 1;
}

/**
 * Whether this request may be answered with a saved page, and its answer
 * saved: a GET for a page over HTTPS by a visitor like any other. Anything
 * out of the ordinary (one of Oculus's cookies, a sign-in header, a part of
 * a file, a program asking for data) goes to Oculus.
 */
function oculusMaySavePage($headers, $env) {
    foreach (['OCULUS_STATIC_CACHE', 'OCULUS_CARD_COPIES', 'OCULUS_PAGE_COPIES'] as $switch) {
        if (trim((string) ($env[$switch] ?? 'on')) === 'off') return false;
    }
    // Turned off in System settings (Oculus's setSavedPages).
    if (file_exists(__DIR__ . '/oculus-cache/.pages-off')) return false;
    if (!oculusReachesCopies($env)) return false;
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') return false;
    if (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off') return false;
    if (isset($headers['authorization']) || isset($headers['range'])) return false;
    $accept = strtolower((string) ($headers['accept'] ?? ''));
    if (strpos($accept, 'text/html') === false || strpos($accept, 'application/json') !== false) return false;
    if (preg_match('#text/html\s*;[^,]*q=#', $accept)) return false;
    $uri = (string) ($_SERVER['REQUEST_URI'] ?? '');
    if (!oculusIsPageUri($uri)) return false;
    return oculusPlainVisitor((string) ($headers['cookie'] ?? ''), explode('/', $uri)[1]) !== null;
}

/**
 * Whether someone is a visitor like any other to the site at $name (Oculus's
 * isPlainVisitor): no cookie of Oculus's for it but the search view's and
 * visitor analytics' own (T-203).
 * Their random ID changes no page and is passed over; their answer to its
 * notice does, so it is what this gives ('all' or 'essential'; '' for none
 * yet), and each has saved pages of its own. Null for anyone else.
 */
function oculusPlainVisitor($cookies, $name) {
    $choice = '';
    foreach (explode(';', $cookies) as $one) {
        $one = trim($one, " \t");
        if (stripos($one, 'oculus_') === false) continue;
        if (preg_match('/^__Host-oculus_insights(?:-[a-z0-9-]+)?=/', $one)) continue;
        // The search view draws the search page alone, which is never saved.
        if (preg_match('/^__Host-oculus_search_view(?:-[a-z0-9-]+)?=(?:browse|research)$/D', $one)) continue;
        // Another site's own, on this same address (S-413): Oculus leaves it
        // out of this site's requests, so it changes none of its pages (S-1422).
        if (preg_match('/^__Host-oculus_(?:visitor|visitor_session|visitor_code|visitor_provider|editor|popups|search_view|language)-([a-z0-9]+(?:-[a-z0-9]+)*)=/D', $one, $m)
            && $m[1] !== $name) continue;
        if (!preg_match('/^__Host-oculus_insights_choice-([a-z0-9-]+)=(all|essential)$/D', $one, $m)) return null;
        // Another site's answer, on this same address.
        if ($m[1] !== $name) continue;
        if ($choice !== '') return null;
        $choice = $m[2];
    }
    return $choice;
}

/**
 * Whether the folder Oculus takes copies away from (OCULUS_WEB_DIR) is this
 * one: its background jobs could never clear one kept anywhere else.
 */
function oculusReachesCopies($env) {
    $told = trim((string) ($env['OCULUS_WEB_DIR'] ?? ''));
    return $told === '' || realpath($told) === realpath(__DIR__);
}

/**
 * The language of a visitor's page on a site that offers more than one
 * (S-1422), from what their browser asks for, as Oculus chooses it (core's
 * acceptedLanguages and bestLanguage): the first asked for that is offered,
 * exactly or by its main part (es-MX for es), else the site's own. One of
 * the offered, so a site has at most one copy of a page in each.
 */
function oculusVisitorLanguage($offered, $fallback) {
    $asked = [];
    $header = (string) ($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? '');
    if (strlen($header) <= 1000) {
        foreach (array_slice(explode(',', $header), 0, 20) as $n => $entry) {
            $parts = explode(';', $entry);
            $tag = str_replace('_', '-', strtolower(trim($parts[0])));
            if (strlen($parts[0]) > 20 || !preg_match('/^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/D', $tag)) continue;
            $q = 1.0;
            foreach (array_slice($parts, 1) as $part) {
                if (!preg_match('/^\s*q\s*=/i', $part)) continue;
                $q = preg_match('/^\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)\s*$/iD', $part, $m) ? (float) $m[1] : 0.0;
            }
            if ($q > 0) $asked[] = [$tag, $q, $n];
        }
    }
    usort($asked, function ($a, $b) {
        return $a[1] === $b[1] ? $a[2] - $b[2] : ($a[1] < $b[1] ? 1 : -1);
    });
    foreach ($asked as [$want]) {
        if (in_array($want, $offered, true)) return $want;
        $main = explode('-', $want)[0];
        foreach ($offered as $one) {
            if (explode('-', $one)[0] === $main) return $one;
        }
    }
    return $fallback;
}

/** The languages a site offers, as Oculus says them ({ offered, fallback }); null when they aren't of that shape. */
function oculusSiteLanguages($said) {
    if (!is_array($said) || !is_array($said['offered'] ?? null) || count($said['offered']) > 50) return null;
    foreach (array_merge($said['offered'], [$said['fallback'] ?? null]) as $one) {
        if (!is_string($one) || !preg_match('/^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/D', $one)) return null;
    }
    return in_array($said['fallback'], $said['offered'], true)
        ? ['offered' => array_values($said['offered']), 'fallback' => $said['fallback']]
        : null;
}

/** Where a site's languages are kept beside its saved pages, for as long as they are. */
function oculusLanguagesFile($name) {
    return __DIR__ . '/oculus-cache/' . $name . '/card/page/.htlanguages';
}

/** This visitor's language on a site whose saved pages are in several; null when it has none in more than one. */
function oculusSavedLanguage($name) {
    $file = oculusLanguagesFile($name);
    if (is_link($file) || !is_file($file)) return null;
    $said = json_decode((string) @file_get_contents($file), true);
    // What it offered before the last change says nothing now.
    if (!is_array($said) || ($said['gen'] ?? null) !== oculusCardGeneration()) return null;
    $site = oculusSiteLanguages($said);
    return $site === null ? null : oculusVisitorLanguage($site['offered'], $site['fallback']);
}

/**
 * The file an address's page is saved in, for this visitor's answer to the
 * analytics notice and, where the site has more than one language, in
 * theirs ($language; '' for a site with one).
 */
function oculusSavedPageFile($uri, $language) {
    $name = explode('/', $uri)[1];
    $choice = (string) oculusPlainVisitor((string) ($_SERVER['HTTP_COOKIE'] ?? ''), $name);
    return __DIR__ . '/oculus-cache/' . $name . '/card/page/.ht' . hash('sha256', $uri . "\n" . $choice . ($language === '' ? '' : "\nlanguage:" . $language)) . '.json';
}

/** Sends this address's saved page; false when there is none to send. */
function oculusSendSavedPage($env, $home, $app) {
    $theirs = oculusSavedLanguage(explode('/', (string) $_SERVER['REQUEST_URI'])[1]);
    foreach (['', $theirs] as $language) {
        if ($language !== null && oculusSendSavedIn($language, $home, $app)) return true;
    }
    return false;
}

function oculusSendSavedIn($language, $home, $app) {
    $uri = (string) $_SERVER['REQUEST_URI'];
    $file = oculusSavedPageFile($uri, $language);
    // No link anywhere on the way: only files this script made.
    for ($at = $file, $up = 0; $up < 5; $at = dirname($at), $up++) {
        if (is_link($at)) return false;
    }
    if (!is_file($file)) return false;
    $saved = json_decode((string) @file_get_contents($file), true);
    if (!is_array($saved) || ($saved['v'] ?? null) !== 1 || ($saved['url'] ?? null) !== $uri) return false;
    $until = $saved['until'] ?? 0;
    if (!is_int($until) || $until <= time() || $until > time() + 6 * 3600) return false;
    // Another version of Oculus since: its pages may be drawn another way.
    $code = oculusCodeVersion($app);
    if ($code === null || ($saved['code'] ?? null) !== $code) return false;
    if (!is_array($saved['headers'] ?? null) || !is_string($saved['body'] ?? null)) return false;
    // Made before the last change, and left behind: never shown.
    if (($saved['gen'] ?? null) !== oculusCardGeneration()) return false;
    http_response_code(200);
    foreach ($saved['headers'] as $name => $values) {
        foreach ((array) $values as $one) header($name . ': ' . $one, false);
    }
    header_remove('Cache-Control');
    header('Cache-Control: private, no-store');
    header('Accept-Ranges: none');
    header('X-Oculus-Saved: 1');
    echo $saved['body'];
    if (is_array($saved['visit'] ?? null)) oculusNoteVisit($saved['visit'], (string) ($saved['bots'] ?? ''), $home);
    return true;
}

/**
 * Saves a page Oculus says may be (x-oculus-page-keep), unless something
 * changed since the request began. Any failure only means Oculus draws the
 * page again next time.
 */
function oculusSavePage($body, $headers, $keep, $env, $pathSite) {
    if (empty($GLOBALS['oculusSavable']) || $keep === null || $body === '' || strlen($body) > 2 * 1024 * 1024) return;
    $uri = (string) $_SERVER['REQUEST_URI'];
    $name = explode('/', $uri)[1];
    if ($pathSite === null || $pathSite['name'] === null || $pathSite['name'] !== $name) return;
    $note = json_decode($keep, true);
    $seconds = is_array($note) ? ($note['seconds'] ?? null) : null;
    if (!is_int($seconds) || $seconds < 1 || $seconds > 6 * 3600) return;
    $code = oculusCodeVersion($GLOBALS['app']);
    // An update that came meanwhile: drawn by the old version.
    if ($code === null || $code !== $GLOBALS['oculusCode']) return;
    $language = '';
    $site = null;
    if (!empty($note['languages'])) {
        $site = oculusSiteLanguages($note['languages']);
        if ($site === null) return;
        // Kept only as the language this script would look for it in.
        $language = oculusVisitorLanguage($site['offered'], $site['fallback']);
        if ($language !== ($note['languages']['shown'] ?? null)) return;
    }
    if (!isset($GLOBALS['oculusCardGen']) || $GLOBALS['oculusCardGen'] !== oculusCardGeneration()) return;
    $kept = [];
    foreach ($headers as $header => $value) {
        $lower = strtolower((string) $header);
        if ($lower === 'set-cookie') return;
        if (strpos($lower, 'x-oculus-') === 0) continue;
        if (in_array($lower, ['content-length', 'transfer-encoding', 'connection', 'cache-control', 'accept-ranges', 'date'], true)) continue;
        $kept[$header] = array_values((array) $value);
    }
    $saved = json_encode([
        'v' => 1,
        'url' => $uri,
        'code' => $code,
        'gen' => $GLOBALS['oculusCardGen'],
        // From when the request began, so a slow answer is no fresher than it is.
        'until' => (int) ($_SERVER['REQUEST_TIME'] ?? time()) + $seconds,
        'headers' => $kept,
        'visit' => $note['visit'] ?? null,
        'bots' => $note['bots'] ?? '',
        'body' => $body,
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if ($saved === false) return;
    $file = oculusSavedPageFile($uri, $language);
    $siteDir = oculusCopyFolder($name, $pathSite);
    if ($siteDir === null || is_link(dirname($file)) || is_link(dirname($file, 2))) return;
    if (!is_file($file) && is_dir(dirname($file)) && count(scandir(dirname($file)) ?: []) > oculusMostSavedPages()) return;
    if (!oculusWriteCopy($file, $saved)) return;
    if ($site !== null) {
        oculusWriteCopy(oculusLanguagesFile($name), (string) json_encode($site + ['gen' => $GLOBALS['oculusCardGen']]));
    }
    // Taken away, or another site's, while it was written: not left.
    if (!oculusOwnsCopies($siteDir, $pathSite['owner']) || $GLOBALS['oculusCardGen'] !== oculusCardGeneration()) @unlink($file);
}

/**
 * Notes a visit to a saved page for the site's statistics (S-626), which
 * Oculus never saw: which page, the day and the referring site's host, as
 * usage-counter.ts counts its own. No address, cookie or agent is written.
 * The background job adds them up and deletes the file.
 */
function oculusNoteVisit($visit, $bots, $home) {
    $agent = trim((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
    if ($agent === '' || $bots === '' || @preg_match('~' . str_replace('~', '\\~', $bots) . '~i', $agent) !== 0) return;
    if (preg_match('/prefetch|prerender/i', (string) ($_SERVER['HTTP_SEC_PURPOSE'] ?? $_SERVER['HTTP_PURPOSE'] ?? ''))) return;
    $line = ['d' => gmdate('Y-m-d'), 'visit' => $visit];
    $from = parse_url((string) ($_SERVER['HTTP_REFERER'] ?? ''));
    if (is_array($from) && in_array($from['scheme'] ?? '', ['http', 'https'], true)) {
        $host = preg_replace('/^www\./', '', strtolower((string) ($from['host'] ?? '')));
        $own = preg_replace('/^www\./', '', strtolower(explode(':', (string) ($_SERVER['HTTP_HOST'] ?? ''))[0]));
        if ($host !== $own && strlen($host) <= 200 && preg_match('/^[a-z0-9.:\[\]-]+$/D', $host)) $line['from'] = $host;
    }
    $file = $home . '/.oculus-saved-visits';
    clearstatcache(true, $file);
    if (is_link($file) || (is_file($file) && filesize($file) > 4 * 1024 * 1024)) return;
    $mask = umask(0077);
    @file_put_contents($file, json_encode($line, JSON_UNESCAPED_SLASHES) . "\n", FILE_APPEND | LOCK_EX);
    umask($mask);
}

// ---- Counted pages' messages (S-1428, D-1172) -------------------------------
// A site that counts its visitors (T-203) gets one message as each page is
// left. The first after any change starts Oculus, which counts it and says
// whose site it is; the next are written to a file, unread, and the
// background job asks of each what Oculus would have (its page's signature,
// the site's settings, how many one address sent). Whatever this script
// can't settle goes to Oculus as before.

/** Whether this is such a message, from this very site, on a host that keeps copies. */
function oculusMayKeepHit($headers, $env) {
    foreach (['OCULUS_STATIC_CACHE', 'OCULUS_CARD_COPIES', 'OCULUS_PAGE_COPIES'] as $switch) {
        if (trim((string) ($env[$switch] ?? 'on')) === 'off') return false;
    }
    if (file_exists(__DIR__ . '/oculus-cache/.pages-off') || !oculusReachesCopies($env)) return false;
    if (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off' || isset($headers['authorization'])) return false;
    if (!preg_match('#^/[a-z0-9]+(?:-[a-z0-9]+)*/site/insights/hit$#D', (string) ($_SERVER['REQUEST_URI'] ?? ''))) return false;
    // Sent by a page of this address, as Oculus's own check has it.
    if (($headers['origin'] ?? '') !== 'https://' . ($_SERVER['HTTP_HOST'] ?? '')) return false;
    return preg_match('#^application/json\s*(?:;|$)#i', (string) ($headers['content-type'] ?? '')) === 1;
}

/** Where what Oculus said of a site's messages is kept, beside its saved pages, for as long as they are. */
function oculusHitNoteFile($name) {
    return __DIR__ . '/oculus-cache/' . $name . '/card/page/.hthits';
}

/** Keeps what Oculus said of a site's messages, unless something changed since. */
function oculusSaveHitNote($said, $pathSite) {
    if (empty($GLOBALS['oculusHit']) || $pathSite === null || $pathSite['name'] !== oculusFirstSegment()) return;
    $site = json_decode($said, true);
    $code = oculusCodeVersion($GLOBALS['app']);
    if (!is_array($site) || $code === null || $code !== $GLOBALS['oculusCode']) return;
    if ($GLOBALS['oculusCardGen'] !== oculusCardGeneration()) return;
    $file = oculusHitNoteFile($pathSite['name']);
    $siteDir = oculusCopyFolder($pathSite['name'], $pathSite);
    if ($siteDir === null || is_link(dirname($file)) || is_link(dirname($file, 2))) return;
    if (!oculusWriteCopy($file, (string) json_encode(['code' => $code, 'gen' => $GLOBALS['oculusCardGen'], 'site' => $site]))) return;
    if (!oculusOwnsCopies($siteDir, $pathSite['owner']) || $GLOBALS['oculusCardGen'] !== oculusCardGeneration()) @unlink($file);
}

/**
 * Writes one message for the background job, or false where Oculus must
 * answer it: nothing said of the site since the last change, a visitor who
 * needs a cookie or has said something to the notice this script can't read,
 * a file that is full, or a job that hasn't come for two hours. Written with
 * the message: the time, the site and the random ID of the visitor's own
 * cookie; of the address, only a hash under a key deleted with the file.
 */
function oculusKeepHit($body, $headers, $home, $app) {
    $name = oculusFirstSegment();
    if ($name === null || $body === '' || strlen($body) > 16384) return false;
    $note = oculusHitNoteFile($name);
    for ($at = $note, $up = 0; $up < 5; $at = dirname($at), $up++) {
        if (is_link($at)) return false;
    }
    if (!is_file($note)) return false;
    $said = json_decode((string) @file_get_contents($note), true);
    if (!is_array($said) || !is_array($said['site'] ?? null)) return false;
    $code = oculusCodeVersion($app);
    if ($code === null || ($said['code'] ?? null) !== $code || ($said['gen'] ?? null) !== oculusCardGeneration()) return false;
    $site = $said['site'];
    $agent = trim((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
    $bots = (string) ($site['bots'] ?? '');
    if ($agent === '' || $bots === '' || @preg_match('~' . str_replace('~', '\\~', $bots) . '~i', $agent) !== 0) return false;
    if (isset($headers['sec-purpose']) || isset($headers['purpose'])) return false;
    $cookies = (string) ($headers['cookie'] ?? '');
    $choice = oculusPlainVisitor($cookies, $name);
    if ($choice === null || $choice === 'essential' || (!empty($site['ask']) && $choice !== 'all')) return false;
    $message = json_decode($body, true, 8);
    if (!is_array($message)) return false;
    $visitor = '';
    foreach (explode(';', $cookies) as $one) {
        if (!preg_match('/^__Host-oculus_insights-' . $name . '=(.*)$/D', trim($one, " \t"), $m)) continue;
        if ($visitor !== '' || !preg_match('/^[A-Za-z0-9_-]{44}$/D', $m[1])) return false;
        $visitor = $m[1];
    }
    // Only Oculus gives a new visitor their cookie.
    if ($visitor === '' && ($message['view'] ?? null) === true && ($message['cookies'] ?? null) === true) return false;
    $file = $home . '/.oculus-kept-hits';
    $keyFile = $file . '.key';
    clearstatcache();
    if (is_link($file) || is_link($keyFile)) return false;
    if (is_file($file) && filesize($file) > 1024 * 1024) return false;
    $mask = umask(0077);
    if (!is_file($keyFile)) {
        $made = @fopen($keyFile, 'xb');
        if ($made !== false) {
            @fwrite($made, bin2hex(random_bytes(32)));
            @fclose($made);
        }
        clearstatcache(true, $keyFile);
    }
    $key = (string) @file_get_contents($keyFile);
    $kept = false;
    // A key begun by another request this instant isn't whole yet: Oculus's then.
    if (strlen($key) === 64 && filemtime($keyFile) > time() - 7200) {
        $address = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
        $packed = @inet_pton($address);
        // An IPv6 address counts by its /64, as Oculus counts it.
        if ($packed !== false && strlen($packed) === 16 && substr($packed, 0, 12) !== str_repeat("\0", 10) . "\xff\xff") $address = bin2hex(substr($packed, 0, 8));
        $line = json_encode([
            't' => time(),
            'organizationId' => $site['organizationId'] ?? null,
            'siteId' => $site['siteId'] ?? null,
            'host' => strtolower(explode(':', (string) ($_SERVER['HTTP_HOST'] ?? ''))[0]),
            'choice' => $choice,
            'visitor' => $visitor,
            'from' => substr(hash_hmac('sha256', $address, $key), 0, 32),
            'body' => $message,
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        $kept = $line !== false && @file_put_contents($file, $line . "\n", FILE_APPEND | LOCK_EX) === strlen($line) + 1;
    }
    umask($mask);
    return $kept;
}

/** Whether a name's copy folder is marked for this owner (a real folder, a real file). */
function oculusOwnsCopies($siteDir, $owner) {
    clearstatcache(true, $siteDir . '/.htowner');
    if (is_link($siteDir) || !is_dir($siteDir) || is_link($siteDir . '/.htowner')) return false;
    return @file_get_contents($siteDir . '/.htowner') === $owner;
}
