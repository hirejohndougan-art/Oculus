<?php
// Oculus on shared hosting (SiteGround and similar): one request at a time.
// The host forbids Node from opening a port, so this file hands each web
// request to packages/api/dist/cgi.js and sends back its answer.
// Copy this file and .htaccess into the subdomain's public_html.
// BUILT, NOT REVIEWED (John, 2026-12-01).

$home = dirname(__DIR__, 3);              // ~/www/<subdomain>/public_html -> ~
$envFile = $home . '/oculus.env';         // settings, kept outside public_html

$env = [];
if (is_readable($envFile)) {
    foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#') continue;
        $eq = strpos($line, '=');
        if ($eq === false) continue;
        $env[trim(substr($line, 0, $eq))] = trim(substr($line, $eq + 1));
    }
}
$node = $env['OCULUS_NODE_BIN'] ?? 'node';
$app = $env['OCULUS_APP_DIR'] ?? ($home . '/oculus-src');
$env['PATH'] = $env['PATH'] ?? '/usr/local/bin:/usr/bin:/bin';
$env['HOME'] = $env['HOME'] ?? $home;

function fail($status, $text) {
    http_response_code($status);
    header('Content-Type: text/plain; charset=utf-8');
    echo $text;
    exit;
}

if (!is_readable($envFile)) fail(503, 'Oculus is not configured yet (oculus.env is missing).');

$headers = [];
foreach ($_SERVER as $key => $value) {
    if (strpos($key, 'HTTP_') === 0) {
        $headers[strtolower(str_replace('_', '-', substr($key, 5)))] = $value;
    }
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
]);

$proc = proc_open(
    [$node, $app . '/packages/api/dist/cgi.js'],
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
foreach ($answer['headers'] as $name => $value) {
    $lower = strtolower($name);
    if ($lower === 'content-length' || $lower === 'transfer-encoding' || $lower === 'connection') continue;
    foreach ((array) $value as $one) header($name . ': ' . $one, false);
}
echo base64_decode($answer['body']);
