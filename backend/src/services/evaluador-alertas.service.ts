import { createHash } from "node:crypto";
import { MetricasBaseDatos } from "../models/monitoreo-bd.model";
import { MetricasServidor } from "../models/monitoreo-servidor.model";
import {
    IncidenciaEvaluada,
    SeveridadAlerta,
    TipoRecursoAlerta
} from "../models/alerta.model";

interface ParUmbrales {
    media: number;
    alta: number;
}

function numeroEntorno(
    nombre: string,
    predeterminado: number,
    maximo?: number
) {
    const valor = Number(process.env[nombre]);

    if (
        !Number.isFinite(valor) ||
        valor < 0 ||
        (maximo != null && valor > maximo)
    ) {
        return predeterminado;
    }

    return valor;
}

function umbrales(
    prefijo: string,
    mediaPredeterminada: number,
    altaPredeterminada: number,
    maximo?: number
): ParUmbrales {
    const media = numeroEntorno(
        `${prefijo}_MEDIA`,
        mediaPredeterminada,
        maximo
    );
    const alta = numeroEntorno(
        `${prefijo}_ALTA`,
        altaPredeterminada,
        maximo
    );

    if (alta < media) {
        return {
            media: mediaPredeterminada,
            alta: altaPredeterminada
        };
    }

    return { media, alta };
}

function clasificar(valor: number, limites: ParUmbrales) {
    if (!Number.isFinite(valor)) return null;
    if (valor >= limites.alta) return "Alta" as const;
    if (valor >= limites.media) return "Media" as const;
    return null;
}

function incidenciaPorPorcentaje(
    tipoAlerta: string,
    etiqueta: string,
    valor: number | null,
    limites: ParUmbrales
) {
    if (valor == null) return null;
    const severidad = clasificar(Number(valor), limites);

    if (!severidad) return null;

    return {
        tipoAlerta,
        descripcion: `${etiqueta}: ${Number(valor).toFixed(2)}%`,
        severidad
    } satisfies IncidenciaEvaluada;
}

export function evaluarIndicadoresServidor(
    metricas: MetricasServidor
): IncidenciaEvaluada[] {
    if (metricas.disponibilidad === "No disponible") {
        return [{
            tipoAlerta: "Disponibilidad",
            descripcion: "El servidor no está disponible para monitoreo",
            severidad: "Alta"
        }];
    }

    if (metricas.disponibilidad !== "Disponible") return [];

    const evaluadas = [
        incidenciaPorPorcentaje(
            "CPU elevada",
            "Utilización de CPU",
            metricas.cpu,
            umbrales("ALERT_CPU", 75, 90, 100)
        ),
        incidenciaPorPorcentaje(
            "Memoria RAM elevada",
            "Utilización de memoria RAM",
            metricas.memoriaRAM,
            umbrales("ALERT_RAM", 80, 95, 100)
        ),
        incidenciaPorPorcentaje(
            "Almacenamiento elevado",
            "Utilización de almacenamiento",
            metricas.almacenamiento,
            umbrales("ALERT_STORAGE", 80, 95, 100)
        )
    ];

    const incidencias: IncidenciaEvaluada[] = [];

    for (const incidencia of evaluadas) {
        if (incidencia) incidencias.push(incidencia);
    }

    return incidencias;
}

export function evaluarIndicadoresBaseDatos(
    metricas: MetricasBaseDatos
): IncidenciaEvaluada[] {
    if (metricas.disponibilidad === "No disponible") {
        return [{
            tipoAlerta: "Disponibilidad",
            descripcion: "No se pudo establecer conexión con la instancia MySQL",
            severidad: "Alta"
        }];
    }

    if (metricas.disponibilidad !== "Disponible") return [];

    const incidencias: IncidenciaEvaluada[] = [];

    if (metricas.tiempoRespuesta != null) {
        const valor = Number(metricas.tiempoRespuesta);
        const severidad = clasificar(
            valor,
            umbrales("ALERT_DB_RESPONSE_MS", 200, 500)
        );

        if (severidad) {
            incidencias.push({
                tipoAlerta: "Tiempo de respuesta MySQL",
                descripcion: `Tiempo de respuesta de SELECT 1: ${valor.toFixed(2)} ms`,
                severidad
            });
        }
    }

    if (
        metricas.conexionesActivas != null &&
        metricas.conexionesMaximas != null &&
        Number(metricas.conexionesMaximas) > 0
    ) {
        const porcentaje = (
            Number(metricas.conexionesActivas) /
            Number(metricas.conexionesMaximas)
        ) * 100;
        const severidad = clasificar(
            porcentaje,
            umbrales("ALERT_DB_CONNECTIONS", 80, 95, 100)
        );

        if (severidad) {
            incidencias.push({
                tipoAlerta: "Conexiones MySQL",
                descripcion: `Conexiones abiertas de la instancia MySQL: ${Number(metricas.conexionesActivas)} de ${Number(metricas.conexionesMaximas)} (${porcentaje.toFixed(2)}%)`,
                severidad
            });
        }
    }

    return incidencias;
}

export function resolverAccionAlerta(
    severidadExistente: SeveridadAlerta | null,
    severidadNueva: SeveridadAlerta
) {
    if (!severidadExistente) return "Crear" as const;

    const rango: Record<SeveridadAlerta, number> = {
        Baja: 1,
        Media: 2,
        Alta: 3
    };

    return rango[severidadNueva] >= rango[severidadExistente]
        ? "Actualizar" as const
        : "Conservar" as const;
}

export function crearClaveAlerta(
    tipoRecurso: TipoRecursoAlerta,
    idRecurso: number,
    tipoAlerta: string
) {
    const hash = createHash("sha256")
        .update(`${tipoRecurso}:${idRecurso}:${tipoAlerta}`)
        .digest("hex")
        .slice(0, 40);

    return `abc_alerta_${hash}`;
}
