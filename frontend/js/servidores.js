const API_URL = `http://${window.location.hostname}:3000/api`;
const token = sessionStorage.getItem('abc_sesion_activa');
const $ = (id) => document.getElementById(id);
const camposFormulario = [
    'nombreServidor', 'direccionIP', 'tipoServidor',
    'sistemaOperativo', 'versionSO', 'ubicacion',
    'responsable', 'entorno', 'estado', 'descripcion'
];
const tiposParaAPI = {
    'Servidor web': 'Web',
    'Servidor de aplicaciones': 'Aplicaciones',
    'Servidor de base de datos': 'Base de datos',
    'Servidor de archivos': 'Archivos',
    'Servidor de respaldo': 'Respaldo',
    'Otro': 'Otro'
};
const tiposParaFormulario = Object.fromEntries(
    Object.entries(tiposParaAPI).map(([formulario, api]) => [api, formulario])
);
let servidores = [];
let usuario = null;

try {
    usuario = JSON.parse(sessionStorage.getItem('abc_usuario'));
} catch {
    usuario = null;
}

const esAdministrador = usuario?.rol === 'Administrador';
const modalServidor = new bootstrap.Modal($('modalServidor'));
const modalDetalle = new bootstrap.Modal($('modalDetalle'));
const toastServidor = new bootstrap.Toast($('toastServidor'), { delay: 3500 });

class ErrorAPI extends Error {
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
}

function mostrarNotificacion(mensaje) {
    $('mensajeToast').textContent = mensaje;
    toastServidor.show();
}

function escaparHTML(valor) {
    const caracteres = {
        '&': '&amp;', '<': '&lt;', '>': '&gt;',
        '"': '&quot;', "'": '&#39;'
    };
    return String(valor ?? '').replace(
        /[&<>"']/g,
        caracter => caracteres[caracter]
    );
}

function normalizarEntorno(entorno) {
    return entorno === 'Produccion' ? 'Producción' : entorno;
}

function entornoParaAPI(entorno) {
    return entorno === 'Producción' ? 'Produccion' : entorno;
}

function normalizarTipo(tipo) {
    return tiposParaFormulario[tipo] || tipo;
}

function tipoParaAPI(tipo) {
    return tiposParaAPI[tipo] || tipo;
}

function normalizarServidor(servidor) {
    return {
        ...servidor,
        idServidor: Number(servidor.idServidor),
        entorno: normalizarEntorno(servidor.entorno),
        tipoServidor: normalizarTipo(servidor.tipoServidor)
    };
}

function fechaParaInput(valor) {
    if (!valor) return '';
    const coincidencia = String(valor).match(/^\d{4}-\d{2}-\d{2}/);
    return coincidencia ? coincidencia[0] : '';
}

function fechaParaMostrar(valor) {
    const fecha = fechaParaInput(valor);
    if (!fecha) return 'No especificado';
    const [anio, mes, dia] = fecha.split('-').map(Number);
    return new Intl.DateTimeFormat('es-PE', {
        day: '2-digit', month: '2-digit', year: 'numeric'
    }).format(new Date(anio, mes - 1, dia));
}

function mensajePorEstado(estado, mensaje) {
    if (mensaje) return mensaje;
    if (estado === 400) return 'Revisa los datos ingresados.';
    if (estado === 403) return 'No tienes permisos para realizar esta operación.';
    if (estado === 404) return 'El servidor solicitado no fue encontrado.';
    if (estado === 409) return 'El nombre o la dirección IP ya se encuentra registrado.';
    return 'No se pudo completar la operación. Intente nuevamente.';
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
            'No se pudo conectar con el servidor. Verifica que el backend esté disponible.',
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
        mostrarNotificacion('La sesión expiró. Inicia sesión nuevamente.');
        window.setTimeout(() => window.finalizarSesion(), 700);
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

function actualizarIndicadores() {
    const activos = servidores.filter(
        servidor => servidor.estado === 'Activo'
    ).length;
    $('totalServidores').textContent =
        String(servidores.length).padStart(2, '0');
    $('totalActivos').textContent = String(activos).padStart(2, '0');
    $('totalInactivos').textContent =
        String(servidores.length - activos).padStart(2, '0');
}

function renderizarTabla() {
    const busqueda = $('buscarServidor').value.trim().toLowerCase();
    const estado = $('filtroEstado').value;
    const entorno = $('filtroEntorno').value;
    const filtrados = servidores.filter(servidor => {
        const texto = [
            servidor.nombreServidor,
            servidor.direccionIP,
            servidor.sistemaOperativo
        ].join(' ').toLowerCase();
        return texto.includes(busqueda)
            && (!estado || servidor.estado === estado)
            && (!entorno || servidor.entorno === entorno);
    });
    const tabla = $('tablaServidores');

    if (filtrados.length === 0) {
        tabla.innerHTML = `
            <tr>
                <td colspan="6" class="tabla-vacia">
                    <i class="bi bi-search"></i>
                    No se encontraron servidores.
                </td>
            </tr>
        `;
    } else {
        tabla.innerHTML = filtrados.map(servidor => {
            const activo = servidor.estado === 'Activo';
            const claseEstado = activo
                ? 'estado-disponible'
                : 'estado-inactivo';
            const iconoEstado = activo
                ? 'bi-pause-circle'
                : 'bi-play-circle';
            const tituloEstado = activo
                ? 'Desactivar servidor'
                : 'Activar servidor';
            const accionesAdministrador = esAdministrador ? `
                <button class="boton-accion editar"
                        data-accion="editar"
                        data-id="${servidor.idServidor}"
                        title="Editar servidor"
                        aria-label="Editar servidor">
                    <i class="bi bi-pencil"></i>
                </button>
                <button class="boton-accion cambiar-estado"
                        data-accion="estado"
                        data-id="${servidor.idServidor}"
                        title="${tituloEstado}"
                        aria-label="${tituloEstado}">
                    <i class="bi ${iconoEstado}"></i>
                </button>
            ` : '';
            return `
                <tr>
                    <td>
                        <div class="servidor-celda">
                            <div class="servidor-icono">
                                <i class="bi bi-hdd-network"></i>
                            </div>
                            <div>
                                <p class="servidor-nombre">
                                    ${escaparHTML(servidor.nombreServidor)}
                                </p>
                                <span class="servidor-tipo">
                                    ${escaparHTML(servidor.tipoServidor)}
                                </span>
                            </div>
                        </div>
                    </td>
                    <td>${escaparHTML(servidor.direccionIP)}</td>
                    <td>
                        ${escaparHTML(servidor.sistemaOperativo)}
                        <span class="sistema-version">
                            ${escaparHTML(servidor.versionSO || '—')}
                        </span>
                    </td>
                    <td>
                        <span class="entorno-etiqueta">
                            ${escaparHTML(servidor.entorno)}
                        </span>
                    </td>
                    <td>
                        <span class="estado ${claseEstado}">
                            ${escaparHTML(servidor.estado)}
                        </span>
                    </td>
                    <td>
                        <div class="acciones-tabla">
                            <button class="boton-accion"
                                    data-accion="ver"
                                    data-id="${servidor.idServidor}"
                                    title="Ver detalles"
                                    aria-label="Ver detalles">
                                <i class="bi bi-eye"></i>
                            </button>
                            ${accionesAdministrador}
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    $('cantidadRegistros').textContent =
        `Mostrando ${filtrados.length} de ${servidores.length} registros`;
    actualizarIndicadores();
}

function mostrarCargando() {
    $('tablaServidores').innerHTML = `
        <tr>
            <td colspan="6" class="tabla-vacia">
                <span class="spinner-border spinner-border-sm me-2"></span>
                Cargando servidores...
            </td>
        </tr>
    `;
}

async function cargarServidores() {
    mostrarCargando();
    try {
        const datos = await solicitar('/servidores');
        servidores = Array.isArray(datos)
            ? datos.map(normalizarServidor)
            : [];
        renderizarTabla();
    } catch (error) {
        servidores = [];
        renderizarTabla();
        if (error.estado !== 401) mostrarNotificacion(error.message);
    }
}

function validarIP(ip) {
    const partes = ip.split('.');
    return partes.length === 4 && partes.every(parte =>
        /^(0|[1-9]\d{0,2})$/.test(parte)
        && Number(parte) >= 0
        && Number(parte) <= 255
    );
}

function obtenerDatosFormulario() {
    const datos = {};
    camposFormulario.forEach(campo => {
        datos[campo] = $(campo).value.trim();
    });
    datos.tipoServidor = tipoParaAPI(datos.tipoServidor);
    datos.entorno = entornoParaAPI(datos.entorno);
    return datos;
}

function validarFormulario(datos) {
    if (!datos.nombreServidor) return 'Ingresa el nombre del servidor.';
    if (!validarIP(datos.direccionIP)) {
        return 'Ingresa una dirección IPv4 válida.';
    }
    if (!datos.tipoServidor || !datos.sistemaOperativo || !datos.entorno) {
        return 'Completa todos los campos obligatorios.';
    }
    return '';
}

function establecerFormulario(servidor) {
    $('formServidor').reset();
    $('idServidor').value = servidor.idServidor;
    camposFormulario.forEach(campo => {
        $(campo).value = servidor[campo] ?? '';
    });
    $('fechaRegistro').value = fechaParaInput(servidor.fechaRegistro);
}

function cambiarEstadoBoton(boton, cargando) {
    boton.disabled = cargando;
    boton.innerHTML = cargando
        ? '<span class="spinner-border spinner-border-sm me-2"></span>Guardando...'
        : '<i class="bi bi-check-lg me-2"></i>Guardar servidor';
}

$('nuevoServidor').hidden = !esAdministrador;

$('nuevoServidor').addEventListener('click', () => {
    $('formServidor').reset();
    $('idServidor').value = '';
    $('tituloModal').textContent = 'Nuevo servidor.';
    $('fechaRegistro').value = '';
    $('estado').value = 'Activo';
    $('mensajeFormulario').textContent = '';
    modalServidor.show();
});

$('formServidor').addEventListener('submit', async event => {
    event.preventDefault();
    $('mensajeFormulario').textContent = '';
    if (!esAdministrador) {
        $('mensajeFormulario').textContent =
            'No tienes permisos para realizar esta operación.';
        return;
    }
    const id = Number($('idServidor').value);
    const datos = obtenerDatosFormulario();
    const errorValidacion = validarFormulario(datos);
    if (errorValidacion) {
        $('mensajeFormulario').textContent = errorValidacion;
        return;
    }
    const boton = document.querySelector('button[form="formServidor"]');
    cambiarEstadoBoton(boton, true);
    try {
        const resultado = await solicitar(
            id ? `/servidores/${id}` : '/servidores',
            {
                method: id ? 'PUT' : 'POST',
                body: JSON.stringify(datos)
            }
        );
        modalServidor.hide();
        await cargarServidores();
        mostrarNotificacion(
            resultado?.mensaje || (id
                ? 'Servidor actualizado correctamente.'
                : 'Servidor registrado correctamente.')
        );
    } catch (error) {
        if (error.estado !== 401) {
            $('mensajeFormulario').textContent = error.message;
        }
    } finally {
        cambiarEstadoBoton(boton, false);
    }
});

async function obtenerServidor(id) {
    const servidor = await solicitar(`/servidores/${id}`);
    return normalizarServidor(servidor);
}

async function editarServidor(id) {
    if (!esAdministrador) {
        mostrarNotificacion('No tienes permisos para editar servidores.');
        return;
    }
    try {
        const servidor = await obtenerServidor(id);
        establecerFormulario(servidor);
        $('tituloModal').textContent = 'Editar servidor.';
        $('mensajeFormulario').textContent = '';
        modalServidor.show();
    } catch (error) {
        if (error.estado !== 401) mostrarNotificacion(error.message);
    }
}

async function verServidor(id) {
    try {
        const servidor = await obtenerServidor(id);
        const detalles = [
            ['Nombre del servidor', servidor.nombreServidor],
            ['Dirección IP', servidor.direccionIP],
            ['Tipo de servidor', servidor.tipoServidor],
            ['Sistema operativo', servidor.sistemaOperativo],
            ['Versión del S.O.', servidor.versionSO],
            ['Ubicación', servidor.ubicacion],
            ['Responsable', servidor.responsable],
            ['Entorno', servidor.entorno],
            ['Fecha de registro', fechaParaMostrar(servidor.fechaRegistro)],
            ['Estado', servidor.estado]
        ];
        $('detalleServidor').innerHTML = detalles.map(
            ([etiqueta, valor]) => `
                <div class="col-md-6">
                    <div class="detalle-campo">
                        <small>${escaparHTML(etiqueta)}</small>
                        <span>${escaparHTML(valor || 'No especificado')}</span>
                    </div>
                </div>
            `
        ).join('') + `
            <div class="col-12">
                <div class="detalle-campo">
                    <small>Descripción</small>
                    <span>
                        ${escaparHTML(servidor.descripcion || 'Sin descripción')}
                    </span>
                </div>
            </div>
        `;
        modalDetalle.show();
    } catch (error) {
        if (error.estado !== 401) mostrarNotificacion(error.message);
    }
}

async function cambiarEstado(id) {
    if (!esAdministrador) {
        mostrarNotificacion(
            'No tienes permisos para cambiar el estado de servidores.'
        );
        return;
    }
    const servidor = servidores.find(
        registro => registro.idServidor === id
    );
    if (!servidor) {
        mostrarNotificacion('El servidor solicitado no fue encontrado.');
        return;
    }
    const nuevoEstado = servidor.estado === 'Activo'
        ? 'Inactivo'
        : 'Activo';
    const accion = nuevoEstado === 'Activo' ? 'activar' : 'desactivar';
    const confirmar = window.confirm(
        `¿Deseas ${accion} el servidor ${servidor.nombreServidor}?`
    );
    if (!confirmar) return;
    try {
        const resultado = await solicitar(
            `/servidores/${id}/estado`,
            {
                method: 'PATCH',
                body: JSON.stringify({ estado: nuevoEstado })
            }
        );
        await cargarServidores();
        mostrarNotificacion(
            resultado?.mensaje || 'Estado actualizado correctamente.'
        );
    } catch (error) {
        if (error.estado !== 401) mostrarNotificacion(error.message);
    }
}

$('tablaServidores').addEventListener('click', event => {
    const boton = event.target.closest('button[data-accion]');
    if (!boton) return;
    const id = Number(boton.dataset.id);
    if (boton.dataset.accion === 'ver') verServidor(id);
    if (boton.dataset.accion === 'editar') editarServidor(id);
    if (boton.dataset.accion === 'estado') cambiarEstado(id);
});

$('buscarServidor').addEventListener('input', renderizarTabla);
$('filtroEstado').addEventListener('change', renderizarTabla);
$('filtroEntorno').addEventListener('change', renderizarTabla);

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

cargarServidores();
