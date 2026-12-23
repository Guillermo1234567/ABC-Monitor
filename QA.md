# ABC Monitor — ambiente QA

QA usa el proyecto Compose `abc-monitor-qa`, la red `abc-monitor-qa-net` y el volumen `abc-monitor-qa-mysql`. Los servicios se publican solo en IPv4 loopback.

| Servicio | Dirección |
| --- | --- |
| Frontend QA | [127.0.0.1:5502](http://127.0.0.1:5502/) |
| API QA | [127.0.0.1:3001/qa-api/health](http://127.0.0.1:3001/qa-api/health) |
| MySQL QA | `127.0.0.1:3307`, esquema `abc_monitor_qa`, usuario `abc_qa` |

El frontend se transforma durante la construcción para mostrar la etiqueta QA y consumir únicamente la API QA. La política CSP limita a ese backend las conexiones del navegador. QA autoriza en CORS el origen `http://127.0.0.1:5502` y envía `abc_sesion_qa` como cookie HttpOnly, SameSite=Strict y con ruta `/qa-api`. DEV conserva sus orígenes, la cookie `abc_sesion` y la ruta `/api`. Usa `127.0.0.1` en el navegador para entrar en QA.

MySQL inicializa una base nueva a partir de la definición y los datos de demostración del repositorio. Aplica la migración de procedencia a esa base y etiqueta las muestras iniciales como `Demostracion`. Los recolectores etiquetan las mediciones nuevas como `Recolector`. El recolector de servidor observa el entorno Linux del contenedor y la medición de base de datos apunta al servicio MySQL de QA. No se importa ningún respaldo de DEV.

## Inicio y detención

Requisitos: Docker Desktop en modo Linux, Docker Compose y Node.js 24. Comprueba que los puertos 5502, 3001 y 3307 estén libres antes del primer inicio. Desde la raíz:

```powershell
node qa/generar-entorno.cjs
docker compose --env-file .env.qa -f compose.qa.yaml config --quiet
docker compose --env-file .env.qa -f compose.qa.yaml up -d --build --wait --wait-timeout 180
docker compose --env-file .env.qa -f compose.qa.yaml ps
```

El generador crea contraseñas y secreto JWT independientes, y conserva el archivo si ya existe. Las cuentas de prueba son `admin@qa.abc.test` y `operador@qa.abc.test`. Sus contraseñas están en `QA_ADMIN_PASSWORD` y `QA_OPERADOR_PASSWORD` de `.env.qa`. El archivo se excluye de Git y del contexto de construcción; Docker recibe únicamente las variables necesarias en tiempo de ejecución. Conserva ese archivo junto con el volumen. Cambiar sus valores no rota automáticamente las credenciales ya almacenadas.

```powershell
docker compose --env-file .env.qa -f compose.qa.yaml stop
```

Para retirar los contenedores y la red de QA conservando el volumen:

```powershell
docker compose --env-file .env.qa -f compose.qa.yaml down
```

## Pruebas

Con las dependencias del backend instaladas localmente y los tres servicios sanos, ejecuta desde la raíz:

```powershell
node --test qa/integracion.test.cjs
node qa/comprobar-dev.cjs
```

La integración verifica el frontend, CORS, las cookies y su revocación, ambos roles, las 21 rutas de lectura, la procedencia y el aislamiento de MySQL. Dispara dos mediciones reales y escribe solo en QA. La comprobación de DEV es un diagnóstico independiente de solo lectura.

En la puesta en marcha, los tres contenedores QA quedaron sanos y pasaron las cuatro pruebas de integración. El frontend y el backend DEV devolvieron HTTP 200 en el control previo. El control posterior encontró ambos puertos DEV sin servicio (`ECONNREFUSED`); el puerto MySQL de DEV seguía escuchando. La operación de Compose se limitó al proyecto QA.
