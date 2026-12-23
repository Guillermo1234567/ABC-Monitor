# Configuración de alertas automáticas

Los umbrales se configuran en el archivo `.env` local tomando como referencia las variables incluidas en `.env.example`.

| Variable | Unidad | Valor inicial |
| --- | --- | ---: |
| `ALERT_CPU_MEDIA` | Porcentaje | 75 |
| `ALERT_CPU_ALTA` | Porcentaje | 90 |
| `ALERT_RAM_MEDIA` | Porcentaje | 80 |
| `ALERT_RAM_ALTA` | Porcentaje | 95 |
| `ALERT_STORAGE_MEDIA` | Porcentaje | 80 |
| `ALERT_STORAGE_ALTA` | Porcentaje | 95 |
| `ALERT_DB_RESPONSE_MS_MEDIA` | Milisegundos | 200 |
| `ALERT_DB_RESPONSE_MS_ALTA` | Milisegundos | 500 |
| `ALERT_DB_CONNECTIONS_MEDIA` | Porcentaje | 80 |
| `ALERT_DB_CONNECTIONS_ALTA` | Porcentaje | 95 |

El valor de severidad Alta debe ser mayor o igual al de severidad Media. Los porcentajes admitidos están entre 0 y 100. Si un valor es inválido o el par de umbrales está invertido, el backend utiliza los valores iniciales.

Después de cambiar un umbral se debe reiniciar el backend. La indisponibilidad comprobada siempre genera severidad Alta y no se configura mediante una variable.
