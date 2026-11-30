
// ==========================================
// CONTROL REMOTO IR UNIVERSAL - ESP32
// Grupo 5: luces (relé) y equipos por infrarrojo. Placa: ESP32-WROOM-32 (30 pines, 4 MB).
// ==========================================

// Estas tres líneas van ANTES de IRremote.hpp. Los controles de aire mandan entre 200 y 600 pulsos,
// a veces en varias partes separadas por hasta 35 ms: hay que capturarlos enteros y sin recortar los espacios.
#define RAW_BUFFER_LENGTH 750
#define RECORD_GAP_MICROS 36000
#define USE_16_BIT_TIMING_BUFFER

#include <IRremote.hpp>
#include <Preferences.h>
#include <string.h>
#include <WiFi.h>
#include <WebServer.h>
#include <LittleFS.h>
#include <ESPmDNS.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include "pagina_aula.h"

#if !__has_include("secrets.h")
#error "Falta secrets.h: copia secrets.example.h como secrets.h y completalo (ver el README del firmware)."
#endif
#include "secrets.h"

// ---------- Pines del circuito soldado ----------
#define IR_RECEIVE_PIN 15   // receptor KY-022
#define IR_SEND_PIN 18      // emisor: base del BC337 (2 LED IR)
#define RELE_PIN 26         // relé de las luces
// Nivel que PRENDE el relé. La mayoría de los módulos se activan en bajo; si las luces andan al revés, poner HIGH.
#define RELE_PRENDIDO LOW
#define RELE_APAGADO (RELE_PRENDIDO == LOW ? HIGH : LOW)

// ---------- Redes WiFi ----------
// La red propia. Si cambiás el nombre, cambialo también en la app (RED_AULA en Esp32Api.kt) y en pagina_aula.h.
// Las contraseñas y el WiFi del colegio van en secrets.h.
const char* ssid = "IR-UNIVERSAL";
static_assert(sizeof(AULA_CLAVE) >= 9 && sizeof(AULA_CLAVE) <= 64, "AULA_CLAVE tiene que tener de 8 a 63 letras.");
#define REINTENTO_COLEGIO_MS 60000UL
#define NOMBRE_LOCAL "grupo5aula"   // http://grupo5aula.local (no todos los celulares lo entienden)
#define AVISO_IP_MS 600000UL        // cada cuánto se le avisa la IP al hosting
#define AVISO_FALLIDO_MS 60000UL    // si falló, se prueba antes
#define MAX_CELULARES 4     // conexiones WiFi a la vez

#define MAX_SIGNALS 20
#define MAX_RAW_LENGTH 750
#define MIN_RAW_LENGTH 12   // menos que esto es ruido (por ejemplo, de los tubos de luz): se ignora
#define IR_FREQUENCY 38
#define LEARNING_TIMEOUT_MS 60000UL

Preferences memoria;

// ==========================================
// SERVIDOR
// ==========================================

// WebServer atiende un cliente por vez y espera hasta 5 s a uno que se conectó y no pidió nada (los navegadores
// abren conexiones de más). Si hay otro esperando, acá se lo suelta enseguida.
class ServidorAula : public WebServer {
public:
  using WebServer::WebServer;
  void atender() {
    if (_currentStatus == HC_WAIT_READ && !_currentClient.available() &&
        millis() - _statusChange > 100 && _server.hasClient()) {
      _currentClient.stop();
      _currentStatus = HC_NONE;
    }
    handleClient();
  }
};

ServidorAula server(80);

// ==========================================
// ESTRUCTURAS
// ==========================================

struct SignalData {
  uint16_t count;
  uint16_t raw[MAX_RAW_LENGTH];
};

struct SignalMeta {
  char device[32];
  char action[16];
};

SignalData signalData;

bool learningMode = false;
unsigned long learningStart = 0;
bool lucesPrendidas = false;

String pendingDevice;
String pendingAction;

String learningStatus = "idle";
String learningMessage = "Sin aprendizaje activo.";

// ==========================================
// CLAVES DE MEMORIA
// ==========================================

String getSignalKey(int slot) {
  return "s" + String(slot);
}

String getMetaKey(int slot) {
  return "m" + String(slot);
}

// ==========================================
// COMPROBAR SEÑALES
// ==========================================

bool signalExists(int slot) {
  return memoria.getBytesLength(
    getSignalKey(slot).c_str()
  ) >= sizeof(uint16_t);
}

bool readMetadata(int slot, SignalMeta &meta) {
  String key = getMetaKey(slot);

  if (memoria.getBytesLength(key.c_str()) != sizeof(meta)) {
    return false;
  }

  return memoria.getBytes(
    key.c_str(), &meta, sizeof(meta)
  ) == sizeof(meta);
}

int findFreeSlot() {
  for (int i = 0; i < MAX_SIGNALS; i++) {
    if (!signalExists(i)) {
      return i;
    }
  }

  return -1;
}

// Señal ya guardada con ese dispositivo y esa acción: al volver a aprender, se reemplaza
int findSlot(const String &device, const String &action) {
  for (int i = 0; i < MAX_SIGNALS; i++) {
    SignalMeta meta = {};
    if (signalExists(i) && readMetadata(i, meta) &&
        device.equalsIgnoreCase(meta.device) && action.equalsIgnoreCase(meta.action)) {
      return i;
    }
  }
  return -1;
}

int slotToSave(const String &device, const String &action) {
  int slot = findSlot(device, action);
  return slot != -1 ? slot : findFreeSlot();
}

// ==========================================
// LUCES
// ==========================================

void setLuces(bool prender) {
  lucesPrendidas = prender;
  digitalWrite(RELE_PIN, prender ? RELE_PRENDIDO : RELE_APAGADO);
  Serial.println(prender ? "Luces encendidas." : "Luces apagadas.");
}

// ==========================================
// CONVERTIR TEXTO A FORMATO JSON
// ==========================================

String jsonEscape(const char* input) {
  String output;

  while (*input) {
    char c = *input++;

    switch (c) {
      case '"':
        output += "\\\"";
        break;

      case '\\':
        output += "\\\\";
        break;

      case '\n':
        output += "\\n";
        break;

      case '\r':
        output += "\\r";
        break;

      case '\t':
        output += "\\t";
        break;

      default:
        if ((unsigned char)c < 0x20) {
          output += ' ';
        } else {
          output += c;
        }
        break;
    }
  }

  return output;
}

// ==========================================
// GENERAR LISTA DE SEÑALES EN JSON
// ==========================================

String getSignalsJson() {
  String json = "{\"signals\":[";
  bool first = true;

  for (int i = 0; i < MAX_SIGNALS; i++) {

    if (!signalExists(i)) {
      continue;
    }

    SignalMeta meta = {};

    bool hasMetadata = readMetadata(i, meta);

    String device = "Sin identificar";
    String action = "";

    if (hasMetadata) {
      device = jsonEscape(meta.device);
      action = jsonEscape(meta.action);
    }

    if (!first) {
      json += ",";
    }

    first = false;

    json += "{";
    json += "\"id\":";
    json += String(i + 1);

    json += ",\"device\":\"";
    json += device;

    json += "\",\"action\":\"";
    json += action;

    json += "\"}";
  }

  json += "]}";

  return json;
}

// ==========================================
// GUARDAR NOMBRE Y ACCION
// ==========================================

bool saveMetadata(int slot, String device, String action) {
  SignalMeta meta = {};

  device.toCharArray(meta.device, sizeof(meta.device));
  action.toCharArray(meta.action, sizeof(meta.action));

  String key = getMetaKey(slot);

  return memoria.putBytes(
    key.c_str(), &meta, sizeof(meta)
  ) == sizeof(meta);
}

// ==========================================
// LISTAR SEÑALES
// ==========================================

void listSignals() {
  Serial.println("\n======= DISPOSITIVOS GUARDADOS =======");

  bool found = false;

  for (int i = 0; i < MAX_SIGNALS; i++) {
    if (!signalExists(i)) {
      continue;
    }

    found = true;

    size_t size = memoria.getBytesLength(getSignalKey(i).c_str());

    if (size > sizeof(SignalData)) {
      Serial.print("ID ");
      Serial.print(i + 1);
      Serial.println(": datos invalidos");
      continue;
    }

    Serial.print("ID: ");
    Serial.print(i + 1);

    SignalMeta meta = {};

    if (readMetadata(i, meta)) {
      Serial.print(" | Dispositivo: ");
      Serial.print(meta.device);

      Serial.print(" | Accion: ");
      Serial.print(meta.action);
    } else {
      Serial.print(" | Sin identificar");
    }

    Serial.print(" | Duraciones: ");
    Serial.println(size / sizeof(uint16_t) - 1);
  }

  if (!found) {
    Serial.println("No hay señales guardadas.");
  }

  Serial.println("======================================\n");
}

// ==========================================
// APRENDER Y GUARDAR SEÑAL
// ==========================================

void saveSignal() {
  uint16_t rawLength = IrReceiver.irparams.rawlen;

  // Ruido: se ignora y se sigue esperando el control
  if (rawLength - 1 < MIN_RAW_LENGTH) {
    IrReceiver.resume();
    return;
  }

  // El buffer se llenó: la señal quedó cortada y no serviría
  if (rawLength >= RAW_BUFFER_LENGTH - 1) {
    Serial.println("Señal demasiado larga.");

    learningMode = false;
    learningStatus = "error";
    learningMessage = "La señal es demasiado larga. Apretá el botón una sola vez, sin mantenerlo.";

    IrReceiver.resume();
    return;
  }

  int slot = slotToSave(pendingDevice, pendingAction);

  if (slot == -1) {
    Serial.println("No hay espacio disponible.");

    learningMode = false;
    learningStatus = "error";
    learningMessage = "No hay espacio disponible para guardar otra señal.";

    IrReceiver.resume();
    return;
  }

  signalData = {};
  signalData.count = rawLength - 1;

  for (int i = 1; i < rawLength; i++) {
    uint32_t duration =
      IrReceiver.irparams.rawbuf[i] * MICROS_PER_TICK;

    if (duration > 65535) {
      duration = 65535;
    }

    signalData.raw[i - 1] = duration;
  }

  String key = getSignalKey(slot);

  size_t bytesToSave =
    sizeof(signalData.count) +
    signalData.count * sizeof(uint16_t);

  size_t saved = memoria.putBytes(
    key.c_str(), &signalData, bytesToSave
  );

  if (saved == bytesToSave) {

    if (saveMetadata(slot, pendingDevice, pendingAction)) {

      Serial.println("\n¡Señal guardada correctamente!");

      Serial.print("ID: ");
      Serial.println(slot + 1);

      Serial.print("Dispositivo: ");
      Serial.println(pendingDevice);

      Serial.print("Accion: ");
      Serial.println(pendingAction);

      learningStatus = "success";
      learningMessage = "Señal guardada correctamente.";

    } else {

      memoria.remove(key.c_str());

      learningStatus = "error";
      learningMessage = "No se pudo guardar la identificacion de la señal.";

      Serial.println("Error al guardar identificacion.");
    }

  } else {

    learningStatus = "error";
    learningMessage = "No se pudo guardar la señal: la memoria está llena. Borrá alguna que no uses.";

    Serial.println("Error al guardar la señal (memoria llena).");
  }

  learningMode = false;

  IrReceiver.resume();

  Serial.println("\nAprendizaje finalizado.");
}

// ==========================================
// TRANSMITIR POR ID
// ==========================================

bool transmitSignal(int id) {

  if (id < 1 || id > MAX_SIGNALS) {
    Serial.println("ID invalido.");
    return false;
  }

  int slot = id - 1;
  String key = getSignalKey(slot);

  size_t size = memoria.getBytesLength(key.c_str());

  if (size < sizeof(uint16_t) || size > sizeof(signalData)) {
    Serial.println("No existe una señal valida con ese ID.");
    return false;
  }

  signalData = {};

  if (memoria.getBytes(key.c_str(), &signalData, size) != size ||
      signalData.count == 0 ||
      signalData.count > MAX_RAW_LENGTH ||
      size != sizeof(uint16_t) +
              signalData.count * sizeof(uint16_t)) {

    Serial.println("Error al recuperar la señal.");
    return false;
  }

  Serial.println("Transmitiendo señal infrarroja...");

  IrSender.sendRaw(
    signalData.raw,
    signalData.count,
    IR_FREQUENCY
  );

  Serial.println("Transmision finalizada.");

  // El receptor también escuchó lo que se transmitió: se lo deja listo para volver a aprender
  IrReceiver.restartAfterSend();
  IrReceiver.resume();

  return true;
}

// ==========================================
// BUSCAR POR NOMBRE
// ==========================================

void transmitByName(String device, String action) {
  int slot = findSlot(device, action);

  if (slot == -1) {
    Serial.println("No se encontro esa combinacion.");
    return;
  }

  transmitSignal(slot + 1);
}

// ==========================================
// APRENDER UNA NUEVA SEÑAL
// ==========================================

bool startLearning(String device, String action) {

  device.trim();
  action.trim();

  if (learningMode) {
    learningMessage = "Ya hay un aprendizaje en curso.";
    return false;
  }

  if (device.length() == 0 || action.length() == 0 ||
      device.length() >= 32 || action.length() >= 16) {

    learningStatus = "error";
    learningMessage = "Nombre o accion invalida.";

    Serial.println("Nombre o accion invalida.");
    return false;
  }

  if (slotToSave(device, action) == -1) {

    learningStatus = "error";
    learningMessage = "No hay espacio disponible.";

    Serial.println("No hay espacio disponible.");
    return false;
  }

  pendingDevice = device;
  pendingAction = action;

  learningMode = true;
  learningStart = millis();
  IrReceiver.resume(); // descarta lo que haya captado antes (ruido, otro control o lo que se transmitió)

  learningStatus = "learning";
  learningMessage = "Esperando señal del control remoto.";

  Serial.println("\n======= MODO APRENDIZAJE =======");

  Serial.print("Dispositivo: ");
  Serial.println(device);

  Serial.print("Accion: ");
  Serial.println(action);

  Serial.println("Apunta el control al receptor IR.");
  Serial.println("Presiona el boton correspondiente.");
  Serial.println("Esperando señal...");

  return true;
}

// ==========================================
// ASIGNAR NOMBRE A UNA SEÑAL EXISTENTE
// ==========================================

bool labelExistingSignal(
  int id, String device, String action
) {
  if (id < 1 || id > MAX_SIGNALS ||
      !signalExists(id - 1)) {

    return false;
  }

  device.trim();
  action.trim();

  if (device.length() == 0 || action.length() == 0 ||
      device.length() >= 32 || action.length() >= 16) {

    return false;
  }

  if (saveMetadata(id - 1, device, action)) {
    Serial.println("Identificacion guardada correctamente.");
    return true;
  }

  Serial.println("Error al guardar identificacion.");
  return false;
}

// ==========================================
// PROCESAR COMANDOS
// ==========================================

void processCommand(String command) {
  command.trim();

  if (command.equalsIgnoreCase("L")) {
    listSignals();
    return;
  }

    if (command.equalsIgnoreCase("C")) {
    learningMode = false;

    pendingDevice = "";
    pendingAction = "";

    learningStatus = "cancelled";
    learningMessage = "Aprendizaje cancelado.";

    IrReceiver.resume();

    Serial.println("Aprendizaje cancelado.");
    return;
  }

  // A|Dispositivo|Accion
  if (command.startsWith("A|")) {
    int first = command.indexOf('|');
    int second = command.indexOf('|', first + 1);

    if (second == -1) {
      Serial.println("Formato: A|Dispositivo|Accion");
      return;
    }

    String device = command.substring(first + 1, second);
    String action = command.substring(second + 1);

    startLearning(device, action);
    return;
  }

  // T|Dispositivo|Accion
  if (command.startsWith("T|")) {
    int first = command.indexOf('|');
    int second = command.indexOf('|', first + 1);

    if (second == -1) {
      Serial.println("Formato: T|Dispositivo|Accion");
      return;
    }

    String device = command.substring(first + 1, second);
    String action = command.substring(second + 1);

    transmitByName(device, action);
    return;
  }

  // N|ID|Dispositivo|Accion
  if (command.startsWith("N|")) {
    int first = command.indexOf('|');
    int second = command.indexOf('|', first + 1);
    int third = command.indexOf('|', second + 1);

    if (second == -1 || third == -1) {
      Serial.println("Formato: N|ID|Dispositivo|Accion");
      return;
    }

    int id = command.substring(first + 1, second).toInt();

    String device = command.substring(second + 1, third);
    String action = command.substring(third + 1);

    labelExistingSignal(id, device, action);
    return;
  }

  // Compatibilidad con T 2
  if (command.startsWith("T ")) {
    int id = command.substring(2).toInt();
    transmitSignal(id);
    return;
  }

  Serial.println("\nComandos disponibles:");
  Serial.println("A|Dispositivo|Accion = Aprender");
  Serial.println("N|ID|Dispositivo|Accion = Identificar señal existente");
  Serial.println("T|Dispositivo|Accion = Transmitir por nombre");
  Serial.println("T ID = Transmitir por ID");
  Serial.println("L = Listar señales");
  Serial.println("C = Cancelar aprendizaje");
}

// ==========================================
// ARCHIVOS (LittleFS): la portada y la web del dron
// ==========================================

// Los archivos se suben comprimidos (.gz): streamFile avisa al navegador que tiene que descomprimirlos
const char* tipoDeArchivo(const String &ruta) {
  if (ruta.endsWith(".html") || ruta.endsWith(".php")) return "text/html; charset=utf-8";
  if (ruta.endsWith(".css")) return "text/css";
  if (ruta.endsWith(".js")) return "application/javascript";
  if (ruta.endsWith(".json")) return "application/json";
  if (ruta.endsWith(".png")) return "image/png";
  if (ruta.endsWith(".jpg")) return "image/jpeg";
  if (ruta.endsWith(".ico")) return "image/x-icon";
  if (ruta.endsWith(".woff2")) return "font/woff2";
  return "application/octet-stream";
}

bool servirArchivo(String ruta) {
  if (ruta.endsWith("/")) ruta += "index.html";

  String archivo = LittleFS.exists(ruta + ".gz") ? ruta + ".gz" : ruta;
  if (!LittleFS.exists(archivo)) return false;

  File f = LittleFS.open(archivo, "r");
  if (!f || f.isDirectory()) return false;

  // Las librerías no cambian: quedan guardadas en el navegador y no se vuelven a pedir
  server.sendHeader("Cache-Control", ruta.indexOf("/libs/") != -1 ? "max-age=604800" : "no-cache");
  server.streamFile(f, tipoDeArchivo(ruta));
  f.close();
  return true;
}

// ==========================================
// CONFIGURAR SERVIDOR WEB
// ==========================================

void setupWebServer() {

  server.on("/status", HTTP_GET, []() {
    server.send(
      200,
      "text/plain",
      "IR UNIVERSAL OK"
    );
  });

  // La web del aula, para cualquier navegador conectado a la red del ESP32
  auto paginaAula = []() {
    server.send_P(200, "text/html; charset=utf-8", PAGINA_AULA);
  };
  server.on("/aula/", HTTP_GET, paginaAula);

  // La portada; si todavía no se subieron los archivos, la web del aula
  server.on("/", HTTP_GET, [paginaAula]() {
    if (!servirArchivo("/")) paginaAula();
  });

  // Las apps se bajan del hosting, no de acá
  server.on("/descargas", HTTP_GET, []() {
    server.sendHeader("Location", HOSTING_URL "/descargas/");
    server.send(302, "text/plain", "");
  });

  // Sin la barra del final no andarían las rutas relativas de cada web
  for (const char* web : {"/aula", "/dron"}) {
    server.on(web, HTTP_GET, [web]() {
      server.sendHeader("Location", String(web) + "/");
      server.send(302, "text/plain", "");
    });
  }

  server.onNotFound([]() {
    if (server.method() == HTTP_GET && servirArchivo(server.uri())) return;
    server.send(404, "application/json", "{\"success\":false,\"message\":\"Esa dirección no existe.\"}");
  });

  // ==========================================
  // LUCES
  // ==========================================

  server.on("/luces", HTTP_GET, []() {
    server.send(200, "application/json", lucesPrendidas ? "{\"estado\":\"on\"}" : "{\"estado\":\"off\"}");
  });

  server.on("/luces", HTTP_POST, []() {
    String estado = server.arg("estado");

    if (estado != "on" && estado != "off") {
      server.send(400, "application/json", "{\"success\":false,\"message\":\"El estado tiene que ser on u off.\"}");
      return;
    }

    setLuces(estado == "on");
    server.send(200, "application/json", lucesPrendidas
      ? "{\"success\":true,\"estado\":\"on\",\"message\":\"Luces encendidas.\"}"
      : "{\"success\":true,\"estado\":\"off\",\"message\":\"Luces apagadas.\"}");
  });

  server.on("/signals", HTTP_GET, []() {
    String json = getSignalsJson();

    server.send(
      200,
      "application/json; charset=utf-8",
      json
    );
  });

    // ==========================================
  // INICIAR APRENDIZAJE DESDE EL CELULAR
  // ==========================================

  server.on("/learn", HTTP_POST, []() {

    String device = server.arg("device");
    String action = server.arg("action");

    bool started = startLearning(device, action);

    if (started) {
      server.send(
        200,
        "application/json",
        "{\"success\":true,\"message\":\"Aprendizaje iniciado.\"}"
      );
    } else {
      String json = "{\"success\":false,\"message\":\"";
      json += jsonEscape(learningMessage.c_str());
      json += "\"}";

      server.send(400, "application/json", json);
    }
  });


  // ==========================================
  // CONSULTAR ESTADO DEL APRENDIZAJE
  // ==========================================

  server.on("/learning", HTTP_GET, []() {

    String json = "{";

    json += "\"status\":\"";
    json += learningStatus;
    json += "\",";

    json += "\"learning\":";
    json += learningMode ? "true" : "false";
    json += ",";

    json += "\"device\":\"";
    json += jsonEscape(pendingDevice.c_str());
    json += "\",";

    json += "\"action\":\"";
    json += jsonEscape(pendingAction.c_str());
    json += "\",";

    json += "\"message\":\"";
    json += jsonEscape(learningMessage.c_str());
    json += "\"";

    json += "}";

    server.send(
      200,
      "application/json; charset=utf-8",
      json
    );
  });


  // ==========================================
  // CANCELAR APRENDIZAJE
  // ==========================================

  server.on("/cancel", HTTP_POST, []() {

    if (!learningMode) {
      server.send(
        400,
        "application/json",
        "{\"success\":false,\"message\":\"No hay aprendizaje activo.\"}"
      );
      return;
    }

    learningMode = false;

    pendingDevice = "";
    pendingAction = "";

    learningStatus = "cancelled";
    learningMessage = "Aprendizaje cancelado.";

    IrReceiver.resume();

    server.send(
      200,
      "application/json",
      "{\"success\":true,\"message\":\"Aprendizaje cancelado.\"}"
    );
  });


  // ==========================================
  // BORRAR UNA SEÑAL
  // ==========================================

  server.on("/delete", HTTP_POST, []() {

    if (learningMode) {
      server.send(
        409,
        "application/json",
        "{\"success\":false,\"message\":\"No se pueden borrar señales durante el aprendizaje.\"}"
      );
      return;
    }

    int id = server.arg("id").toInt();

    if (id < 1 || id > MAX_SIGNALS) {
      server.send(
        400,
        "application/json",
        "{\"success\":false,\"message\":\"ID invalido.\"}"
      );
      return;
    }

    int slot = id - 1;

    if (!signalExists(slot)) {
      server.send(
        404,
        "application/json",
        "{\"success\":false,\"message\":\"La señal no existe.\"}"
      );
      return;
    }

    String signalKey = getSignalKey(slot);
    String metaKey = getMetaKey(slot);

    bool signalDeleted = memoria.remove(signalKey.c_str());
    memoria.remove(metaKey.c_str());

    if (signalDeleted) {
      server.send(
        200,
        "application/json",
        "{\"success\":true,\"message\":\"Señal eliminada correctamente.\"}"
      );
    } else {
      server.send(
        500,
        "application/json",
        "{\"success\":false,\"message\":\"No se pudo eliminar la señal.\"}"
      );
    }
  });


  // ==========================================
  // CAMBIAR NOMBRE O ACCION DE UNA SEÑAL
  // ==========================================

  server.on("/label", HTTP_POST, []() {

    int id = server.arg("id").toInt();

    String device = server.arg("device");
    String action = server.arg("action");

    bool updated = labelExistingSignal(
      id,
      device,
      action
    );

    if (updated) {
      server.send(
        200,
        "application/json",
        "{\"success\":true,\"message\":\"Identificacion actualizada.\"}"
      );
    } else {
      server.send(
        400,
        "application/json",
        "{\"success\":false,\"message\":\"No se pudo actualizar la identificacion.\"}"
      );
    }
  });


  // ==========================================
  // TRANSMITIR UNA SEÑAL POR ID
  // ==========================================

  server.on("/transmit", HTTP_POST, []() {

    if (learningMode) {
      server.send(
        409,
        "application/json",
        "{\"success\":false,\"message\":\"No se puede transmitir durante el aprendizaje.\"}"
      );
      return;
    }

    int id = server.arg("id").toInt();

    bool transmitted = transmitSignal(id);

    if (transmitted) {
      server.send(
        200,
        "application/json",
        "{\"success\":true,\"message\":\"Transmision enviada.\"}"
      );
    } else {
      server.send(
        400,
        "application/json",
        "{\"success\":false,\"message\":\"No se pudo transmitir la señal.\"}"
      );
    }
  });

  server.begin();

  Serial.println("Servidor HTTP iniciado.");
}

// ==========================================
// REDES: IR-UNIVERSAL siempre, y el WiFi del colegio cuando se puede
// ==========================================

unsigned long ultimoIntento = 0;

// Buscar una red ocupa la radio un par de segundos y los celulares de IR-UNIVERSAL lo notan: por eso la
// reconexión automática va apagada y se prueba una vez por minuto. Las dos redes comparten radio: al
// conectarse al colegio, IR-UNIVERSAL pasa al canal de esa red.
void conectarColegio() {
  ultimoIntento = millis();
  WiFi.begin(COLEGIO_WIFI, COLEGIO_CLAVE);
}

// El WiFi del colegio da una IP que puede cambiar: se la manda al hosting, que arma el link fijo del aula.
// El certificado del hosting se verifica, para no darle el token a otro.
bool mandarIp(const IPAddress &ip) {
  NetworkClientSecure cliente;
  cliente.useBuiltinCACertBundle();
  cliente.setHandshakeTimeout(15);
  HTTPClient http;
  http.setConnectTimeout(8000);
  http.setTimeout(8000);
  if (!http.begin(cliente, HOSTING_URL "/aula/ip.php")) return false;
  http.addHeader("Content-Type", "application/x-www-form-urlencoded");
  int codigo = http.POST("token=" HOSTING_TOKEN "&ip=" + ip.toString());
  http.end();
  Serial.printf("Aviso de la IP al hosting: %s (%d)\n", codigo == 200 ? "listo" : "no se pudo", codigo);
  return codigo == 200;
}

// Va en su propia tarea: una conexión lenta no frena al servidor del aula
void tareaAvisarIp(void *) {
  IPAddress avisada;
  unsigned long ultimo = 0, espera = 0;
  for (;;) {
    delay(1000);
    if (WiFi.status() != WL_CONNECTED) {
      avisada = IPAddress();
      continue;
    }
    IPAddress ip = WiFi.localIP();
    if (ip == avisada && millis() - ultimo < espera) continue;
    espera = mandarIp(ip) ? AVISO_IP_MS : AVISO_FALLIDO_MS;
    avisada = ip;
    ultimo = millis();
  }
}

void iniciarRedes() {
  WiFi.persistent(false); // las claves no quedan copiadas en la memoria
  WiFi.onEvent([](arduino_event_id_t, arduino_event_info_t) {
    Serial.print("WiFi del colegio: conectado, IP ");
    Serial.println(WiFi.localIP());
  }, ARDUINO_EVENT_WIFI_STA_GOT_IP);

  bool conColegio = strlen(COLEGIO_WIFI) > 0;
  WiFi.setHostname(NOMBRE_LOCAL);
  WiFi.mode(conColegio ? WIFI_AP_STA : WIFI_AP);
  WiFi.setSleep(false);

  if (WiFi.softAP(ssid, AULA_CLAVE, 1, 0, MAX_CELULARES)) {
    Serial.println("\nWi-Fi iniciado correctamente.");

    Serial.print("Red: ");
    Serial.println(ssid);

    Serial.print("IP del ESP32: ");
    Serial.println(WiFi.softAPIP());
  } else {
    Serial.println("Error al iniciar Wi-Fi.");
  }

  if (conColegio) {
    WiFi.setAutoReconnect(false);
    conectarColegio();
    if (strlen(HOSTING_URL) > 0) xTaskCreatePinnedToCore(tareaAvisarIp, "avisarIp", 12288, nullptr, 1, nullptr, 0);
  }

  if (MDNS.begin(NOMBRE_LOCAL)) MDNS.addService("http", "tcp", 80);
}

// WiFi.begin() vuelve enseguida: si el colegio no está, lo demás sigue andando
void cuidarRedes() {
  if (strlen(COLEGIO_WIFI) == 0 || learningMode || WiFi.status() == WL_CONNECTED) return;
  if (millis() - ultimoIntento > REINTENTO_COLEGIO_MS) conectarColegio();
}

// ==========================================
// SETUP
// ==========================================

void setup() {
  // Lo primero: el relé arranca apagado (el nivel se fija antes de habilitar la salida, para que no parpadee)
  digitalWrite(RELE_PIN, RELE_APAGADO);
  pinMode(RELE_PIN, OUTPUT);
  digitalWrite(RELE_PIN, RELE_APAGADO);

  Serial.begin(115200);

  // Inicializar memoria permanente
  // "senales" es la partición propia de 64 KB (partitions.csv). Sin ella, la común de 20 KB.
  if (!memoria.begin("IRUniversal", false, "senales")) {
    Serial.println("AVISO: sin la particion 'senales', queda menos lugar para guardar.");
    memoria.begin("IRUniversal", false);
  }

  if (!LittleFS.begin()) {
    Serial.println("AVISO: no estan los archivos de la web (LittleFS). Ver el README del firmware.");
  }

  // Inicializar receptor y emisor IR
  IrReceiver.begin(
    IR_RECEIVE_PIN,
    DISABLE_LED_FEEDBACK
  );

  IrSender.begin(IR_SEND_PIN);

  iniciarRedes();

  // Iniciar servidor HTTP
  setupWebServer();

  Serial.println("\n==================================");
  Serial.println("   CONTROL REMOTO IR UNIVERSAL");
  Serial.println("==================================");
  Serial.println("Sistema iniciado correctamente.");

  listSignals();

  Serial.println("Escribi L para consultar los dispositivos.");
}

// ==========================================
// LOOP
// ==========================================

void loop() {

  // Atender solicitudes HTTP
  server.atender();

  cuidarRedes();

  // Procesar comandos Serial
  if (Serial.available()) {
    String command = Serial.readStringUntil('\n');
    processCommand(command);
  }

  // Nadie apretó el control: el aprendizaje termina solo (si no, no dejaría transmitir)
  if (learningMode && millis() - learningStart > LEARNING_TIMEOUT_MS) {
    learningMode = false;
    learningStatus = "timeout";
    learningMessage = "No llegó ninguna señal. Probá de nuevo, más cerca del receptor.";
    Serial.println(learningMessage);
  }

  // Detectar señales infrarrojas
  if (learningMode && IrReceiver.decode()) {

    Serial.println("\n¡Señal infrarroja recibida!");

    Serial.print("Protocolo: ");
    Serial.println(
      getProtocolString(
        IrReceiver.decodedIRData.protocol
      )
    );

    Serial.print("Bits: ");
    Serial.println(
      IrReceiver.decodedIRData.numberOfBits
    );

    saveSignal();
  }
}
