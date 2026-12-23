# Reportes de monitoreo

El Administrador y el Operador pueden consultar `GET /api/reportes`, `GET /api/reportes/resumen` y `GET /api/reportes/:id`. La generación con `POST /api/reportes` requiere un JWT de Administrador y una cuenta administradora activa.

Para generar un reporte, enviar `titulo`, `tipoReporte`, `tipoRecurso`, `fechaInicio` y `fechaFin`. Las fechas se expresan en formato AAAA-MM-DD y ambos días se incluyen. Diario abarca un día, Semanal abarca siete días consecutivos, Mensual va desde el primer día del mes hasta la fecha final seleccionada y Personalizado acepta cualquier rango válido. El listado acepta `tipoReporte`, `tipoRecurso`, `busqueda`, `pagina` y `limite`.

Las mediciones se cuentan por fecha de registro y los recursos distintos por tipo e identificador. Las incidencias se cuentan por fecha de detección y por el origen de la alerta. Cada incidencia se cuenta una vez, independientemente de su estado actual. Los promedios técnicos se calculan sobre valores presentes, por medición. La disponibilidad se calcula como disponibles entre disponibles y no disponibles, y devuelve `null` cuando no hay estados válidos.

Las tarjetas del detalle y la conclusión muestran los valores almacenados al generar cada reporte. El desglose por recurso, los promedios técnicos y las alertas detalladas se devuelven en `detalleRecalculado`. Pueden diferir del resumen guardado si posteriormente cambian las mediciones, las alertas o los recursos de origen. El esquema tampoco distingue los registros iniciales de demostración de los registros del monitoreo.
