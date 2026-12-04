<?php
// Última dirección que avisó el ESP32 del aula. Se guarda solo la IP y la hora, en la carpeta temporal del contenedor:
// el sitio es de solo lectura. Si se pierde (contenedor nuevo), el ESP32 avisa de nuevo antes de 10 minutos.
define('ARCHIVO_IP', sys_get_temp_dir() . '/grupo5-ip.json');
const VIGENCIA_S = 30 * 60;

/** Solo direcciones de una red local: con esto el link nunca puede llevar a un sitio de internet. */
function esIpLocal(string $ip): bool
{
    return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false
        && preg_match('/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/', $ip) === 1;
}

/** ['ip' => ..., 'hace' => segundos], o null si no hay un aviso de los últimos 30 minutos. */
function ipVigente(): ?array
{
    $datos = json_decode((string) @file_get_contents(ARCHIVO_IP), true);
    $ip = $datos['ip'] ?? '';
    $hace = time() - (int) ($datos['hora'] ?? 0);
    if (!is_string($ip) || !esIpLocal($ip) || $hace > VIGENCIA_S) {
        return null;
    }
    return ['ip' => $ip, 'hace' => max(0, $hace)];
}

function guardarIp(string $ip): bool
{
    $nuevo = ARCHIVO_IP . '.' . bin2hex(random_bytes(4));
    return file_put_contents($nuevo, json_encode(['ip' => $ip, 'hora' => time()])) !== false
        && rename($nuevo, ARCHIVO_IP);
}
