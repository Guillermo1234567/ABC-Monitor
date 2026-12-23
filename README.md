# ABC Monitor v1.0.0

Sistema web académico de monitoreo de servidores y bases de datos. Incluye inventario, recolección local, alertas, historial, reportes y dashboard.

## Requisitos en Windows

- Node.js 24 y npm.
- MySQL Server y cliente `mysql.exe` para DEV. Se verificó MySQL 9.7 para DEV y MySQL 8.4 en QA.
- PowerShell 7 y Python 3 con el lanzador `py` para servir el frontend DEV.
- Docker Desktop en modo Linux con Docker Compose para QA.

Desde la raíz del proyecto:

```powershell
npm --prefix backend ci
npm --prefix backend run build
```

## Instalación limpia de DEV

Estos pasos se usan en una instalación nueva. Salta la creación del esquema y de cuentas si ya existe un ambiente DEV configurado.

1. Ejecuta el instalador con una cuenta MySQL autorizada para crear esquemas. Solicita su contraseña por consola. Carga `database/abc_monitor.sql` y aplica en orden todas las migraciones numeradas en `database/migrations/`, incluida la de procedencia. Rechaza un esquema `abc_monitor` ya existente.

   ```powershell
   .\database\instalar-dev.ps1 -Usuario root
   ```

   Si el cliente no está en `PATH`, indica su ubicación con el parámetro `-Cliente`.

2. Desde una sesión administrativa de MySQL, crea una cuenta dedicada a la aplicación. Guarda de forma privada la contraseña generada por MySQL.

   ```sql
   CREATE USER 'abc_dev'@'localhost' IDENTIFIED BY RANDOM PASSWORD;
   GRANT SELECT, INSERT, UPDATE ON abc_monitor.* TO 'abc_dev'@'localhost';
   ```

3. Crea `backend/.env` a partir de `backend/.env.example` y completa `DB_USER`, `DB_PASSWORD` y un `JWT_SECRET` aleatorio e independiente. Mantén `DB_NAME=abc_monitor` y `DB_PORT=3306` para DEV. El prefijo de la API es `/api`.

4. La cuenta de demostración del SQL está inactiva. Crea un administrador nuevo. El script solicita la clave de aplicación a través de la entrada estándar y no sobrescribe cuentas existentes. Ejecuta este bloque desde la raíz:

   ```powershell
   Push-Location backend
   $claveDev = Read-Host 'Contraseña nueva del administrador DEV' -AsSecureString
   $punteroDev = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($claveDev)
   try {
       [Runtime.InteropServices.Marshal]::PtrToStringBSTR($punteroDev) |
           node scripts/crear-admin-dev.cjs admin-dev@example.test
   } finally {
       [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($punteroDev)
       Pop-Location
   }
   ```

5. Inicia el backend y el frontend en terminales distintas.

   ```powershell
   Set-Location backend
   npm start
   ```

   ```powershell
   Set-Location frontend
   py -3 -m http.server 5501 --bind 127.0.0.1
   ```

   Abre el [frontend DEV](http://127.0.0.1:5501/) y comprueba la [salud de la API DEV](http://127.0.0.1:3000/api/health). Usa `127.0.0.1` para mantener el origen permitido.

6. Para habilitar los recolectores en una instalación nueva, registra en el inventario el servidor local y, asociado a él, un recurso MySQL con el nombre exacto `abc_monitor`. Anota sus identificadores y asigna `MONITOR_LOCAL_SERVER_ID` y `MONITOR_LOCAL_DB_ID` en `backend/.env`. Reinicia ese backend para cargar la configuración. Las muestras nuevas quedan marcadas como `Recolector`; las anteriores sin marca conservan origen desconocido.

## Ambiente QA

Los comandos se ejecutan desde la raíz. El generador crea credenciales propias en `.env.qa`. MySQL inicializa `abc_monitor_qa` con datos de prueba, aplica la migración de procedencia y usa una red y un volumen propios.

```powershell
node qa/generar-entorno.cjs
docker compose --env-file .env.qa -f compose.qa.yaml up -d --build --wait
docker compose --env-file .env.qa -f compose.qa.yaml ps
```

| Servicio | DEV | QA |
| --- | --- | --- |
| Frontend | [5501](http://127.0.0.1:5501/) | [5502](http://127.0.0.1:5502/) |
| API | [3000/api](http://127.0.0.1:3000/api/health) | [3001/qa-api](http://127.0.0.1:3001/qa-api/health) |
| MySQL | `127.0.0.1:3306`, `abc_monitor` | `127.0.0.1:3307`, `abc_monitor_qa` |

Las cuentas QA son `admin@qa.abc.test` y `operador@qa.abc.test`. Consulta únicamente sus contraseñas de aplicación en tu terminal local:

```powershell
Select-String -LiteralPath .env.qa -Pattern '^QA_(ADMIN|OPERADOR)_PASSWORD='
```

Para detener solo QA y conservar su volumen: `docker compose --env-file .env.qa -f compose.qa.yaml stop`. Más detalles en [QA.md](QA.md).

## Variables de entorno

| Variables DEV | Uso |
| --- | --- |
| `APP_ENV`, `HOST`, `PORT` | Modo DEV y dirección del servidor HTTP. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Conexión local MySQL. La contraseña se guarda solo en el archivo privado. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Secreto independiente para JWT y duración de la sesión. |
| `MONITOR_LOCAL_SERVER_ID`, `MONITOR_LOCAL_DB_ID` | Identificadores de los recursos locales inventariados. Si faltan, el recolector correspondiente no toma mediciones. |
| `MONITOR_INTERVAL_MS`, `MONITOR_DB_INTERVAL_MS`, `MONITOR_DB_TIMEOUT_MS` | Intervalos de muestreo y tiempo límite de MySQL, en milisegundos. |
| `MONITOR_SERVICES`, `MONITOR_STORAGE_MOUNTS` | Listas opcionales, separadas por comas, de servicios y montajes. |
| `ALERT_CPU_*`, `ALERT_RAM_*`, `ALERT_STORAGE_*`, `ALERT_DB_RESPONSE_MS_*`, `ALERT_DB_CONNECTIONS_*` | Pares de umbrales con sufijos `MEDIA` y `ALTA`. Consulta [ALERTAS.md](backend/ALERTAS.md). |

`.env.qa.example` documenta las claves privadas de QA. `QA_MYSQL_ROOT_PASSWORD` inicializa la administración del contenedor y `QA_MYSQL_PASSWORD` corresponde al usuario de la aplicación. `QA_JWT_SECRET` separa las sesiones de DEV. `QA_ADMIN_PASSWORD` y `QA_OPERADOR_PASSWORD` son para las cuentas de prueba de la aplicación.

## Pruebas y respaldo

```powershell
npm --prefix backend run build
Push-Location backend
node --test tests/auditoria.test.cjs
node --test tests/auditoria-mysql.test.cjs
Pop-Location
node qa/comprobar-dev.cjs
node --test qa/integracion.test.cjs
```

La suite MySQL de DEV es de solo lectura y requiere un esquema migrado. La prueba de QA registra mediciones reales únicamente en QA. Los resultados están en [PRUEBAS.md](PRUEBAS.md).

El respaldo privado se verifica por restauración en una instancia temporal aislada. Desde `backend`, ejecuta `node tests/migracion-procedencia.cjs backup` con una cuenta MySQL autorizada para respaldar tablas y rutinas. El script detecta MySQL en `PATH` o en la ubicación estándar de Windows, o admite `MYSQL_BIN_DIR`. Guarda el SQL y la evidencia fuera del proyecto; conserva ambos con acceso restringido.
