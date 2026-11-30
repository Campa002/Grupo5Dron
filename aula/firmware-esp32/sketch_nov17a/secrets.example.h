// EJEMPLO con valores falsos. Copiá este archivo como secrets.h (en esta misma carpeta) y completalo.
// secrets.h no se sube al repo (está en .gitignore): el repo es público.
#pragma once

// WiFi del colegio (WPA2 con contraseña, 2,4 GHz). Con el nombre vacío, el ESP32 solo usa su red propia.
#define COLEGIO_WIFI "WiFi-del-colegio"
#define COLEGIO_CLAVE "clave-de-ejemplo"

// Contraseña de la red propia IR-UNIVERSAL: de 8 a 63 letras. No repitas la que estuvo en el repo.
#define AULA_CLAVE "clave-de-ejemplo"

// Servidor: dirección con https:// y sin barra al final. Vacía: el ESP32 no avisa su IP.
#define HOSTING_URL "https://40.160.138.65"
// El ESP32_TOKEN del servidor: está en server/grupo5/.env.
#define HOSTING_TOKEN "token-de-ejemplo"
