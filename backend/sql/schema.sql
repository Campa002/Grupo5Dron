-- ============================================================
-- Grupo 5: Control de Sistemas y Dron
-- EEST N° 1 de Vicente López "Eduardo Ader" — 7° 2°
-- Esquema de base de datos — MySQL / MariaDB
-- Solo lo que usa backend/api/dron-perfiles.php (hoy la app no lo llama). Las tablas del aula están en
-- posibles-implementaciones/aula-version-servidor/backend/sql/schema.sql.
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ------------------------------------------------------------
-- 1. USUARIOS
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `usuarios`;
CREATE TABLE `usuarios` (
    `id`              INT UNSIGNED    NOT NULL AUTO_INCREMENT,
    `nombre`          VARCHAR(100)    NOT NULL,
    `email`           VARCHAR(150)    NOT NULL,
    `password_hash`   VARCHAR(255)    NOT NULL,
    `rol`             ENUM('admin','docente','usuario') NOT NULL DEFAULT 'usuario',
    `activo`          TINYINT(1)      NOT NULL DEFAULT 1,
    `debe_cambiar_password` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 si debe cambiar clave al primer ingreso',
    `intentos_login`  INT UNSIGNED    NOT NULL DEFAULT 0,
    `bloqueado_hasta` DATETIME        NULL DEFAULT NULL,
    `creado_en`       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `actualizado_en`  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`),
    UNIQUE KEY `uk_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ------------------------------------------------------------
-- 2. PERFILES DE DRON
-- ------------------------------------------------------------
DROP TABLE IF EXISTS `perfiles_dron`;
CREATE TABLE `perfiles_dron` (
    `id`              INT UNSIGNED    NOT NULL AUTO_INCREMENT,
    `nombre`          VARCHAR(100)    NOT NULL,
    `tipo_adaptador`  ENUM('tello', 'simulador') NOT NULL DEFAULT 'tello' COMMENT 'tello, simulador',
    `ip`              VARCHAR(45)     NOT NULL DEFAULT '192.168.10.1',
    `puerto_comando`  INT UNSIGNED    NOT NULL DEFAULT 8889,
    `puerto_video`    INT UNSIGNED    NULL DEFAULT 11111,
    `protocolo`       VARCHAR(10)     NOT NULL DEFAULT 'UDP' COMMENT 'UDP, TCP, HTTP',
    `url_video`       VARCHAR(255)    NULL,
    `formato_video`   VARCHAR(20)     NULL DEFAULT 'MJPEG' COMMENT 'MJPEG, H264, RTSP',
    `plantilla_comandos` JSON         NULL COMMENT 'Mapeo de acciones a comandos específicos',
    `configuracion`   JSON            NULL COMMENT 'Opciones adicionales',
    `activo`          TINYINT(1)      NOT NULL DEFAULT 1,
    `creado_en`       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;

-- ============================================================
-- DATOS DE EJEMPLO (SEED)
-- ============================================================

-- Usuarios iniciales de ejemplo (contraseña temporal de todos: password)
-- El hash corresponde a 'password'. La app obliga a cambiarla en el primer inicio de sesión.
-- AVISO: ADVERTENCIA DE SEGURIDAD: Todos los usuarios iniciales tienen
-- `debe_cambiar_password` = 1 para forzar el cambio de clave en el primer
-- inicio de sesión. Cambiá estas credenciales inmediatamente antes de
-- desplegar el sistema en un entorno de producción o aula real.
INSERT INTO `usuarios` (`nombre`, `email`, `password_hash`, `rol`, `debe_cambiar_password`) VALUES
('Administrador', 'admin@grupo5dron.local', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'admin', 1),
('Profesor Piris', 'piris@grupo5dron.local', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'docente', 1),
('Demian Barreto', 'demian@grupo5dron.local', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'usuario', 1),
('Luciano Campanelli', 'luciano@grupo5dron.local', '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'usuario', 1);

-- Perfiles de dron (Exclusivo: tello | simulador)
INSERT INTO `perfiles_dron` (`nombre`, `tipo_adaptador`, `ip`, `puerto_comando`, `puerto_video`, `protocolo`, `url_video`, `formato_video`, `plantilla_comandos`) VALUES
('DJI Tello (referencia)', 'tello', '192.168.10.1', 8889, 11111, 'UDP', NULL, 'H264',
 '{"conectar":"command","despegar":"takeoff","aterrizar":"land","emergencia":"emergency","arriba":"up {dist}","abajo":"down {dist}","izquierda":"left {dist}","derecha":"right {dist}","adelante":"forward {dist}","atras":"back {dist}","rotar_izq":"ccw {deg}","rotar_der":"cw {deg}","velocidad":"speed {vel}","bateria":"battery?","estado":"state?"}'),
('Simulador de prueba', 'simulador', '127.0.0.1', 0, 0, 'UDP', NULL, NULL, NULL);
