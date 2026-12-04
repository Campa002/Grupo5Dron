<?php
// POST token, ip: el ESP32 avisa su dirección.  GET: la dirección actual (la usa la app del aula).
require __DIR__ . '/comun.php';

function responder(int $codigo, array $datos): void
{
    http_response_code($codigo);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($datos, JSON_UNESCAPED_UNICODE);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $actual = ipVigente();
    responder($actual ? 200 : 404, $actual ?? ['message' => 'El equipo del aula no está conectado.']);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    responder(405, ['message' => 'Método no permitido.']);
}

// ESP32_TOKEN está en el .env del servidor; es el mismo que HOSTING_TOKEN en secrets.h
$token = (string) getenv('ESP32_TOKEN');
if (strlen($token) < 32) {
    responder(503, ['message' => 'Falta configurar el token (de 32 letras o más).']);
}
$recibido = $_POST['token'] ?? '';
if (!is_string($recibido) || !hash_equals($token, $recibido)) {
    responder(403, ['message' => 'Token incorrecto.']);
}
$ip = $_POST['ip'] ?? '';
if (!is_string($ip) || !esIpLocal($ip)) {
    responder(400, ['message' => 'La dirección tiene que ser de una red local.']);
}
if (!guardarIp($ip)) {
    responder(500, ['message' => 'No se pudo guardar la dirección.']);
}
responder(200, ['success' => true]);
