<?php
// Dirección fija del aula (la del QR de la carcasa): lleva a la IP actual del ESP32 en el WiFi del colegio.
require __DIR__ . '/comun.php';
header('Cache-Control: no-store');
$actual = ipVigente();
if ($actual) {
    header('Location: http://' . $actual['ip'] . '/aula/', true, 302);
    exit;
}
http_response_code(503);
header('Content-Type: text/html; charset=utf-8');
?>
<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b1220">
<title>Grupo 5 - Aula</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="../descargas/estilo.css">
</head>
<body>
<main>
<p class="etiqueta">Grupo 5 &middot; Aula</p>
<h1>El equipo del aula no est&aacute; conectado</h1>
<section class="tarjeta separada">
  <p>No avis&oacute; su direcci&oacute;n en los &uacute;ltimos 30 minutos. Fijate que est&eacute; enchufado.</p>
  <p class="suave">Si est&aacute;s en el aula, conectate a la red <b>IR-UNIVERSAL</b> y entr&aacute; a <a href="http://192.168.4.1/aula/">192.168.4.1/aula/</a>.</p>
  <a class="boton principal" href="./">Probar de nuevo</a>
</section>
</main>
</body>
</html>
