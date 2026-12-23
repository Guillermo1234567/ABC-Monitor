CREATE DATABASE IF NOT EXISTS abc_monitor CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE abc_monitor;

CREATE TABLE usuario (
 idUsuario INT AUTO_INCREMENT PRIMARY KEY,
 nombre VARCHAR(100) NOT NULL,
 correo VARCHAR(150) NOT NULL UNIQUE,
 contrasena VARCHAR(255) NOT NULL,
 rol ENUM('Administrador','Operador') NOT NULL DEFAULT 'Operador',
 estado ENUM('Activo','Inactivo') NOT NULL DEFAULT 'Activo',
 fechaRegistro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE servidor (
 idServidor INT AUTO_INCREMENT PRIMARY KEY,
 idUsuario INT NOT NULL,
 nombreServidor VARCHAR(100) NOT NULL UNIQUE,
 direccionIP VARCHAR(45) NOT NULL UNIQUE,
 tipoServidor VARCHAR(50) NOT NULL,
 sistemaOperativo VARCHAR(80) NOT NULL,
 versionSO VARCHAR(50) NOT NULL,
 ubicacion VARCHAR(150),
 responsable VARCHAR(100),
 entorno ENUM('Produccion','Desarrollo','Pruebas') NOT NULL,
 descripcion TEXT,
 fechaRegistro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 estado ENUM('Activo','Inactivo') NOT NULL DEFAULT 'Activo',
 CONSTRAINT fk_servidor_usuario FOREIGN KEY (idUsuario) REFERENCES usuario(idUsuario) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE base_datos (
 idBaseDatos INT AUTO_INCREMENT PRIMARY KEY,
 idServidor INT NOT NULL,
 nombreBD VARCHAR(100) NOT NULL,
 motorBD VARCHAR(50) NOT NULL,
 version VARCHAR(30) NOT NULL,
 edicion VARCHAR(50),
 fechaInstalacion DATE,
 descripcion TEXT,
 fechaRegistro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 estado ENUM('Activo','Inactivo') NOT NULL DEFAULT 'Activo',
 CONSTRAINT uq_base_datos UNIQUE (idServidor,nombreBD,motorBD),
 CONSTRAINT fk_bd_servidor FOREIGN KEY (idServidor) REFERENCES servidor(idServidor) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE monitoreo_servidor (
 idMonitoreoServidor BIGINT AUTO_INCREMENT PRIMARY KEY,
 idServidor INT NOT NULL,
 fechaRegistro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 cpu DECIMAL(5,2),
 memoriaRAM DECIMAL(5,2),
 almacenamiento DECIMAL(5,2),
 espacioTotalGB DECIMAL(12,2),
 espacioLibreGB DECIMAL(12,2),
 tiempoActividadSegundos BIGINT UNSIGNED,
 disponibilidad ENUM('Disponible','No disponible','Sin verificar') NOT NULL DEFAULT 'Sin verificar',
 estadoServicios JSON,
 CONSTRAINT chk_monitoreo_cpu CHECK (cpu BETWEEN 0 AND 100),
 CONSTRAINT chk_monitoreo_ram CHECK (memoriaRAM BETWEEN 0 AND 100),
 CONSTRAINT chk_monitoreo_almacenamiento CHECK (almacenamiento BETWEEN 0 AND 100),
 CONSTRAINT chk_monitoreo_espacio CHECK (espacioTotalGB >= 0 AND espacioLibreGB >= 0 AND espacioLibreGB <= espacioTotalGB),
 CONSTRAINT fk_monitoreo_servidor FOREIGN KEY (idServidor) REFERENCES servidor(idServidor) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE monitoreo_bd (
 idMonitoreoBD BIGINT AUTO_INCREMENT PRIMARY KEY,
 idBaseDatos INT NOT NULL,
 fechaRegistro DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 tiempoRespuesta DECIMAL(12,2),
 tamanioMB DECIMAL(14,2),
 conexionesActivas INT UNSIGNED,
 conexionesMaximas INT UNSIGNED,
 estadoConexion ENUM('Conectado','Desconectado','Pendiente') NOT NULL DEFAULT 'Pendiente',
 disponibilidad ENUM('Disponible','No disponible','Sin verificar') NOT NULL DEFAULT 'Sin verificar',
 CONSTRAINT chk_bd_respuesta CHECK (tiempoRespuesta >= 0),
 CONSTRAINT chk_bd_tamanio CHECK (tamanioMB >= 0),
 CONSTRAINT fk_monitoreo_bd FOREIGN KEY (idBaseDatos) REFERENCES base_datos(idBaseDatos) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE alerta (
 idAlerta BIGINT AUTO_INCREMENT PRIMARY KEY,
 idMonitoreoServidor BIGINT,
 idMonitoreoBD BIGINT,
 idUsuario INT,
 tipoAlerta VARCHAR(80) NOT NULL,
 descripcion TEXT NOT NULL,
 severidad ENUM('Alta','Media','Baja') NOT NULL,
 estado ENUM('Activa','Atendida') NOT NULL DEFAULT 'Activa',
 fechaAlerta DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 fechaAtencion DATETIME,
 observacion TEXT,
 CONSTRAINT chk_alerta_origen CHECK ((idMonitoreoServidor IS NOT NULL AND idMonitoreoBD IS NULL) OR (idMonitoreoServidor IS NULL AND idMonitoreoBD IS NOT NULL)),
 CONSTRAINT chk_alerta_atencion CHECK ((estado = 'Activa' AND fechaAtencion IS NULL) OR (estado = 'Atendida' AND idUsuario IS NOT NULL AND fechaAtencion IS NOT NULL AND fechaAtencion >= fechaAlerta)),
 CONSTRAINT fk_alerta_monitoreo_servidor FOREIGN KEY (idMonitoreoServidor) REFERENCES monitoreo_servidor(idMonitoreoServidor),
 CONSTRAINT fk_alerta_monitoreo_bd FOREIGN KEY (idMonitoreoBD) REFERENCES monitoreo_bd(idMonitoreoBD),
 CONSTRAINT fk_alerta_usuario FOREIGN KEY (idUsuario) REFERENCES usuario(idUsuario)
);
CREATE TABLE reporte (
 idReporte BIGINT AUTO_INCREMENT PRIMARY KEY,
 idUsuario INT NOT NULL,
 titulo VARCHAR(150) NOT NULL,
 tipoReporte ENUM('Diario','Semanal','Mensual','Personalizado') NOT NULL,
 tipoRecurso ENUM('Todos','Servidor','Base de datos') NOT NULL DEFAULT 'Todos',
 fechaInicio DATE NOT NULL,
 fechaFin DATE NOT NULL,
 fechaGeneracion DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 totalMediciones INT UNSIGNED NOT NULL DEFAULT 0,
 totalRecursos INT UNSIGNED NOT NULL DEFAULT 0,
 totalIncidencias INT UNSIGNED NOT NULL DEFAULT 0,
 disponibilidadPromedio DECIMAL(5,2),
 conclusion TEXT,
 CONSTRAINT chk_reporte_fechas CHECK (fechaFin >= fechaInicio),
 CONSTRAINT chk_reporte_disponibilidad CHECK (disponibilidadPromedio BETWEEN 0 AND 100),
 CONSTRAINT fk_reporte_usuario FOREIGN KEY (idUsuario) REFERENCES usuario(idUsuario) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX idx_monitoreo_servidor_fecha ON monitoreo_servidor(idServidor,fechaRegistro);
CREATE INDEX idx_monitoreo_bd_fecha ON monitoreo_bd(idBaseDatos,fechaRegistro);
CREATE INDEX idx_alerta_estado_severidad ON alerta(estado,severidad);
CREATE INDEX idx_alerta_fecha ON alerta(fechaAlerta);
CREATE INDEX idx_reporte_fecha ON reporte(fechaGeneracion);

CREATE OR REPLACE VIEW vw_estado_servidores AS
SELECT s.idServidor,s.nombreServidor,s.direccionIP,s.sistemaOperativo,s.estado,m.cpu,m.memoriaRAM,m.almacenamiento,m.espacioTotalGB,m.espacioLibreGB,m.tiempoActividadSegundos,COALESCE(m.disponibilidad,'Sin verificar') AS disponibilidad,m.fechaRegistro AS ultimaVerificacion
FROM servidor s LEFT JOIN monitoreo_servidor m ON m.idMonitoreoServidor = (SELECT ms.idMonitoreoServidor FROM monitoreo_servidor ms WHERE ms.idServidor=s.idServidor ORDER BY ms.fechaRegistro DESC,ms.idMonitoreoServidor DESC LIMIT 1);
CREATE OR REPLACE VIEW vw_estado_bases_datos AS
SELECT b.idBaseDatos,b.nombreBD,b.motorBD,b.version,s.nombreServidor,b.estado,m.tiempoRespuesta,m.tamanioMB,m.conexionesActivas,m.conexionesMaximas,COALESCE(m.estadoConexion,'Pendiente') AS estadoConexion,COALESCE(m.disponibilidad,'Sin verificar') AS disponibilidad,m.fechaRegistro AS ultimaVerificacion
FROM base_datos b INNER JOIN servidor s ON b.idServidor=s.idServidor LEFT JOIN monitoreo_bd m ON m.idMonitoreoBD=(SELECT mb.idMonitoreoBD FROM monitoreo_bd mb WHERE mb.idBaseDatos=b.idBaseDatos ORDER BY mb.fechaRegistro DESC,mb.idMonitoreoBD DESC LIMIT 1);
CREATE OR REPLACE VIEW vw_alertas_activas AS
SELECT a.idAlerta,CASE WHEN a.idMonitoreoServidor IS NOT NULL THEN 'Servidor' ELSE 'Base de datos' END AS tipoRecurso,COALESCE(s.nombreServidor,b.nombreBD) AS recurso,a.tipoAlerta,a.descripcion,a.severidad,a.estado,a.fechaAlerta
FROM alerta a LEFT JOIN monitoreo_servidor ms ON a.idMonitoreoServidor=ms.idMonitoreoServidor LEFT JOIN servidor s ON ms.idServidor=s.idServidor LEFT JOIN monitoreo_bd mb ON a.idMonitoreoBD=mb.idMonitoreoBD LEFT JOIN base_datos b ON mb.idBaseDatos=b.idBaseDatos WHERE a.estado='Activa';
CREATE OR REPLACE VIEW vw_resumen_dashboard AS
SELECT (SELECT COUNT(*) FROM servidor) AS totalServidores,
 (SELECT COUNT(*) FROM base_datos) AS totalBasesDatos,
 (SELECT COUNT(*) FROM servidor WHERE estado='Activo') AS servidoresActivos,
 (SELECT COUNT(*) FROM base_datos WHERE estado='Activo') AS basesDatosActivas,
 (SELECT COUNT(*) FROM vw_estado_servidores WHERE disponibilidad='Disponible' AND estado='Activo') AS servidoresDisponibles,
 (SELECT COUNT(*) FROM vw_estado_bases_datos WHERE disponibilidad='Disponible' AND estado='Activo') AS basesDatosDisponibles,
 (SELECT COUNT(*) FROM alerta WHERE estado='Activa') AS alertasActivas,
 (SELECT COUNT(*) FROM alerta WHERE estado='Activa' AND severidad='Alta') AS alertasCriticas;

DELIMITER $$
CREATE FUNCTION fn_calcular_disponibilidad(p_disponibles BIGINT,p_total BIGINT)
RETURNS DECIMAL(5,2) DETERMINISTIC NO SQL
BEGIN
 IF p_total IS NULL OR p_total <= 0 OR p_disponibles IS NULL OR p_disponibles < 0 OR p_disponibles > p_total THEN
  RETURN NULL;
 END IF;
 RETURN ROUND((p_disponibles / p_total)*100,2);
END$$
CREATE PROCEDURE sp_registrar_monitoreo_servidor(IN p_idServidor INT,IN p_cpu DECIMAL(5,2),IN p_memoriaRAM DECIMAL(5,2),IN p_almacenamiento DECIMAL(5,2),IN p_disponibilidad VARCHAR(20))
BEGIN
 IF NOT EXISTS (SELECT 1 FROM servidor WHERE idServidor=p_idServidor AND estado='Activo') THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Servidor inexistente o inactivo';
 END IF;
 IF p_disponibilidad IS NULL OR p_disponibilidad NOT IN ('Disponible','No disponible','Sin verificar') THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Disponibilidad no valida';
 END IF;
 INSERT INTO monitoreo_servidor(idServidor,cpu,memoriaRAM,almacenamiento,disponibilidad) VALUES(p_idServidor,p_cpu,p_memoriaRAM,p_almacenamiento,p_disponibilidad);
END$$
CREATE PROCEDURE sp_registrar_monitoreo_bd(IN p_idBaseDatos INT,IN p_tiempoRespuesta DECIMAL(12,2),IN p_tamanioMB DECIMAL(14,2),IN p_conexionesActivas INT UNSIGNED,IN p_estadoConexion VARCHAR(20),IN p_disponibilidad VARCHAR(20))
BEGIN
 IF NOT EXISTS (SELECT 1 FROM base_datos b INNER JOIN servidor s ON b.idServidor=s.idServidor WHERE b.idBaseDatos=p_idBaseDatos AND b.estado='Activo' AND s.estado='Activo') THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Base de datos o servidor inexistente o inactivo';
 END IF;
 IF p_estadoConexion IS NULL OR p_estadoConexion NOT IN ('Conectado','Desconectado','Pendiente') THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Estado de conexion no valido';
 END IF;
 IF p_disponibilidad IS NULL OR p_disponibilidad NOT IN ('Disponible','No disponible','Sin verificar') THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Disponibilidad no valida';
 END IF;
 INSERT INTO monitoreo_bd(idBaseDatos,tiempoRespuesta,tamanioMB,conexionesActivas,estadoConexion,disponibilidad) VALUES(p_idBaseDatos,p_tiempoRespuesta,p_tamanioMB,p_conexionesActivas,p_estadoConexion,p_disponibilidad);
END$$
CREATE PROCEDURE sp_atender_alerta(IN p_idAlerta BIGINT,IN p_idUsuario INT,IN p_observacion TEXT)
BEGIN
 IF NOT EXISTS (SELECT 1 FROM usuario WHERE idUsuario=p_idUsuario AND estado='Activo') THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Usuario inexistente o inactivo';
 END IF;
 UPDATE alerta SET estado='Atendida',idUsuario=p_idUsuario,fechaAtencion=CURRENT_TIMESTAMP,observacion=p_observacion WHERE idAlerta=p_idAlerta AND estado='Activa';
 IF ROW_COUNT()=0 THEN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Alerta inexistente o atendida';
 END IF;
END$$
DELIMITER ;

START TRANSACTION;
INSERT INTO usuario(nombre,correo,contrasena,rol,estado) VALUES('Administrador ABC','admin@abc.test','CUENTA_DE_PRUEBA_SIN_HASH_VALIDO','Administrador','Inactivo');
SET @idUsuario=LAST_INSERT_ID();
INSERT INTO servidor(idUsuario,nombreServidor,direccionIP,tipoServidor,sistemaOperativo,versionSO,ubicacion,responsable,entorno) VALUES
(@idUsuario,'SRV-WEB-01','192.168.1.10','Web','Ubuntu Server','24.04 LTS','Centro de datos','Personal TI','Produccion'),
(@idUsuario,'SRV-DB-01','192.168.1.20','Base de datos','Windows Server','2022','Centro de datos','Personal TI','Produccion'),
(@idUsuario,'SRV-APP-01','192.168.1.30','Aplicaciones','Ubuntu Server','22.04 LTS','Centro de datos','Personal TI','Desarrollo'),
(@idUsuario,'SRV-BACKUP-01','192.168.1.40','Respaldo','Debian','12','Centro de datos','Personal TI','Produccion');
SET @idServidorBD=(SELECT idServidor FROM servidor WHERE nombreServidor='SRV-DB-01');
SET @idServidorAPP=(SELECT idServidor FROM servidor WHERE nombreServidor='SRV-APP-01');
INSERT INTO base_datos(idServidor,nombreBD,motorBD,version,edicion,fechaInstalacion) VALUES
(@idServidorBD,'BD_VENTAS','MySQL','8.4','Community','2026-01-10'),
(@idServidorBD,'BD_CLIENTES','MySQL','8.4','Community','2026-02-15'),
(@idServidorBD,'BD_INVENTARIO','SQL Server','2022','Standard','2026-03-20'),
(@idServidorAPP,'BD_APLICACIONES','PostgreSQL','16','Community','2026-04-12');
SET @idWeb=(SELECT idServidor FROM servidor WHERE nombreServidor='SRV-WEB-01');
SET @idBackup=(SELECT idServidor FROM servidor WHERE nombreServidor='SRV-BACKUP-01');
CALL sp_registrar_monitoreo_servidor(@idWeb,45.50,62.30,48.20,'Disponible');
CALL sp_registrar_monitoreo_servidor(@idServidorBD,92.40,85.60,72.10,'Disponible');
CALL sp_registrar_monitoreo_servidor(@idServidorAPP,35.20,48.50,55.30,'Disponible');
CALL sp_registrar_monitoreo_servidor(@idBackup,NULL,NULL,NULL,'No disponible');
SET @idVentas=(SELECT idBaseDatos FROM base_datos WHERE nombreBD='BD_VENTAS' AND idServidor=@idServidorBD AND motorBD='MySQL');
SET @idClientes=(SELECT idBaseDatos FROM base_datos WHERE nombreBD='BD_CLIENTES' AND idServidor=@idServidorBD AND motorBD='MySQL');
SET @idInventario=(SELECT idBaseDatos FROM base_datos WHERE nombreBD='BD_INVENTARIO' AND idServidor=@idServidorBD AND motorBD='SQL Server');
SET @idAplicaciones=(SELECT idBaseDatos FROM base_datos WHERE nombreBD='BD_APLICACIONES' AND idServidor=@idServidorAPP AND motorBD='PostgreSQL');
CALL sp_registrar_monitoreo_bd(@idVentas,120,7495.68,36,'Conectado','Disponible');
CALL sp_registrar_monitoreo_bd(@idClientes,85,2450.50,18,'Conectado','Disponible');
CALL sp_registrar_monitoreo_bd(@idInventario,701,5120,42,'Conectado','Disponible');
CALL sp_registrar_monitoreo_bd(@idAplicaciones,NULL,NULL,NULL,'Desconectado','No disponible');
INSERT INTO alerta(idMonitoreoServidor,tipoAlerta,descripcion,severidad)
SELECT idMonitoreoServidor,'CPU elevada','El servidor presenta un consumo elevado de CPU','Alta' FROM monitoreo_servidor WHERE idServidor=@idServidorBD ORDER BY fechaRegistro DESC,idMonitoreoServidor DESC LIMIT 1;
INSERT INTO alerta(idMonitoreoServidor,tipoAlerta,descripcion,severidad)
SELECT idMonitoreoServidor,'Disponibilidad','El servidor de respaldo no responde','Alta' FROM monitoreo_servidor WHERE idServidor=@idBackup ORDER BY fechaRegistro DESC,idMonitoreoServidor DESC LIMIT 1;
INSERT INTO alerta(idMonitoreoBD,tipoAlerta,descripcion,severidad)
SELECT idMonitoreoBD,'Tiempo de respuesta','La base de datos presenta una latencia elevada','Media' FROM monitoreo_bd WHERE idBaseDatos=@idInventario ORDER BY fechaRegistro DESC,idMonitoreoBD DESC LIMIT 1;
INSERT INTO alerta(idMonitoreoBD,tipoAlerta,descripcion,severidad)
SELECT idMonitoreoBD,'Disponibilidad','No se pudo establecer la conexion','Alta' FROM monitoreo_bd WHERE idBaseDatos=@idAplicaciones ORDER BY fechaRegistro DESC,idMonitoreoBD DESC LIMIT 1;
INSERT INTO reporte(idUsuario,titulo,tipoReporte,tipoRecurso,fechaInicio,fechaFin,totalMediciones,totalRecursos,totalIncidencias,disponibilidadPromedio,conclusion)
VALUES(@idUsuario,'Reporte diario de infraestructura','Diario','Todos',CURDATE(),CURDATE(),8,8,4,fn_calcular_disponibilidad(6,8),'Se identificaron incidencias que requieren atencion');
COMMIT;

SHOW FULL TABLES;
SELECT * FROM usuario;
SELECT * FROM servidor;
SELECT * FROM base_datos;
SELECT * FROM monitoreo_servidor;
SELECT * FROM monitoreo_bd;
SELECT * FROM alerta;
SELECT * FROM reporte;
SELECT * FROM vw_estado_servidores;
SELECT * FROM vw_estado_bases_datos;
SELECT * FROM vw_alertas_activas;
SELECT * FROM vw_resumen_dashboard;
SELECT fn_calcular_disponibilidad(95,100) AS Disponibilidad;

START TRANSACTION;
SET @idAlertaPrueba=(SELECT MIN(idAlerta) FROM alerta WHERE estado='Activa');
CALL sp_atender_alerta(@idAlertaPrueba,@idUsuario,'Incidencia revisada por el administrador');
SELECT * FROM alerta;
ROLLBACK;
SELECT * FROM vw_resumen_dashboard;
