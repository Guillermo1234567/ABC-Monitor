const API_URL = `http://${window.location.hostname}:3000/api`;
const token = sessionStorage.getItem('abc_sesion_activa');
const $ = id => document.getElementById(id);
const modalAlerta = new bootstrap.Modal($('modalAlerta'));
const toastAlerta = new bootstrap.Toast($('toastAlerta'), { delay: 3500 });

let alertas = [];
let resumen = {
    total: 0,
    activas: 0,
    criticas: 0,
    atendidas: 0,
    activasAlta: 0,
    activasMedia: 0,
    activasBaja: 0,
    alertasCriticas: []
};
let alertaSeleccionada = null;
let solicitudEnCurso = false;
let temporizadorBusqueda = null;
let usuario = null;

try {
    usuario = JSON.parse(sessionStorage.getItem('abc_usuario'));
} catch {
    usuario = null;
}

const esAdministrador = usuario?.rol === 'Administrador';

class ErrorAPI extends Error {
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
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

function fechaValida(fecha) {
    const valor = fecha ? new Date(fecha) : null;
    return valor && !Number.isNaN(valor.getTime()) ? valor : null;
}

function formatearFecha(fecha) {
    const valor = fechaValida(fecha);
    if (!valor) return '—';
    return valor.toLocaleDateString('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    });
}

function formatearHora(fecha) {
    const valor = fechaValida(fecha);
    if (!valor) return '—';
    return valor.toLocaleTimeString('es-PE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

function formatearFechaCompleta(fecha) {
    if (!fechaValida(fecha)) return '—';
    return `${formatearFecha(fecha)} ${formatearHora(fecha)}`;
}

function claseSeveridad(severidad) {
    const clases = {
        Alta: 'severidad-alta',
        Media: 'severidad-media',
        Baja: 'severidad-baja'
    };
    return clases[severidad] || 'severidad-baja';
}

function mostrarToast(mensaje) {
    $('mensajeToast').textContent = mensaje;
    toastAlerta.show();
}

function mensajePorEstado(estado, mensaje) {
    if (mensaje) return mensaje;
    if (estado === 400) return 'La solicitud no es válida.';
    if (estado === 403) return 'No tienes permisos para realizar esta operación.';
    if (estado === 404) return 'La alerta no fue encontrada.';
    if (estado === 409) return 'La alerta ya fue atendida.';
    return 'No se pudo completar la operación.';
}

async function solicitar(ruta, opciones = {}) {
    const headers = {

        ...opciones.headers
    };
    if (opciones.body) headers['Content-Type'] = 'application/json';
    let respuesta;

    try {
        respuesta = await fetch(`${API_URL}${ruta}`, {
            credentials: 'include',
            ...opciones,
            headers,
            cache: 'no-store'
        });
    } catch {
        throw new ErrorAPI('No se pudo conectar con el backend.', 0);
    }

    let datos = null;
    try {
        datos = await respuesta.json();
    } catch {
        datos = null;
    }

    if (respuesta.status === 401) {
        window.setTimeout(() => window.finalizarSesion(), 500);
        throw new ErrorAPI('La sesión expiró.', 401);
    }

    if (!respuesta.ok) {
        throw new ErrorAPI(
            mensajePorEstado(respuesta.status, datos?.mensaje),
            respuesta.status
        );
    }

    return datos;
}

function parametrosListado() {
    const parametros = new URLSearchParams({
        pagina: '1',
        limite: '200'
    });
    const valores = {
        busqueda: $('buscarAlerta').value.trim(),
        severidad: $('filtroSeveridad').value,
        tipoRecurso: $('filtroRecurso').value,
        estado: $('filtroEstado').value
    };

    Object.entries(valores).forEach(([clave, valor]) => {
        if (valor) parametros.set(clave, valor);
    });

    return parametros.toString();
}

async function cargarAlertas(mostrarConfirmacion = false) {
    if (solicitudEnCurso) return false;
    solicitudEnCurso = true;

    try {
        const [listado, datosResumen] = await Promise.all([
            solicitar(`/alertas?${parametrosListado()}`),
            solicitar('/alertas/resumen')
        ]);
        alertas = Array.isArray(listado?.registros)
            ? listado.registros
            : [];
        resumen = datosResumen || resumen;
        actualizarIndicadores();
        renderizarCriticas();
        renderizarDistribucion();
        renderizarTabla(listado?.paginacion?.total || 0);

        if (mostrarConfirmacion) {
            mostrarToast('Listado de alertas actualizado.');
        }

        return true;
    } catch (error) {
        if (error.estado !== 401) mostrarToast(error.message);
        return false;
    } finally {
        solicitudEnCurso = false;
    }
}

function actualizarIndicadores() {
    $('totalAlertas').textContent = String(resumen.total || 0).padStart(2, '0');
    $('totalActivas').textContent = String(resumen.activas || 0).padStart(2, '0');
    $('totalCriticas').textContent = String(resumen.criticas || 0).padStart(2, '0');
    $('totalAtendidas').textContent = String(resumen.atendidas || 0).padStart(2, '0');
    $('contadorAlertas').textContent = String(resumen.activas || 0);
}

function renderizarCriticas() {
    const criticas = Array.isArray(resumen.alertasCriticas)
        ? resumen.alertasCriticas
        : [];
    const contenedor = $('listaCriticas');

    if (criticas.length === 0) {
        contenedor.innerHTML = `
            <div class="alertas-vacias">
                <i class="bi bi-shield-check"></i>
                <p>No hay alertas críticas activas.</p>
                <small>No existen incidencias de alta severidad pendientes.</small>
            </div>
        `;
        return;
    }

    contenedor.innerHTML = criticas.map(alerta => `
        <div class="incidencia-item">
            <div class="incidencia-icono">
                <i class="bi bi-exclamation-triangle"></i>
            </div>
            <div class="incidencia-informacion">
                <h3>
                    ${escaparHTML(alerta.nombreRecurso)} ·
                    ${escaparHTML(alerta.tipoAlerta)}
                </h3>
                <p>${escaparHTML(alerta.descripcion)}</p>
                <small>${formatearFechaCompleta(alerta.fechaAlerta)}</small>
            </div>
            <span class="severidad severidad-alta">Alta</span>
            <button class="boton-accion"
                    data-alerta="${Number(alerta.idAlerta)}"
                    title="Ver alerta"
                    aria-label="Ver alerta">
                <i class="bi bi-arrow-up-right"></i>
            </button>
        </div>
    `).join('');
}

function renderizarDistribucion() {
    const activas = Number(resumen.activas || 0);
    const niveles = [
        { nombre: 'Alta', cantidad: Number(resumen.activasAlta || 0), color: '#c94b4b' },
        { nombre: 'Media', cantidad: Number(resumen.activasMedia || 0), color: '#d9b94b' },
        { nombre: 'Baja', cantidad: Number(resumen.activasBaja || 0), color: '#8cafe0' }
    ];

    $('distribucionSeveridad').innerHTML = niveles.map(nivel => {
        const porcentaje = activas > 0
            ? Math.round(nivel.cantidad / activas * 100)
            : 0;
        return `
            <div class="distribucion-item">
                <div class="distribucion-encabezado">
                    <div class="distribucion-etiqueta">
                        <span class="distribucion-punto"
                              style="background: ${nivel.color}"></span>
                        ${nivel.nombre}
                    </div>
                    <span>${nivel.cantidad} · ${porcentaje}%</span>
                </div>
                <div class="distribucion-barra">
                    <div class="distribucion-valor"
                         style="width: ${porcentaje}%; background: ${nivel.color}">
                    </div>
                </div>
            </div>
        `;
    }).join('') + `
        <div class="distribucion-resumen">
            <p>Total de alertas activas</p>
            <span>${String(activas).padStart(2, '0')}</span>
        </div>
    `;
}

function renderizarTabla(total) {
    const tabla = $('tablaAlertas');

    if (alertas.length === 0) {
        tabla.innerHTML = `
            <tr>
                <td colspan="7" class="tabla-vacia">
                    <i class="bi bi-bell-slash"></i>
                    No se encontraron alertas.
                </td>
            </tr>
        `;
    } else {
        tabla.innerHTML = alertas.map(alerta => `
            <tr>
                <td>
                    <div class="servidor-celda">
                        <div class="servidor-icono">
                            <i class="bi ${alerta.tipoRecurso === 'Servidor'
                                ? 'bi-hdd-network'
                                : 'bi-database'}"></i>
                        </div>
                        <div>
                            <p class="servidor-nombre">
                                ${escaparHTML(alerta.nombreRecurso)}
                            </p>
                            <span class="servidor-tipo">
                                ${escaparHTML(alerta.tipoRecurso)}
                            </span>
                        </div>
                    </div>
                </td>
                <td>${escaparHTML(alerta.tipoAlerta)}</td>
                <td>
                    <span class="severidad ${claseSeveridad(alerta.severidad)}">
                        ${escaparHTML(alerta.severidad)}
                    </span>
                </td>
                <td>
                    <span class="fecha-alerta">
                        ${formatearFecha(alerta.fechaAlerta)}
                    </span>
                    <span class="hora-alerta">
                        ${formatearHora(alerta.fechaAlerta)}
                    </span>
                </td>
                <td>
                    <span class="estado ${alerta.estado === 'Activa'
                        ? 'estado-activa'
                        : 'estado-atendida'}">
                        ${escaparHTML(alerta.estado)}
                    </span>
                </td>
                <td>
                    <span class="notificacion-pendiente">
                        <i class="bi bi-envelope me-1"></i>
                        No configurada
                    </span>
                </td>
                <td>
                    <div class="acciones-tabla">
                        <button class="boton-accion"
                                data-alerta="${Number(alerta.idAlerta)}"
                                title="Ver detalle"
                                aria-label="Ver detalle">
                            <i class="bi bi-eye"></i>
                        </button>
                    </div>
                </td>
            </tr>
        `).join('');
    }

    $('cantidadRegistros').textContent =
        `Mostrando ${alertas.length} de ${total} alertas`;
}

async function mostrarDetalle(id) {
    $('contenidoAlerta').innerHTML = `
        <div class="text-center py-4">
            <span class="spinner-border spinner-border-sm me-2"></span>
            Cargando alerta...
        </div>
    `;
    $('atenderAlerta').classList.add('d-none');
    modalAlerta.show();

    try {
        const alerta = await solicitar(`/alertas/${id}`);
        alertaSeleccionada = Number(alerta.idAlerta);
        const activa = alerta.estado === 'Activa';
        const campos = [
            ['Tipo de alerta', alerta.tipoAlerta],
            ['Tipo de recurso', alerta.tipoRecurso],
            ['Severidad', alerta.severidad],
            ['Estado', alerta.estado],
            ['Fecha de detección', formatearFechaCompleta(alerta.fechaAlerta)],
            ['Fecha de medición', formatearFechaCompleta(alerta.fechaMedicion)],
            ['Atendida por', alerta.usuarioAtencion || 'Pendiente'],
            ['Fecha de atención', formatearFechaCompleta(alerta.fechaAtencion)]
        ];

        $('contenidoAlerta').innerHTML = `
            <div class="alerta-detalle-encabezado">
                <div class="incidencia-icono"><i class="bi bi-bell"></i></div>
                <div class="flex-grow-1">
                    <h3>${escaparHTML(alerta.nombreRecurso)}</h3>
                    <p>${escaparHTML(alerta.tipoRecurso)}</p>
                </div>
                <span class="severidad ${claseSeveridad(alerta.severidad)}">
                    ${escaparHTML(alerta.severidad)}
                </span>
            </div>
            <div class="alerta-detalle-mensaje">
                <small>Descripción de la incidencia</small>
                <p>${escaparHTML(alerta.descripcion)}</p>
            </div>
            <div class="alerta-detalle-grid">
                ${campos.map(([etiqueta, valor]) => `
                    <div class="alerta-detalle-campo">
                        <small>${escaparHTML(etiqueta)}</small>
                        <span>${escaparHTML(valor)}</span>
                    </div>
                `).join('')}
            </div>
            <div class="alerta-observacion">
                <label for="observacionAlerta">Observación de atención</label>
                <textarea class="form-control"
                          id="observacionAlerta"
                          rows="3"
                          maxlength="500"
                          placeholder="Escribe una observación sobre la incidencia..."
                          ${activa && esAdministrador ? '' : 'readonly'}>${escaparHTML(alerta.observacion || '')}</textarea>
            </div>
            ${activa && esAdministrador ? `
                <p class="text-secondary small mt-3 mb-0">
                    Marcar la alerta como atendida registra su revisión,
                    pero no confirma que el problema haya sido solucionado.
                </p>
            ` : ''}
        `;
        $('atenderAlerta').classList.toggle(
            'd-none',
            !activa || !esAdministrador
        );
    } catch (error) {
        $('contenidoAlerta').innerHTML = `
            <div class="alertas-vacias">
                <i class="bi bi-exclamation-circle"></i>
                <p>${escaparHTML(error.message)}</p>
            </div>
        `;
    }
}

async function atenderAlertaSeleccionada() {
    if (!alertaSeleccionada || !esAdministrador || solicitudEnCurso) return;
    const observacion = $('observacionAlerta').value.trim();

    if (!observacion) {
        mostrarToast('Escribe una observación de atención.');
        return;
    }

    solicitudEnCurso = true;
    const boton = $('atenderAlerta');
    boton.disabled = true;

    try {
        const resultado = await solicitar(
            `/alertas/${alertaSeleccionada}/atender`,
            {
                method: 'PATCH',
                body: JSON.stringify({ observacion })
            }
        );
        modalAlerta.hide();
        alertaSeleccionada = null;
        solicitudEnCurso = false;
        await cargarAlertas();
        mostrarToast(resultado?.mensaje || 'Alerta atendida correctamente.');
    } catch (error) {
        if (error.estado !== 401) mostrarToast(error.message);
    } finally {
        solicitudEnCurso = false;
        boton.disabled = false;
    }
}

$('actualizarAlertas').addEventListener('click', () => {
    cargarAlertas(true);
});
$('buscarAlerta').addEventListener('input', () => {
    window.clearTimeout(temporizadorBusqueda);
    temporizadorBusqueda = window.setTimeout(cargarAlertas, 300);
});
$('filtroSeveridad').addEventListener('change', () => cargarAlertas());
$('filtroRecurso').addEventListener('change', () => cargarAlertas());
$('filtroEstado').addEventListener('change', () => cargarAlertas());
document.addEventListener('click', event => {
    const boton = event.target.closest('button[data-alerta]');
    if (boton) mostrarDetalle(Number(boton.dataset.alerta));
});
$('atenderAlerta').addEventListener('click', atenderAlertaSeleccionada);
$('modalAlerta').addEventListener('hidden.bs.modal', () => {
    alertaSeleccionada = null;
});

function cerrarMenu() {
    $('sidebar').classList.remove('abierto');
    $('sidebarOverlay').classList.remove('visible');
    $('botonMenu').setAttribute('aria-expanded', 'false');
}

$('botonMenu').addEventListener('click', () => {
    const abierto = $('sidebar').classList.toggle('abierto');
    $('sidebarOverlay').classList.toggle('visible', abierto);
    $('botonMenu').setAttribute('aria-expanded', String(abierto));
});
$('sidebarOverlay').addEventListener('click', cerrarMenu);
document.addEventListener('keydown', event => {
    if (event.key === 'Escape') cerrarMenu();
});

cargarAlertas();
setInterval(() => {
    if (!document.hidden && !solicitudEnCurso) cargarAlertas();
}, 30000);
