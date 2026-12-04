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
$env['PATH'] = $env['PATH'] ?? '/usr/local/bin:/usr/bin:/bin';
$env['HOME'] = $env['HOME'] ?? $home;
// Shared hosting caps the threads an account may run (fork/pthread_create
// fail past it, and Oculus answers "Something went wrong"). Node starts about
// ten threads by default; one request needs few: one in libuv's pool, one for
// V8's (with --v8-pool-size=1 below). Set to more in oculus.env if needed.
$env['UV_THREADPOOL_SIZE'] = $env['UV_THREADPOOL_SIZE'] ?? '1';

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

$request = json_encode([
    'method' => $_SERVER['REQUEST_METHOD'] ?? 'GET',
    'url' => $_SERVER['REQUEST_URI'] ?? '/',
    'headers' => (object) $headers,
    'body' => base64_encode(file_get_contents('php://input')),
    'remoteAddress' => $_SERVER['REMOTE_ADDR'] ?? '',
    'https' => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
    'phpLimits' => (object) $phpLimits,
]);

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

$proc = proc_open(
    [$node, '--v8-pool-size=1', '--disable-wasm-trap-handler', '--wasm-max-mem-pages=16384', $app . '/packages/api/dist/cgi.js'],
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
proc_close($proc);

$answer = json_decode($out, true);
if (!is_array($answer) || !isset($answer['status'])) fail(502, 'Oculus gave no answer.');

http_response_code((int) $answer['status']);
$cachePublic = false;
foreach ($answer['headers'] as $name => $value) {
    $lower = strtolower($name);
    if ($lower === 'content-length' || $lower === 'transfer-encoding' || $lower === 'connection') continue;
    if ($lower === 'cache-control') {
        // Kept only when Oculus says public (and sets no cookie, below).
        $cachePublic = stripos(implode(',', (array) $value), 'public') !== false;
        if (!$cachePublic) continue;
    }
    foreach ((array) $value as $one) header($name . ': ' . $one, false);
}
$setsCookie = false;
foreach (array_keys($answer['headers']) as $name) {
    if (strtolower($name) === 'set-cookie') $setsCookie = true;
}
if (!$cachePublic || $setsCookie) {
    header_remove('Cache-Control');
    header('Cache-Control: private, no-store');
}
echo base64_decode($answer['body']);
