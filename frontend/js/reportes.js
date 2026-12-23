
const API_URL = `http://${window.location.hostname}:3000/api`;
const token = sessionStorage.getItem('abc_sesion_activa');
const $ = id => document.getElementById(id);

let usuario;
try {
    usuario = JSON.parse(sessionStorage.getItem('abc_usuario'));
} catch {
    usuario = null;
}
const esAdministrador = usuario?.rol === 'Administrador';
let reporteActual = null;
let graficoRecursos = null;
let consultaListado;
let consultaDetalle;
let buscador;
let pagina = 1;

async function solicitar(ruta, opciones = {}) {
    let respuesta;
    try {
        respuesta = await fetch(API_URL + ruta, {
            credentials: 'include',
            ...opciones,
            headers: {

                ...(opciones.body ? { 'Content-Type': 'application/json' } : {})
            },
            cache: 'no-store'
        });
    } catch (error) {
        if (error.name === 'AbortError') throw error;
        throw new Error('No se pudo conectar con el backend.');
    }

    const datos = await respuesta.json().catch(() => null);
    if (respuesta.status === 401 && !opciones.signal?.aborted) {
        window.finalizarSesion();
        throw new Error('La sesión expiró.');
    }
    if (!respuesta.ok || !datos) {
        throw new Error(datos?.mensaje || `No se pudo completar la operación (HTTP ${respuesta.status}).`);
    }
    return datos;
}

function escaparHTML(valor) {
    const caracteres = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    };

    return String(valor ?? '').replace(
        /[&<>"']/g,
        caracter => caracteres[caracter]
    );
}

function normalizar(valor) {
    return String(valor ?? '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function fechaLocal(fecha) {
    const anio = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');

    return `${anio}-${mes}-${dia}`;
}

function formatearFecha(fecha) {
    if (!fecha) return '—';

    const valor = new Date(
        /^\d{4}-\d{2}-\d{2}$/.test(String(fecha))
            ? `${fecha}T00:00:00`
            : fecha
    );

    if (Number.isNaN(valor.getTime())) {
        return '—';
    }

    return valor.toLocaleDateString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
}

function formatearFechaHora(fecha) {
    if (!fecha) return '—';

    const valor = new Date(fecha);

    if (Number.isNaN(valor.getTime())) {
        return '—';
    }

    return valor.toLocaleString('es-PE');
}

function formatearNumero(valor, unidad = '') {
    if (
        valor === null ||
        valor === undefined ||
        valor === '' ||
        !Number.isFinite(Number(valor))
    ) {
        return '—';
    }

    return `${Number(valor).toFixed(1)}${unidad}`;
}

function formatearCantidad(valor) {
    return String(valor).padStart(2, '0');
}

async function actualizarContadorAlertas() {
    try {
        const resumen = await solicitar('/alertas/resumen');
        $('contadorAlertas').textContent = String(resumen.activas ?? '—');
    } catch {
        $('contadorAlertas').textContent = '—';
    }
}

function configurarPeriodo() {
    const periodo = $('periodoReporte').value;
    const hoy = fechaLocal(new Date());
    const inicio = $('fechaDesde');
    const fin = $('fechaHasta');
    inicio.max = fin.max = hoy;
    if (!fin.value) fin.value = hoy;
    inicio.readOnly = periodo !== 'personalizado';
    if (!inicio.readOnly) return;
    const desde = new Date(`${fin.value}T12:00:00`);
    if (periodo === 'semanal') desde.setDate(desde.getDate() - 6);
    if (periodo === 'mensual') desde.setDate(1);
    inicio.value = fechaLocal(desde);
}

async function cargarListado() {
    clearTimeout(buscador);
    consultaListado?.abort();
    const controlador = new AbortController();
    consultaListado = controlador;
    const { signal } = controlador;
    const filtros = new URLSearchParams({ pagina, limite: 10 });
    Object.entries({
        tipoReporte: $('filtroPeriodo').value,
        tipoRecurso: $('filtroTipoRecurso').value,
        busqueda: $('buscarReporte').value.trim()
    }).forEach(([clave, valor]) => {
        if (valor) filtros.set(clave, valor);
    });

    $('estadoReportes').textContent = 'Cargando reportes…';
    $('reporteAnterior').disabled = $('reporteSiguiente').disabled = true;
    try {
        const { registros, paginacion } = await solicitar(`/reportes?${filtros}`, { signal });
        if (signal.aborted) return;
        pagina = paginacion.pagina;
        $('listaReportes').innerHTML = registros.map(reporte => `
            <tr>
                <td>${escaparHTML(reporte.titulo)}</td>
                <td>${escaparHTML(reporte.tipoReporte)} · ${formatearFecha(reporte.fechaInicio)} — ${formatearFecha(reporte.fechaFin)}</td>
                <td>${escaparHTML(reporte.tipoRecurso)}</td>
                <td>${formatearFechaHora(reporte.fechaGeneracion)}<br><small>${escaparHTML(reporte.usuarioGenerador)}</small></td>
                <td><button type="button" class="boton-accion" data-reporte="${escaparHTML(reporte.idReporte)}"
                            aria-label="Ver reporte"><i class="bi bi-eye"></i></button></td>
            </tr>
        `).join('');
        $('estadoReportes').textContent = registros.length
            ? `${paginacion.total} reportes encontrados.`
            : 'No se encontraron reportes para estos filtros.';
        $('paginaReportes').textContent = `${pagina} de ${Math.max(1, paginacion.totalPaginas)}`;
        $('reporteAnterior').disabled = pagina <= 1;
        $('reporteSiguiente').disabled = pagina >= paginacion.totalPaginas;
    } catch (error) {
        if (!signal.aborted) $('estadoReportes').textContent = error.message;
    }
}

async function cargarResumen() {
    try {
        const resumen = await solicitar('/reportes/resumen');
        $('resumenReportes').textContent = `${resumen.total} guardados · ${resumen.todos} de todos los recursos · ${resumen.servidores} de servidores · ${resumen.basesDatos} de bases de datos`;
    } catch (error) {
        $('resumenReportes').textContent = error.message;
    }
}

function mostrarReporte(reporte) {
    const detalle = reporte.detalleRecalculado;
    reporteActual = {
        ...reporte,
        periodo: reporte.tipoReporte,
        tipo: reporte.tipoRecurso,
        desde: reporte.fechaInicio,
        hasta: reporte.fechaFin,
        recursos: detalle.recursos,
        incidencias: detalle.incidencias,
        promedios: detalle.promedios
    };
    $('resultadoReporte').classList.remove('d-none');
    renderizarReporte();
    $('tituloReporte').scrollIntoView({ block: 'nearest' });
}

async function abrirReporte(id) {
    consultaDetalle?.abort();
    const controlador = new AbortController();
    consultaDetalle = controlador;
    $('estadoDetalle').textContent = 'Cargando detalle…';
    try {
        const reporte = await solicitar(`/reportes/${encodeURIComponent(id)}`, { signal: controlador.signal });
        if (controlador.signal.aborted) return;
        mostrarReporte(reporte);
        $('estadoDetalle').textContent = '';
    } catch (error) {
        if (!controlador.signal.aborted) $('estadoDetalle').textContent = error.message;
    }
}

const tipos = { diario: 'Diario', semanal: 'Semanal', mensual: 'Mensual', personalizado: 'Personalizado' };

async function generarReporte() {
    const boton = $('generarReporte');
    if (!esAdministrador || boton.disabled) return;
    const error = $('errorReporte');
    const datos = {
        titulo: $('nombreReporte').value.trim(),
        tipoReporte: tipos[$('periodoReporte').value],
        tipoRecurso: $('tipoRecurso').value || 'Todos',
        fechaInicio: $('fechaDesde').value,
        fechaFin: $('fechaHasta').value
    };
    error.classList.add('d-none');
    if (!datos.titulo || !datos.fechaInicio || !datos.fechaFin || datos.fechaInicio > datos.fechaFin) {
        error.textContent = 'Ingresa un título y un rango de fechas válido.';
        error.classList.remove('d-none');
        return;
    }
    boton.disabled = true;
    $('estadoDetalle').textContent = 'Generando reporte…';
    try {
        const reporte = await solicitar('/reportes', { method: 'POST', body: JSON.stringify(datos) });
        consultaDetalle?.abort();
        mostrarReporte(reporte);
        $('estadoDetalle').textContent = 'Reporte guardado.';
        pagina = 1;
        await Promise.all([cargarListado(), cargarResumen()]);
    } catch (fallo) {
        $('estadoDetalle').textContent = '';
        error.textContent = fallo.message;
        error.classList.remove('d-none');
    } finally {
        boton.disabled = false;
    }
}

function renderizarReporte() {
    const reporte = reporteActual;

    $('tituloReporte').textContent = reporte.titulo;
    $('autorReporte').textContent = `Generado por: ${reporte.usuarioGenerador}`;

    $('rangoReporte').textContent =
        `${formatearFecha(reporte.desde)} — ${formatearFecha(reporte.hasta)}`;

    $('recursoReporte').textContent =
        `Recursos: ${reporte.tipo || 'Todos los recursos'}`;

    $('fechaGeneracion').textContent =
        formatearFechaHora(reporte.fechaGeneracion);

    $('totalMediciones').textContent =
        formatearCantidad(reporte.totalMediciones);

    $('totalDisponibilidad').textContent =
        formatearNumero(
            reporte.disponibilidadPromedio,
            '%'
        );

    $('totalIncidencias').textContent =
        formatearCantidad(reporte.totalIncidencias);

    $('totalRecursos').textContent =
        formatearCantidad(reporte.totalRecursos);

    $('promedioCPU').textContent =
        formatearNumero(reporte.promedios.cpu, '%');

    $('promedioRAM').textContent =
        formatearNumero(reporte.promedios.ram, '%');

    $('promedioDisco').textContent =
        formatearNumero(reporte.promedios.disco, '%');

    $('promedioRespuesta').textContent =
        formatearNumero(reporte.promedios.respuesta, ' ms');

    $('promedioConexiones').textContent = formatearNumero(reporte.promedios.conexiones);
    renderizarTablaRecursos();
    renderizarIncidencias();
    renderizarGrafico();
    $('conclusionReporte').textContent = reporte.conclusion ?? 'Sin conclusión almacenada.';
}

function obtenerColorDisponibilidad(porcentaje) {
    if (porcentaje === null) {
        return '#d9d9d9';
    }

    if (porcentaje >= 95) {
        return '#00543d';
    }

    if (porcentaje >= 80) {
        return '#d5b748';
    }

    return '#c74b4b';
}

function renderizarTablaRecursos() {
    const recursos = reporteActual.recursos;

    if (!recursos.length) {
        $('tablaReporte').innerHTML = `
            <tr>

                <td colspan="8" class="tabla-vacia">

                    <i class="bi bi-file-earmark-bar-graph"></i>

                    No existen mediciones para el periodo seleccionado.

                </td>

            </tr>
        `;
    } else {
        $('tablaReporte').innerHTML =
            recursos.map(recurso => `
                <tr>

                    <td>

                        <div class="servidor-celda">

                            <div class="servidor-icono">

                                <i class="bi ${
                                    recurso.tipo === 'Servidor'
                                        ? 'bi-hdd-network'
                                        : 'bi-database'
                                }"></i>

                            </div>

                            <div>

                                <p class="servidor-nombre">
                                    ${escaparHTML(recurso.nombre)}
                                </p>

                                <span class="servidor-tipo">
                                    ${escaparHTML(recurso.tipo)}
                                </span>

                            </div>

                        </div>

                    </td>

                    <td>${escaparHTML(recurso.total)}</td>

                    <td>${escaparHTML(recurso.disponibles)}</td>

                    <td>${escaparHTML(recurso.noDisponibles)}</td>

                    <td>${formatearNumero(recurso.cpu, '%')}</td>

                    <td>${formatearNumero(recurso.ram, '%')}</td>

                    <td>${formatearNumero(recurso.respuesta, ' ms')}</td>

                    <td>

                        <div class="disponibilidad-reporte">

                            <div class="barra-disponibilidad">

                                <span style="
                                    width: ${Number(recurso.porcentaje) || 0}%;
                                    background: ${obtenerColorDisponibilidad(recurso.porcentaje)};
                                "></span>

                            </div>

                            <small>
                                ${formatearNumero(recurso.porcentaje, '%')}
                            </small>

                        </div>

                    </td>

                </tr>
            `).join('');
    }

    $('cantidadRecursos').textContent =
        `${recursos.length} recursos analizados`;
}

function renderizarIncidencias() {
    const incidencias = reporteActual.incidencias;

    const altas = incidencias.filter(
        alerta => normalizar(alerta.severidad) === 'alta'
    ).length;

    const medias = incidencias.filter(
        alerta => normalizar(alerta.severidad) === 'media'
    ).length;

    const bajas = incidencias.filter(
        alerta => normalizar(alerta.severidad) === 'baja'
    ).length;

    $('incidenciasAltas').textContent =
        formatearCantidad(altas);

    $('incidenciasMedias').textContent =
        formatearCantidad(medias);

    $('incidenciasBajas').textContent =
        formatearCantidad(bajas);

    if (!incidencias.length) {
        $('tablaIncidencias').innerHTML = `
            <tr>

                <td colspan="5" class="tabla-vacia">

                    <i class="bi bi-check-circle"></i>

                    No se encontraron incidencias durante el periodo.

                </td>

            </tr>
        `;

        return;
    }

    $('tablaIncidencias').innerHTML =
        incidencias.map(alerta => {
            const severidad = normalizar(alerta.severidad);

            const clase = ['alta', 'media', 'baja'].includes(severidad)
                ? severidad
                : 'desconocida';

            return `
                <tr>

                    <td>
                        ${escaparHTML(alerta.nombreRecurso)}
                    </td>

                    <td>
                        ${escaparHTML(alerta.tipoAlerta)}
                    </td>

                    <td>
                        ${formatearFechaHora(alerta.fechaAlerta)}
                    </td>

                    <td>

                        <span class="severidad-reporte severidad-${clase}">
                            ${escaparHTML(alerta.severidad || 'Sin especificar')}
                        </span>

                    </td>

                    <td>
                        ${escaparHTML(alerta.estado || 'Sin especificar')}
                    </td>

                </tr>
            `;
        }).join('');
}

function renderizarGrafico() {
    if (typeof Chart === 'undefined') {
        return;
    }

    const recursos = reporteActual.recursos;

    $('contenedorGrafico').style.height =
        `${Math.max(310, recursos.length * 35 + 55)}px`;

    if (graficoRecursos) {
        graficoRecursos.destroy();
    }

    Chart.defaults.font.family = 'Inter, sans-serif';
    Chart.defaults.font.size = 11;
    Chart.defaults.color = '#777';

    graficoRecursos = new Chart(
        $('graficoRecursos'),
        {
            type: 'bar',
            data: {
                labels: recursos.map(
                    recurso => recurso.nombre
                ),
                datasets: [
                    {
                        label: 'Disponibilidad',
                        data: recursos.map(
                            recurso => recurso.porcentaje
                        ),
                        backgroundColor: recursos.map(
                            recurso => obtenerColorDisponibilidad(
                                recurso.porcentaje
                            )
                        ),
                        borderRadius: 5,
                        maxBarThickness: 20
                    }
                ]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                plugins: {
                    legend: {
                        display: false
                    },
                    tooltip: {
                        callbacks: {
                            label: contexto =>
                                `Disponibilidad: ${formatearNumero(
                                    contexto.parsed.x,
                                    '%'
                                )}`
                        }
                    }
                },
                scales: {
                    x: {
                        min: 0,
                        max: 100,
                        ticks: {
                            callback: valor => `${valor}%`
                        },
                        grid: {
                            color: '#eeeeee'
                        }
                    },
                    y: {
                        grid: {
                            display: false
                        }
                    }
                }
            }
        }
    );
}

function escaparCSV(valor) {
    if (valor === null || valor === undefined) {
        return '""';
    }

    let texto = String(valor);

    if (
        typeof valor === 'string' &&
        /^[\s]*[=+\-@\t\r]/.test(texto)
    ) {
        texto = "'" + texto;
    }

    return `"${texto.replace(/"/g, '""')}"`;
}

function exportarCSV() {
    if (!reporteActual) return;

    const reporte = reporteActual;

    const filas = [
        ['EMPRESA ABC - REPORTE DE MONITOREO'],
        ['Periodo', reporte.periodo],
        ['Fecha inicial', reporte.desde],
        ['Fecha final', reporte.hasta],
        ['Tipo de recurso', reporte.tipo || 'Todos'],
        ['Fecha de generacion', formatearFechaHora(reporte.fechaGeneracion)],
        ['Procedencia', 'Puede incluir registros de demostración'],
        ['Detalle', 'Promedios, recursos e incidencias recalculados'],
        [],
        ['INDICADORES GENERALES'],
        ['Total de mediciones', reporte.totalMediciones],
        ['Disponibilidad (%)', reporte.disponibilidadPromedio ?? ''],
        ['Recursos analizados', reporte.totalRecursos],
        ['Total de incidencias', reporte.totalIncidencias],
        [],
        ['RESUMEN POR RECURSO'],
        [
            'Recurso',
            'Tipo',
            'Mediciones',
            'Disponibles',
            'No disponibles',
            'Sin verificar',
            'CPU promedio (%)',
            'RAM promedio (%)',
            'Almacenamiento promedio (%)',
            'Respuesta promedio (ms)',
            'Conexiones activas promedio',
            'Disponibilidad (%)'
        ],
        ...reporte.recursos.map(recurso => [
            recurso.nombre,
            recurso.tipo,
            recurso.total,
            recurso.disponibles,
            recurso.noDisponibles,
            recurso.sinVerificar,
            recurso.cpu?.toFixed(1) ?? '',
            recurso.ram?.toFixed(1) ?? '',
            recurso.disco?.toFixed(1) ?? '',
            recurso.respuesta?.toFixed(1) ?? '',
            recurso.conexiones?.toFixed(1) ?? '',
            recurso.porcentaje?.toFixed(1) ?? ''
        ]),
        [],
        ['INCIDENCIAS'],
        [
            'Recurso',
            'Tipo de alerta',
            'Fecha',
            'Severidad',
            'Estado actual',
            'Mensaje'
        ],
        ...reporte.incidencias.map(alerta => [
            alerta.nombreRecurso,
            alerta.tipoAlerta,
            formatearFechaHora(alerta.fechaAlerta),
            alerta.severidad,
            alerta.estado,
            alerta.descripcion
        ]),
        [],
        ['CONCLUSION'],
        [$('conclusionReporte').textContent]
    ];

    const contenido = filas.map(
        fila => fila.map(escaparCSV).join(';')
    ).join('\r\n');

    const archivo = new Blob(
        ['\uFEFF', contenido],
        {
            type: 'text/csv;charset=utf-8;'
        }
    );

    const url = URL.createObjectURL(archivo);

    const enlace = document.createElement('a');

    enlace.href = url;

    enlace.download =
        `ABC_Reporte_${reporte.periodo}_${reporte.desde}_${reporte.hasta}.csv`;

    document.body.appendChild(enlace);

    enlace.click();

    enlace.remove();

    setTimeout(
        () => URL.revokeObjectURL(url),
        1000
    );
}

$('periodoReporte').addEventListener(
    'change',
    configurarPeriodo
);

$('fechaHasta').addEventListener('change', configurarPeriodo);

$('buscarReporte').addEventListener('input', () => {
    pagina = 1;
    consultaListado?.abort();
    $('reporteAnterior').disabled = $('reporteSiguiente').disabled = true;
    clearTimeout(buscador);
    buscador = setTimeout(cargarListado, 300);
});

['filtroPeriodo', 'filtroTipoRecurso'].forEach(id => {
    $(id).addEventListener('change', () => {
        pagina = 1;
        cargarListado();
    });
});

$('reporteAnterior').addEventListener('click', () => {
    pagina--;
    cargarListado();
});

$('reporteSiguiente').addEventListener('click', () => {
    pagina++;
    cargarListado();
});

$('listaReportes').addEventListener('click', event => {
    const boton = event.target.closest('button[data-reporte]');
    if (boton) abrirReporte(boton.dataset.reporte);
});

$('formReporte').addEventListener('submit', event => {
    event.preventDefault();
    generarReporte();
});

$('exportarCSV').addEventListener(
    'click',
    exportarCSV
);

$('imprimirReporte').addEventListener('click', () => {
    if (reporteActual) {
        window.print();
    }
});

window.addEventListener('beforeprint', () => {
    if (graficoRecursos) {
        graficoRecursos.resize();
    }
});

window.addEventListener('afterprint', () => {
    if (graficoRecursos) {
        graficoRecursos.resize();
    }
});

function cerrarMenu() {
    $('sidebar').classList.remove('abierto');

    $('sidebarOverlay').classList.remove('visible');

    $('botonMenu').setAttribute(
        'aria-expanded',
        'false'
    );
}

$('botonMenu').addEventListener('click', () => {
    const abierto = $('sidebar')
        .classList.toggle('abierto');

    $('sidebarOverlay').classList.toggle(
        'visible',
        abierto
    );

    $('botonMenu').setAttribute(
        'aria-expanded',
        String(abierto)
    );
});

$('sidebarOverlay').addEventListener(
    'click',
    cerrarMenu
);

document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
        cerrarMenu();
    }
});

window.addEventListener(
    'focus',
    actualizarContadorAlertas
);

if (token) {
    if (esAdministrador) {
        $('configuracionReporte').classList.remove('d-none');
        configurarPeriodo();
    }
    cargarListado();
    cargarResumen();
    actualizarContadorAlertas();
}
