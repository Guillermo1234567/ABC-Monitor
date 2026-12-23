# Historial de monitoreo

`GET /api/historial` devuelve la página de mediciones y `GET /api/historial/resumen` devuelve los totales, la actividad y el catálogo de recursos. Ambos requieren un JWT de Administrador u Operador.

Los filtros comunes son `tipoRecurso` (`Servidor` o `Base de datos`), `idRecurso` (requiere el tipo), `disponibilidad`, `busqueda` (nombre del recurso), `fechaDesde` y `fechaHasta` (días inclusivos en formato AAAA-MM-DD, interpretados según las fechas almacenadas). El listado acepta `pagina` y `limite` (10 por defecto, máximo 100). Los indicadores cuentan todas las filas filtradas, y el gráfico de actividad muestra los últimos 12 intervalos de cinco minutos, incluido el actual.

La disponibilidad porcentual divide las filas con estado almacenado `Disponible` entre las filas con estado `Disponible` o `No disponible`. Devuelve `null` si el denominador es cero.

El script de instalación agrega mediciones de demostración a las mismas tablas que usa el monitoreo. El esquema actual no conserva la procedencia por fila. Por ello, el estado almacenado no certifica que el registro corresponda a una medición real, y tanto la lista como los indicadores pueden incluir filas de demostración.
