
const API_URL = `http://${window.location.hostname}:3000/api`;
const token = sessionStorage.getItem('abc_sesion_activa');

const REGISTROS_POR_PAGINA = 10;

const $ = id => document.getElementById(id);

const modalHistorial = new bootstrap.Modal(
    $('modalHistorial')
);

let historial = [];
let paginacion = { pagina: 1, total: 0, totalPaginas: 0 };
let consultaActual;
let temporizadorBusqueda;
let sesionExpirada = false;
let paginaActual = 1;
let catalogoRecursos = [];

let graficoActividad = null;
let graficoDisponibilidad = null;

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

function formatearFecha(fecha) {
    const valor = new Date(fecha);

    if (!fecha || Number.isNaN(valor.getTime())) {
        return '—';
    }

    return valor.toLocaleDateString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
}

function formatearHora(fecha) {
    const valor = new Date(fecha);

    if (!fecha || Number.isNaN(valor.getTime())) {
        return '—';
    }

    return valor.toLocaleTimeString('es-PE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

function formatearFechaCompleta(fecha) {
    if (!fecha) return '—';

    return `${formatearFecha(fecha)} ${formatearHora(fecha)}`;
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

    return `${Number(valor).toLocaleString('es-PE', {
        maximumFractionDigits: 2
    })}${unidad}`;
}

function formatearTamanio(valor) {
    if (
        valor === null ||
        valor === undefined ||
        valor === '' ||
        !Number.isFinite(Number(valor))
    ) {
        return '—';
    }

    const numero = Number(valor);

    if (numero >= 1024) {
        return formatearNumero(numero / 1024, ' GB');
    }

    return formatearNumero(numero, ' MB');
}

function obtenerDisponibilidad(registro) {
    return ['Disponible', 'No disponible', 'Sin verificar'].includes(registro.disponibilidad)
        ? registro.disponibilidad
        : 'Sin verificar';
}

function claseDisponibilidad(registro) {
    const estado = obtenerDisponibilidad(registro);

    const clases = {
        'Disponible': 'historico-disponible',
        'No disponible': 'historico-no-disponible',
        'Sin verificar': 'historico-sin-verificar'
    };

    return clases[estado];
}

function claseMetrica(valor) {
    if (valor === null || valor === undefined || valor === '') {
        return '';
    }

    const numero = Number(valor);

    if (numero >= 90) {
        return 'metrica-elevada';
    }

    if (numero >= 80) {
        return 'metrica-advertencia';
    }

    return '';
}

async function solicitar(ruta, signal) {
    let respuesta;
    try {
        respuesta = await fetch(API_URL + ruta, {
            credentials: 'include',
            cache: 'no-store',
            signal
        });
    } catch (error) {
        if (signal.aborted) throw error;
        throw new Error('No se pudo conectar con el backend.');
    }

    if (respuesta.status === 401 && !signal.aborted) {
        sesionExpirada = true;
        window.finalizarSesion();
        throw new Error('La sesión expiró.');
    }

    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok || !datos) {
        throw new Error(datos?.mensaje || `Error al consultar el historial (HTTP ${respuesta.status}).`);
    }
    return datos;
}

function mostrarEstado(mensaje) {
    $('estadoHistorial').textContent = mensaje;
    $('estadoHistorial').classList.toggle('d-none', !mensaje);
}

function sincronizarRecursos(recursos) {
    const selector = $('filtroRecursoEspecifico');
    const anterior = selector.value;
    const tipo = $('filtroRecurso').value;
    const opciones = recursos.filter(recurso => !tipo || recurso.tipoRecurso === tipo);
    selector.replaceChildren(new Option('Cualquier recurso', ''));
    opciones.forEach(recurso => {
        const etiqueta = recurso.tipoRecurso === 'Base de datos'
            ? `${recurso.nombreRecurso} · ${recurso.nombreServidor}`
            : recurso.nombreRecurso;
        selector.add(new Option(etiqueta, `${recurso.tipoRecurso}:${recurso.idRecurso}`));
    });
    selector.value = opciones.some(recurso =>
        `${recurso.tipoRecurso}:${recurso.idRecurso}` === anterior
    ) ? anterior : '';
}

async function cargarHistorial() {
    window.clearTimeout(temporizadorBusqueda);
    consultaActual?.abort();
    if (!token || sesionExpirada) return;

    const desde = $('fechaDesde').value;
    const hasta = $('fechaHasta').value;
    const fechasInvalidas = Boolean(desde && hasta && desde > hasta);
    $('errorFechas').classList.toggle('d-none', !fechasInvalidas);
    if (fechasInvalidas) {
        consultaActual = null;
        mostrarEstado('');
        $('tablaHistorial').setAttribute('aria-busy', 'false');
        $('paginaAnterior').disabled = $('paginaSiguiente').disabled = true;
        return;
    }

    const [tipo, idRecurso] = $('filtroRecursoEspecifico').value.split(':');
    const parametros = new URLSearchParams();
    Object.entries({
        tipoRecurso: tipo || $('filtroRecurso').value,
        idRecurso,
        disponibilidad: $('filtroDisponibilidad').value,
        fechaDesde: desde,
        fechaHasta: hasta,
        busqueda: $('buscarRegistro').value.trim()
    }).forEach(([clave, valor]) => {
        if (valor) parametros.set(clave, valor);
    });
    const listado = new URLSearchParams(parametros);
    listado.set('pagina', paginaActual);
    listado.set('limite', REGISTROS_POR_PAGINA);

    const controlador = new AbortController();
    consultaActual = controlador;
    const { signal } = controlador;
    mostrarEstado('Cargando historial…');
    $('tablaHistorial').setAttribute('aria-busy', 'true');
    $('paginaAnterior').disabled = $('paginaSiguiente').disabled = true;

    solicitar('/alertas/resumen', signal).then(resumen => {
        if (!signal.aborted) $('contadorAlertas').textContent = String(resumen.activas ?? '—');
    }).catch(() => {});

    try {
        const [datos, resumen] = await Promise.all([
            solicitar(`/historial?${listado}`, signal),
            solicitar(`/historial/resumen?${parametros}`, signal)
        ]);
        if (signal.aborted) return;

        historial = datos.registros;
        paginacion = datos.paginacion;
        paginaActual = paginacion.pagina;
        catalogoRecursos = resumen.recursos;
        sincronizarRecursos(catalogoRecursos);
        actualizarIndicadores(resumen);
        renderizarTabla();
        actualizarGraficos(resumen);
        mostrarEstado('');
    } catch (error) {
        if (!signal.aborted && !sesionExpirada) mostrarEstado(error.message);
    } finally {
        if (!signal.aborted) {
            consultaActual = null;
            $('tablaHistorial').setAttribute('aria-busy', 'false');
        }
    }
}

function actualizarIndicadores(resumen) {
    $('totalRegistros').textContent = String(resumen.total).padStart(2, '0');
    $('totalServidores').textContent = String(resumen.servidores).padStart(2, '0');
    $('totalBasesDatos').textContent = String(resumen.basesDatos).padStart(2, '0');
    $('disponibilidadHistorica').textContent = formatearNumero(resumen.disponibilidadPorcentual, '%');
}

function actualizarGraficos(totales) {
    const actividad = {
        etiquetas: totales.actividad.map(bloque => new Date(bloque.fecha).toLocaleTimeString('es-PE', {
            hour: '2-digit', minute: '2-digit', hour12: false
        })),
        servidores: totales.actividad.map(bloque => bloque.servidores),
        basesDatos: totales.actividad.map(bloque => bloque.basesDatos)
    };

    renderizarResumenDisponibilidad(totales);

    if (typeof Chart === 'undefined') {
        console.error('Chart.js no está disponible.');
        return;
    }

    Chart.defaults.font.family = 'Inter, sans-serif';
    Chart.defaults.font.size = 11;
    Chart.defaults.color = '#777';

    if (!graficoActividad) {
        graficoActividad = new Chart(
            $('graficoActividad'),
            {
                type: 'bar',
                data: {
                    labels: actividad.etiquetas,
                    datasets: [
                        {
                            label: 'Servidores',
                            data: actividad.servidores,
                            backgroundColor: '#00543d',
                            borderRadius: 4,
                            maxBarThickness: 25
                        },
                        {
                            label: 'Bases de datos',
                            data: actividad.basesDatos,
                            backgroundColor: '#abcbf9',
                            borderRadius: 4,
                            maxBarThickness: 25
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            position: 'bottom',
                            labels: {
                                usePointStyle: true,
                                pointStyle: 'circle',
                                padding: 20
                            }
                        }
                    },
                    scales: {
                        x: {
                            grid: {
                                display: false
                            }
                        },
                        y: {
                            beginAtZero: true,
                            ticks: {
                                precision: 0
                            },
                            grid: {
                                color: '#eeeeee'
                            }
                        }
                    }
                }
            }
        );
    } else {
        graficoActividad.data.labels =
            actividad.etiquetas;

        graficoActividad.data.datasets[0].data =
            actividad.servidores;

        graficoActividad.data.datasets[1].data =
            actividad.basesDatos;

        graficoActividad.update('none');
    }

    const valores = [
        totales.disponibles,
        totales.noDisponibles,
        totales.sinVerificar
    ];

    const sinDatos = totales.total === 0;

    const etiquetas = sinDatos
        ? ['Sin registros']
        : ['Disponible', 'No disponible', 'Sin verificar'];

    const colores = sinDatos
        ? ['#eeeeee']
        : ['#00543d', '#e5a5df', '#d9d9d9'];

    if (!graficoDisponibilidad) {
        graficoDisponibilidad = new Chart(
            $('graficoDisponibilidad'),
            {
                type: 'doughnut',
                data: {
                    labels: etiquetas,
                    datasets: [
                        {
                            data: sinDatos ? [1] : valores,
                            backgroundColor: colores,
                            borderWidth: 0,
                            hoverOffset: 4
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '75%',
                    plugins: {
                        legend: {
                            display: false
                        },
                        tooltip: {
                            enabled: !sinDatos
                        }
                    }
                }
            }
        );
    } else {
        graficoDisponibilidad.data.labels = etiquetas;

        graficoDisponibilidad.data.datasets[0].data =
            sinDatos ? [1] : valores;

        graficoDisponibilidad.data.datasets[0].backgroundColor =
            colores;

        graficoDisponibilidad.options.plugins.tooltip.enabled =
            !sinDatos;

        graficoDisponibilidad.update('none');
    }
}

function renderizarResumenDisponibilidad(totales) {
    const elementos = [
        {
            nombre: 'Disponibles',
            cantidad: totales.disponibles,
            clase: 'punto-disponible'
        },
        {
            nombre: 'No disponibles',
            cantidad: totales.noDisponibles,
            clase: 'punto-no-disponible'
        },
        {
            nombre: 'Sin verificar',
            cantidad: totales.sinVerificar,
            clase: 'punto-sin-verificar'
        }
    ];

    $('resumenDisponibilidad').innerHTML =
        elementos.map(elemento => `
            <div class="resumen-disponibilidad">

                <div class="resumen-etiqueta">

                    <span class="resumen-punto ${elemento.clase}"></span>

                    ${elemento.nombre}

                </div>

                <span>${elemento.cantidad}</span>

            </div>
        `).join('');
}

function renderizarTabla() {
    const totalPaginas = Math.max(1, paginacion.totalPaginas);
    const inicio = (paginaActual - 1) * REGISTROS_POR_PAGINA;
    const registros = historial;

    if (!registros.length) {
        $('tablaHistorial').innerHTML = `
            <tr>

                <td colspan="8" class="tabla-vacia">

                    <i class="bi bi-clock-history"></i>

                    No se encontraron registros históricos.

                </td>

            </tr>
        `;
    } else {
        $('tablaHistorial').innerHTML =
            registros.map(registro => {
                const servidor =
                    registro.tipoRecurso === 'Servidor';

                return `
                    <tr>

                        <td>

                            <div class="servidor-celda">

                                <div class="servidor-icono">

                                    <i class="bi ${
                                        servidor
                                            ? 'bi-hdd-network'
                                            : 'bi-database'
                                    }"></i>

                                </div>

                                <div>

                                    <p class="servidor-nombre">
                                        ${escaparHTML(registro.nombreRecurso)}
                                    </p>

                                    <span class="servidor-tipo">
                                        ${escaparHTML(registro.tipoRecurso)}
                                    </span>

                                </div>

                            </div>

                        </td>

                        <td>

                            <span class="fecha-registro">
                                ${formatearFecha(registro.fechaRegistro)}
                            </span>

                            <span class="hora-registro">
                                ${formatearHora(registro.fechaRegistro)}
                            </span>

                        </td>

                        <td>

                            <span class="metrica-historica ${claseMetrica(registro.cpu)}">
                                ${servidor
                                    ? formatearNumero(registro.cpu, '%')
                                    : '—'}
                            </span>

                        </td>

                        <td>

                            <span class="metrica-historica ${claseMetrica(registro.memoriaRAM)}">
                                ${servidor
                                    ? formatearNumero(registro.memoriaRAM, '%')
                                    : '—'}
                            </span>

                        </td>

                        <td>

                            <span class="metrica-historica">
                                ${servidor
                                    ? formatearNumero(registro.almacenamiento, '%')
                                    : formatearTamanio(registro.tamanioMB)}
                            </span>

                        </td>

                        <td>

                            <span class="metrica-historica">
                                ${servidor
                                    ? '—'
                                    : formatearNumero(registro.tiempoRespuesta, ' ms')}
                            </span>

                        </td>

                        <td>

                            <span class="estado-historico ${claseDisponibilidad(registro)}">
                                ${obtenerDisponibilidad(registro)}
                            </span>

                        </td>

                        <td>

                            <div class="acciones-tabla">

                                <button class="boton-accion"
                                        data-historial="${escaparHTML(registro.idHistorial)}"
                                        title="Ver detalle"
                                        aria-label="Ver detalle">

                                    <i class="bi bi-eye"></i>

                                </button>

                            </div>

                        </td>

                    </tr>
                `;
            }).join('');
    }

    const primero = registros.length ? inicio + 1 : 0;
    const ultimo = registros.length ? inicio + registros.length : 0;

    $('cantidadRegistros').textContent =
        `Mostrando ${primero}–${ultimo} de ${paginacion.total} registros`;

    $('numeroPagina').textContent =
        `${paginaActual} de ${totalPaginas}`;

    $('paginaAnterior').disabled =
        paginaActual <= 1;

    $('paginaSiguiente').disabled =
        paginaActual >= totalPaginas;
}

function mostrarDetalle(id) {
    const registro = historial.find(elemento =>
        String(elemento.idHistorial) === String(id)
    );

    if (!registro) return;

    const servidor =
        registro.tipoRecurso === 'Servidor';

    const campos = [
        ['Tipo de recurso', registro.tipoRecurso],
        ['Fecha de monitoreo', formatearFechaCompleta(registro.fechaRegistro)],
        ['Disponibilidad', obtenerDisponibilidad(registro)]
    ];

    if (servidor) {
        campos.push(
            ['Consumo de CPU', formatearNumero(registro.cpu, '%')],
            ['Consumo de memoria RAM', formatearNumero(registro.memoriaRAM, '%')],
            ['Consumo de almacenamiento', formatearNumero(registro.almacenamiento, '%')],
            ['Espacio total', formatearNumero(registro.espacioTotalGB, ' GB')],
            ['Espacio libre', formatearNumero(registro.espacioLibreGB, ' GB')],
            ['Tiempo de actividad', formatearNumero(registro.tiempoActividadSegundos, ' s')]
        );
    } else {
        campos.push(
            ['Estado de conexión', registro.estadoConexion ?? '—'],
            ['Tiempo de respuesta', formatearNumero(registro.tiempoRespuesta, ' ms')],
            ['Tamaño de base de datos', formatearTamanio(registro.tamanioMB)],
            ['Servidor asociado', registro.nombreServidor],
            ['Conexiones activas', formatearNumero(registro.conexionesActivas)],
            ['Máximo de conexiones', formatearNumero(registro.conexionesMaximas)]
        );
    }

    const origenes = { Recolector: 'Recolector automático', Demostracion: 'Demostración' };
    campos.push(['Procedencia', origenes[registro.origenMedicion] || 'No identificada en el registro almacenado']);

    $('contenidoHistorial').innerHTML = `
        <div class="historial-detalle-encabezado">

            <div class="historial-detalle-icono">

                <i class="bi ${
                    servidor
                        ? 'bi-hdd-network'
                        : 'bi-database'
                }"></i>

            </div>

            <div class="flex-grow-1">

                <h3>
                    ${escaparHTML(registro.nombreRecurso)}
                </h3>

                <p>
                    ${escaparHTML(registro.tipoRecurso)}
                </p>

            </div>

            <span class="estado-historico ${claseDisponibilidad(registro)}">

                ${obtenerDisponibilidad(registro)}

            </span>

        </div>

        <div class="historial-detalle-grid">

            ${campos.map(([etiqueta, valor]) => `
                <div class="historial-detalle-campo">

                    <small>
                        ${escaparHTML(etiqueta)}
                    </small>

                    <span>
                        ${escaparHTML(valor)}
                    </span>

                </div>
            `).join('')}

        </div>

        <div class="historial-detalle-nota">

            <i class="bi bi-info-circle me-2"></i>

            Este registro corresponde a una medición histórica
            y no representa necesariamente el estado actual del recurso.

        </div>
    `;

    modalHistorial.show();
}

$('buscarRegistro').addEventListener('input', () => {
    paginaActual = 1;
    consultaActual?.abort();
    $('paginaAnterior').disabled = $('paginaSiguiente').disabled = true;
    window.clearTimeout(temporizadorBusqueda);
    temporizadorBusqueda = window.setTimeout(cargarHistorial, 300);
});

const filtros = [
    'filtroRecurso', 'filtroRecursoEspecifico', 'filtroDisponibilidad', 'fechaDesde', 'fechaHasta'
];

function reiniciarListado() {
    paginaActual = 1;
    cargarHistorial();
}

filtros.forEach(id => {
    $(id).addEventListener('change', () => {
        if (id === 'filtroRecurso') {
            $('filtroRecursoEspecifico').value = '';
            sincronizarRecursos(catalogoRecursos);
        }
        reiniciarListado();
    });
});

$('limpiarFiltros').addEventListener('click', () => {
    ['buscarRegistro', ...filtros].forEach(id => { $(id).value = ''; });
    sincronizarRecursos(catalogoRecursos);
    reiniciarListado();
});

$('paginaAnterior').addEventListener('click', () => {
    paginaActual--;
    cargarHistorial();
});

$('paginaSiguiente').addEventListener('click', () => {
    paginaActual++;
    cargarHistorial();
});

$('actualizarHistorial').addEventListener('click', cargarHistorial);

document.addEventListener('click', event => {
    const boton = event.target.closest('button[data-historial]');
    if (boton) mostrarDetalle(boton.dataset.historial);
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

cargarHistorial();

setInterval(() => {
    if (!consultaActual && !document.hidden) cargarHistorial();
}, 30000);
