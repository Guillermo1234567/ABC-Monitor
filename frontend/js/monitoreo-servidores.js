const API_URL = `http://${window.location.hostname}:3000/api`;
const token = sessionStorage.getItem('abc_sesion_activa');
const INTERVALO = 30;
const UMBRAL_ADVERTENCIA = 80;
const UMBRAL_CRITICO = 90;
const $ = id => document.getElementById(id);

let monitoreo = [];
let segundosRestantes = INTERVALO;
let solicitudEnCurso = false;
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

function numeroONull(valor) {
    if (valor == null || valor === '') return null;
    const numero = Number(valor);
    return Number.isFinite(numero) ? numero : null;
}

function normalizarMetrica(metrica) {
    return {
        ...metrica,
        idServidor: Number(metrica.idServidor),
        idMonitoreoServidor: numeroONull(metrica.idMonitoreoServidor),
        cpu: numeroONull(metrica.cpu),
        memoriaRAM: numeroONull(metrica.memoriaRAM),
        almacenamiento: numeroONull(metrica.almacenamiento),
        espacioTotalGB: numeroONull(metrica.espacioTotalGB),
        espacioLibreGB: numeroONull(metrica.espacioLibreGB),
        tiempoActividadSegundos: numeroONull(
            metrica.tiempoActividadSegundos
        ),
        configurado: metrica.configurado === true,
        estadoServicios: Array.isArray(metrica.estadoServicios)
            ? metrica.estadoServicios
            : null
    };
}

function formatearHora(fecha) {
    if (!fecha) return '—';
    const valor = new Date(fecha);
    if (Number.isNaN(valor.getTime())) return '—';
    return valor.toLocaleTimeString('es-PE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
}

function formatearUptime(segundos) {
    if (segundos == null) return 'Sin datos';
    const dias = Math.floor(segundos / 86400);
    const horas = Math.floor((segundos % 86400) / 3600);
    const minutos = Math.floor((segundos % 3600) / 60);
    return `${dias}d ${horas}h ${minutos}m`;
}

function mensajePorEstado(estado, mensaje) {
    if (mensaje) return mensaje;
    if (estado === 400) return 'La solicitud de monitoreo no es válida.';
    if (estado === 403) return 'No tienes permisos para verificar servidores.';
    if (estado === 404) return 'El servidor solicitado no fue encontrado.';
    if (estado === 409) return 'La verificación no puede ejecutarse en este momento.';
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
        throw new ErrorAPI(
            'No se pudo conectar con el backend de monitoreo.',
            0
        );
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

function tieneAdvertencia(metrica) {
    if (
        metrica.estadoAdministrativo !== 'Activo' ||
        metrica.disponibilidad !== 'Disponible'
    ) {
        return false;
    }

    return [
        metrica.cpu,
        metrica.memoriaRAM,
        metrica.almacenamiento
    ].some(valor => valor != null && valor >= UMBRAL_ADVERTENCIA);
}

function estadoVisible(metrica) {
    if (metrica.estadoAdministrativo === 'Inactivo') return 'Inactivo';
    return metrica.disponibilidad || 'Sin verificar';
}

function claseEstado(metrica) {
    const estado = estadoVisible(metrica);
    if (estado === 'Disponible') return 'estado-disponible';
    if (estado === 'No disponible') return 'estado-no-disponible';
    return 'estado-inactivo';
}

function actualizarIndicadores() {
    const configurados = monitoreo.filter(metrica =>
        metrica.configurado && metrica.estadoAdministrativo === 'Activo'
    ).length;
    const disponibles = monitoreo.filter(metrica =>
        metrica.estadoAdministrativo === 'Activo'
        && metrica.disponibilidad === 'Disponible'
    ).length;
    const noDisponibles = monitoreo.filter(metrica =>
        metrica.estadoAdministrativo === 'Activo'
        && metrica.disponibilidad === 'No disponible'
    ).length;
    const advertencias = monitoreo.filter(tieneAdvertencia).length;

    $('totalMonitoreados').textContent = String(configurados).padStart(2, '0');
    $('totalDisponibles').textContent = String(disponibles).padStart(2, '0');
    $('totalNoDisponibles').textContent =
        String(noDisponibles).padStart(2, '0');
    $('totalAdvertencias').textContent =
        String(advertencias).padStart(2, '0');

    const configurado = monitoreo.some(metrica => metrica.configurado);
    $('estadoMonitoreo').textContent = configurado
        ? 'Monitoreo automático configurado'
        : 'Monitoreo pendiente de configuración';
}

function cargarSelector() {
    const selector = $('selectorServidor');
    const seleccionado = selector.value;
    selector.replaceChildren();

    monitoreo.forEach(metrica => {
        const estado = estadoVisible(metrica);
        selector.add(new Option(
            `${metrica.nombreServidor} — ${estado}`,
            metrica.idServidor
        ));
    });

    const existe = monitoreo.some(
        metrica => String(metrica.idServidor) === seleccionado
    );
    if (existe) selector.value = seleccionado;
    selector.disabled = monitoreo.length === 0;
    actualizarBotonVerificacion();
}

function colorMetrica(valor, colorNormal) {
    if (valor == null) return '#dddddd';
    if (valor >= UMBRAL_CRITICO) return '#c94b4b';
    if (valor >= UMBRAL_ADVERTENCIA) return '#d9b94b';
    return colorNormal;
}

function graficoCircular(nombre, valor, descripcion, color) {
    const porcentaje = valor == null
        ? 0
        : Math.max(0, Math.min(100, valor));
    return `
        <div class="metrica-circular">
            <div class="grafico-circular"
                 style="--valor: ${porcentaje}%; --color: ${colorMetrica(valor, color)};">
                <div class="grafico-interior">
                    <span class="grafico-valor">
                        ${valor == null ? '—' : `${valor.toFixed(2)}%`}
                    </span>
                    <span class="grafico-unidad">Utilización</span>
                </div>
            </div>
            <h4>${escaparHTML(nombre)}</h4>
            <p>${escaparHTML(descripcion)}</p>
        </div>
    `;
}

function descripcionAlmacenamiento(metrica) {
    if (
        metrica.espacioTotalGB == null ||
        metrica.espacioLibreGB == null
    ) {
        return 'Sin datos';
    }
    const usado = metrica.espacioTotalGB - metrica.espacioLibreGB;
    return `${usado.toFixed(2)} de ${metrica.espacioTotalGB.toFixed(2)} GB`;
}

function renderizarDetalle() {
    const id = Number($('selectorServidor').value);
    const metrica = monitoreo.find(registro => registro.idServidor === id);

    if (!metrica) {
        $('detalleRendimiento').innerHTML = `
            <div class="monitoreo-vacio">
                <i class="bi bi-hdd-network"></i>
                No hay servidores registrados para monitorear.
            </div>
        `;
        $('listaServicios').innerHTML = `
            <div class="monitoreo-vacio">No hay servicios para mostrar.</div>
        `;
        return;
    }

    const estado = estadoVisible(metrica);
    const libre = metrica.espacioLibreGB == null
        ? 'Sin datos'
        : `${metrica.espacioLibreGB.toFixed(2)} GB libres`;
    const mecanismo = metrica.configurado
        ? 'Recolección local configurada'
        : 'Sin mecanismo configurado';

    $('detalleRendimiento').innerHTML = `
        <div class="servidor-seleccionado">
            <div class="servidor-icono"><i class="bi bi-hdd-network"></i></div>
            <div class="servidor-informacion">
                <h3>${escaparHTML(metrica.nombreServidor)}</h3>
                <p>
                    ${escaparHTML(metrica.direccionIP)} ·
                    ${escaparHTML(metrica.sistemaOperativo)}
                </p>
            </div>
            <span class="estado ${claseEstado(metrica)}">
                ${escaparHTML(estado)}
            </span>
        </div>
        <div class="metricas-circulares">
            ${graficoCircular(
                'CPU',
                metrica.cpu,
                metrica.cpu == null ? 'Sin datos' : 'Uso real del procesador',
                '#00543d'
            )}
            ${graficoCircular(
                'Memoria RAM',
                metrica.memoriaRAM,
                metrica.memoriaRAM == null
                    ? 'Sin datos'
                    : 'Total menos memoria disponible',
                '#8cafe0'
            )}
            ${graficoCircular(
                'Almacenamiento',
                metrica.almacenamiento,
                descripcionAlmacenamiento(metrica),
                '#d39acb'
            )}
        </div>
        <div class="datos-adicionales">
            <div class="dato-monitoreo">
                <i class="bi bi-clock-history"></i>
                <div>
                    <small>Tiempo de actividad</small>
                    <span>${formatearUptime(metrica.tiempoActividadSegundos)}</span>
                </div>
            </div>
            <div class="dato-monitoreo">
                <i class="bi bi-device-hdd"></i>
                <div><small>Espacio disponible</small><span>${libre}</span></div>
            </div>
            <div class="dato-monitoreo">
                <i class="bi bi-diagram-3"></i>
                <div>
                    <small>Mecanismo de recolección</small>
                    <span>${escaparHTML(mecanismo)}</span>
                </div>
            </div>
            <div class="dato-monitoreo">
                <i class="bi bi-arrow-repeat"></i>
                <div>
                    <small>Última verificación</small>
                    <span>${formatearHora(metrica.fechaRegistro)}</span>
                </div>
            </div>
        </div>
    `;

    renderizarServicios(metrica);
}

function renderizarServicios(metrica) {
    const servicios = metrica.estadoServicios;

    if (!Array.isArray(servicios) || servicios.length === 0) {
        $('listaServicios').innerHTML = `
            <div class="monitoreo-vacio">
                No hay servicios configurados para verificar.
            </div>
        `;
        return;
    }

    const operativos = servicios.filter(
        servicio => servicio.estado === 'Operativo'
    ).length;
    $('listaServicios').innerHTML = servicios.map(servicio => {
        const operativo = servicio.estado === 'Operativo';
        return `
            <div class="servicio-item">
                <div class="servicio-informacion">
                    <i class="bi bi-gear"></i>
                    <div>
                        <p class="servicio-nombre">
                            ${escaparHTML(servicio.nombre)}
                        </p>
                        <span class="servicio-descripcion">
                            Inicio: ${escaparHTML(servicio.modoInicio || 'Sin datos')}
                        </span>
                    </div>
                </div>
                <span class="estado ${operativo
                    ? 'estado-disponible'
                    : 'estado-inactivo'}">
                    ${escaparHTML(servicio.estado)}
                </span>
            </div>
        `;
    }).join('') + `
        <div class="servicio-resumen">
            <p>Servicios operativos verificados</p>
            <span>${operativos} / ${servicios.length}</span>
        </div>
    `;
}

function barraMetrica(valor, color) {
    if (valor == null) return '<span class="text-secondary">—</span>';
    const porcentaje = Math.max(0, Math.min(100, valor));
    return `
        <div class="metrica-tabla">
            <span>${valor.toFixed(2)}%</span>
            <div class="barra-metrica">
                <div class="barra-metrica-valor"
                     style="width: ${porcentaje}%; background: ${colorMetrica(valor, color)};">
                </div>
            </div>
        </div>
    `;
}

function renderizarTabla() {
    const busqueda = $('buscarServidor').value.trim().toLowerCase();
    const filtro = $('filtroDisponibilidad').value;
    const filtrados = monitoreo.filter(metrica => {
        const texto = [
            metrica.nombreServidor,
            metrica.direccionIP
        ].join(' ').toLowerCase();
        const coincideEstado = !filtro
            || (filtro === 'Advertencia'
                ? tieneAdvertencia(metrica)
                : estadoVisible(metrica) === filtro);
        return texto.includes(busqueda) && coincideEstado;
    });
    const tabla = $('tablaMonitoreo');

    if (filtrados.length === 0) {
        tabla.innerHTML = `
            <tr>
                <td colspan="7" class="tabla-vacia">
                    <i class="bi bi-search"></i>
                    No se encontraron servidores.
                </td>
            </tr>
        `;
    } else {
        tabla.innerHTML = filtrados.map(metrica => `
            <tr>
                <td>
                    <div class="servidor-celda">
                        <div class="servidor-icono">
                            <i class="bi bi-hdd-network"></i>
                        </div>
                        <div>
                            <p class="servidor-nombre">
                                ${escaparHTML(metrica.nombreServidor)}
                            </p>
                            <span class="servidor-tipo">
                                ${escaparHTML(metrica.direccionIP)}
                            </span>
                        </div>
                    </div>
                </td>
                <td>${barraMetrica(metrica.cpu, '#00543d')}</td>
                <td>${barraMetrica(metrica.memoriaRAM, '#8cafe0')}</td>
                <td>${barraMetrica(metrica.almacenamiento, '#d39acb')}</td>
                <td>
                    <span class="estado ${claseEstado(metrica)}">
                        ${escaparHTML(estadoVisible(metrica))}
                    </span>
                </td>
                <td>${formatearHora(metrica.fechaRegistro)}</td>
                <td>
                    <button class="boton-accion"
                            data-servidor="${metrica.idServidor}"
                            title="Ver rendimiento"
                            aria-label="Ver rendimiento">
                        <i class="bi bi-eye"></i>
                    </button>
                </td>
            </tr>
        `).join('');
    }

    $('cantidadRegistros').textContent =
        `Mostrando ${filtrados.length} de ${monitoreo.length} servidores`;
}

function renderizarTodo() {
    actualizarIndicadores();
    cargarSelector();
    renderizarDetalle();
    renderizarTabla();
}

async function cargarMonitoreo() {
    if (solicitudEnCurso) return false;
    solicitudEnCurso = true;
    segundosRestantes = INTERVALO;
    $('cuentaRegresiva').textContent = segundosRestantes;

    try {
        const datos = await solicitar('/monitoreo-servidores');
        monitoreo = Array.isArray(datos)
            ? datos.map(normalizarMetrica)
            : [];
        $('ultimaActualizacion').textContent = formatearHora(new Date());
        segundosRestantes = INTERVALO;
        $('cuentaRegresiva').textContent = segundosRestantes;
        renderizarTodo();
        return true;
    } catch (error) {
        if (error.estado !== 401) {
            $('estadoMonitoreo').textContent = error.message;
        }
        return false;
    } finally {
        solicitudEnCurso = false;
        actualizarBotonVerificacion();
    }
}

function actualizarBotonVerificacion() {
    const boton = $('actualizarMonitoreo');
    const id = Number($('selectorServidor').value);
    const metrica = monitoreo.find(registro => registro.idServidor === id);
    boton.hidden = !esAdministrador;
    boton.disabled = solicitudEnCurso
        || !metrica?.configurado
        || metrica.estadoAdministrativo !== 'Activo';
}

async function verificarAhora() {
    if (solicitudEnCurso || !esAdministrador) return;
    const id = Number($('selectorServidor').value);
    const metrica = monitoreo.find(registro => registro.idServidor === id);

    if (!metrica?.configurado) {
        window.alert('El servidor no tiene recolección configurada.');
        return;
    }

    solicitudEnCurso = true;
    actualizarBotonVerificacion();
    const boton = $('actualizarMonitoreo');
    const contenido = boton.innerHTML;
    boton.innerHTML = `
        <span class="spinner-border spinner-border-sm me-2"></span>
        Verificando...
    `;

    try {
        const resultado = await solicitar(
            `/monitoreo-servidores/${id}/verificar`,
            { method: 'POST' }
        );
        window.alert(resultado?.mensaje || 'Verificación completada.');
    } catch (error) {
        if (error.estado !== 401) window.alert(error.message);
    } finally {
        solicitudEnCurso = false;
        boton.innerHTML = contenido;
        await cargarMonitoreo();
    }
}

$('actualizarMonitoreo').addEventListener('click', verificarAhora);
$('selectorServidor').addEventListener('change', () => {
    renderizarDetalle();
    actualizarBotonVerificacion();
});
$('buscarServidor').addEventListener('input', renderizarTabla);
$('filtroDisponibilidad').addEventListener('change', renderizarTabla);
$('tablaMonitoreo').addEventListener('click', event => {
    const boton = event.target.closest('button[data-servidor]');
    if (!boton) return;
    $('selectorServidor').value = boton.dataset.servidor;
    renderizarDetalle();
    actualizarBotonVerificacion();
    $('detalleRendimiento').scrollIntoView({
        behavior: 'smooth',
        block: 'center'
    });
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

cargarMonitoreo();
setInterval(() => {
    segundosRestantes = Math.max(0, segundosRestantes - 1);
    $('cuentaRegresiva').textContent = segundosRestantes;
    if (segundosRestantes === 0 && !solicitudEnCurso) {
        cargarMonitoreo();
    }
}, 1000);
