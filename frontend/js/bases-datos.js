const API_URL = `http://${window.location.hostname}:3000/api`;
const token = sessionStorage.getItem('abc_sesion_activa');
const $ = id => document.getElementById(id);
const campos = [
    'nombreBD',
    'motorBD',
    'version',
    'edicion',
    'idServidor',
    'fechaInstalacion',
    'estado',
    'descripcion'
];

let basesDatos = [];
let servidores = [];
let usuario = null;

try {
    usuario = JSON.parse(sessionStorage.getItem('abc_usuario'));
} catch {
    usuario = null;
}

const esAdministrador = usuario?.rol === 'Administrador';
const modalBD = new bootstrap.Modal($('modalBD'));
const modalDetalle = new bootstrap.Modal($('modalDetalle'));
const toastBD = new bootstrap.Toast($('toastBD'), { delay: 3500 });

class ErrorAPI extends Error {
    constructor(mensaje, estado) {
        super(mensaje);
        this.estado = estado;
    }
}

function fechaHoy() {
    const fecha = new Date();
    const anio = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');
    return `${anio}-${mes}-${dia}`;
}

function fechaParaInput(valor) {
    if (!valor) return '';
    const coincidencia = String(valor).match(/^\d{4}-\d{2}-\d{2}/);
    return coincidencia ? coincidencia[0] : '';
}

function fechaParaMostrar(valor) {
    const fecha = fechaParaInput(valor);
    if (!fecha) return 'No especificada';
    const [anio, mes, dia] = fecha.split('-').map(Number);
    return new Intl.DateTimeFormat('es-PE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
    }).format(new Date(anio, mes - 1, dia));
}

function mostrarNotificacion(mensaje) {
    $('mensajeToast').textContent = mensaje;
    toastBD.show();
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

function mensajePorEstado(estado, mensaje) {
    if (mensaje) return mensaje;
    if (estado === 400) return 'Revisa los datos ingresados.';
    if (estado === 403) return 'No tienes permisos para realizar esta operación.';
    if (estado === 404) return 'La base de datos solicitada no fue encontrada.';
    if (estado === 409) return 'La base de datos ya está registrada en el servidor.';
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

function normalizarBaseDatos(baseDatos) {
    return {
        ...baseDatos,
        idBaseDatos: Number(baseDatos.idBaseDatos),
        idServidor: Number(baseDatos.idServidor)
    };
}

function normalizarServidor(servidor) {
    return {
        ...servidor,
        idServidor: Number(servidor.idServidor)
    };
}

function obtenerServidor(id) {
    return servidores.find(
        servidor => servidor.idServidor === Number(id)
    );
}

function datosServidor(baseDatos) {
    const servidor = obtenerServidor(baseDatos.idServidor);
    return {
        nombre: servidor?.nombreServidor
            || baseDatos.nombreServidor
            || 'Servidor no encontrado',
        direccionIP: servidor?.direccionIP
            || baseDatos.direccionIP
            || '—'
    };
}

function cargarSelectorServidores(idSeleccionado = '') {
    const selector = $('idServidor');
    selector.replaceChildren(new Option('Seleccionar servidor', ''));
    const idActual = Number(idSeleccionado);
    const disponibles = servidores.filter(servidor =>
        servidor.estado === 'Activo' || servidor.idServidor === idActual
    );

    disponibles.forEach(servidor => {
        const texto = `${servidor.nombreServidor} — ${servidor.direccionIP}`;
        const etiqueta = servidor.estado === 'Inactivo'
            ? `${texto} (Inactivo)`
            : texto;
        selector.add(new Option(etiqueta, servidor.idServidor));
    });

    selector.value = idSeleccionado ? String(idSeleccionado) : '';

    if (disponibles.length === 0) {
        $('mensajeFormulario').textContent =
            'No existen servidores activos disponibles para asociar.';
    }
}

function actualizarIndicadores() {
    const activas = basesDatos.filter(
        baseDatos => baseDatos.estado === 'Activo'
    ).length;
    $('totalBasesDatos').textContent =
        String(basesDatos.length).padStart(2, '0');
    $('totalActivas').textContent = String(activas).padStart(2, '0');
    $('totalInactivas').textContent =
        String(basesDatos.length - activas).padStart(2, '0');
}

function renderizarTabla() {
    const busqueda = $('buscarBD').value.trim().toLowerCase();
    const motor = $('filtroMotor').value;
    const estado = $('filtroEstado').value;
    const filtradas = basesDatos.filter(baseDatos => {
        const servidor = datosServidor(baseDatos);
        const texto = [
            baseDatos.nombreBD,
            baseDatos.motorBD,
            servidor.nombre
        ].join(' ').toLowerCase();
        return texto.includes(busqueda)
            && (!motor || baseDatos.motorBD === motor)
            && (!estado || baseDatos.estado === estado);
    });
    const tabla = $('tablaBasesDatos');

    if (filtradas.length === 0) {
        tabla.innerHTML = `
            <tr>
                <td colspan="6" class="tabla-vacia">
                    <i class="bi bi-database"></i>
                    No se encontraron bases de datos.
                </td>
            </tr>
        `;
    } else {
        tabla.innerHTML = filtradas.map(baseDatos => {
            const activo = baseDatos.estado === 'Activo';
            const claseEstado = activo
                ? 'estado-disponible'
                : 'estado-inactivo';
            const iconoEstado = activo
                ? 'bi-pause-circle'
                : 'bi-play-circle';
            const tituloEstado = activo
                ? 'Desactivar base de datos'
                : 'Activar base de datos';
            const servidor = datosServidor(baseDatos);
            const accionesAdministrador = esAdministrador ? `
                <button class="boton-accion editar"
                        data-accion="editar"
                        data-id="${baseDatos.idBaseDatos}"
                        title="Editar base de datos"
                        aria-label="Editar base de datos">
                    <i class="bi bi-pencil"></i>
                </button>
                <button class="boton-accion cambiar-estado"
                        data-accion="estado"
                        data-id="${baseDatos.idBaseDatos}"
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
                                <i class="bi bi-database"></i>
                            </div>
                            <div>
                                <p class="servidor-nombre">
                                    ${escaparHTML(baseDatos.nombreBD)}
                                </p>
                                <span class="servidor-tipo">
                                    ${escaparHTML(baseDatos.edicion || 'Base de datos')}
                                </span>
                            </div>
                        </div>
                    </td>
                    <td>
                        ${escaparHTML(baseDatos.motorBD)}
                        <span class="sistema-version">
                            Versión ${escaparHTML(baseDatos.version)}
                        </span>
                    </td>
                    <td>
                        ${escaparHTML(servidor.nombre)}
                        <span class="sistema-version">
                            ${escaparHTML(servidor.direccionIP)}
                        </span>
                    </td>
                    <td>
                        <span class="estado estado-inactivo">
                            Sin verificar
                        </span>
                    </td>
                    <td>
                        <span class="estado ${claseEstado}">
                            ${escaparHTML(baseDatos.estado)}
                        </span>
                    </td>
                    <td>
                        <div class="acciones-tabla">
                            <button class="boton-accion"
                                    data-accion="ver"
                                    data-id="${baseDatos.idBaseDatos}"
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
        `Mostrando ${filtradas.length} de ${basesDatos.length} registros`;
    actualizarIndicadores();
}

function mostrarCargando() {
    $('tablaBasesDatos').innerHTML = `
        <tr>
            <td colspan="6" class="tabla-vacia">
                <span class="spinner-border spinner-border-sm me-2"></span>
                Cargando bases de datos...
            </td>
        </tr>
    `;
}

async function cargarDatos() {
    mostrarCargando();
    try {
        const [datosServidores, datosBasesDatos] = await Promise.all([
            solicitar('/servidores'),
            solicitar('/bases-datos')
        ]);
        servidores = Array.isArray(datosServidores)
            ? datosServidores.map(normalizarServidor)
            : [];
        basesDatos = Array.isArray(datosBasesDatos)
            ? datosBasesDatos.map(normalizarBaseDatos)
            : [];
        renderizarTabla();
        return true;
    } catch (error) {
        servidores = [];
        basesDatos = [];
        renderizarTabla();
        if (error.estado !== 401) mostrarNotificacion(error.message);
        return false;
    }
}

function obtenerDatosFormulario() {
    const datos = {};
    campos.forEach(campo => {
        datos[campo] = $(campo).value.trim();
    });
    datos.idServidor = Number(datos.idServidor);
    return datos;
}

function validarFormulario(datos, id) {
    if (
        !datos.nombreBD ||
        !datos.motorBD ||
        !datos.version ||
        !datos.fechaInstalacion
    ) {
        return 'Completa todos los campos obligatorios.';
    }

    const servidor = obtenerServidor(datos.idServidor);

    if (!servidor) return 'Selecciona un servidor registrado.';

    const actual = basesDatos.find(
        baseDatos => baseDatos.idBaseDatos === id
    );

    if (
        servidor.estado !== 'Activo' &&
        servidor.idServidor !== actual?.idServidor
    ) {
        return 'Solo puedes asociar servidores activos.';
    }

    if (datos.fechaInstalacion > fechaHoy()) {
        return 'La fecha de instalación no puede ser futura.';
    }

    const duplicado = basesDatos.some(baseDatos =>
        baseDatos.nombreBD.toLowerCase() === datos.nombreBD.toLowerCase()
        && baseDatos.idServidor === datos.idServidor
        && baseDatos.motorBD === datos.motorBD
        && baseDatos.idBaseDatos !== id
    );

    if (duplicado) {
        return 'Esta base de datos ya se encuentra registrada en el servidor.';
    }

    return '';
}

function establecerFormulario(baseDatos) {
    $('formBD').reset();
    $('idBaseDatos').value = baseDatos.idBaseDatos;
    cargarSelectorServidores(baseDatos.idServidor);
    campos.forEach(campo => {
        if (campo !== 'idServidor' && campo !== 'fechaInstalacion') {
            $(campo).value = baseDatos[campo] ?? '';
        }
    });
    $('idServidor').value = String(baseDatos.idServidor);
    $('fechaInstalacion').value = fechaParaInput(baseDatos.fechaInstalacion);
}

function cambiarEstadoBoton(boton, cargando) {
    boton.disabled = cargando;
    boton.innerHTML = cargando
        ? '<span class="spinner-border spinner-border-sm me-2"></span>Guardando...'
        : '<i class="bi bi-check-lg me-2"></i>Guardar base de datos';
}

$('fechaInstalacion').max = fechaHoy();
$('nuevaBaseDatos').hidden = !esAdministrador;

$('nuevaBaseDatos').addEventListener('click', () => {
    $('formBD').reset();
    $('idBaseDatos').value = '';
    $('tituloModal').textContent = 'Nueva base de datos.';
    $('fechaInstalacion').value = fechaHoy();
    $('estado').value = 'Activo';
    $('mensajeFormulario').textContent = '';
    cargarSelectorServidores();
    modalBD.show();
});

$('formBD').addEventListener('submit', async event => {
    event.preventDefault();
    $('mensajeFormulario').textContent = '';

    if (!esAdministrador) {
        $('mensajeFormulario').textContent =
            'No tienes permisos para realizar esta operación.';
        return;
    }

    const id = Number($('idBaseDatos').value);
    const datos = obtenerDatosFormulario();
    const errorValidacion = validarFormulario(datos, id);

    if (errorValidacion) {
        $('mensajeFormulario').textContent = errorValidacion;
        return;
    }

    const boton = document.querySelector('button[form="formBD"]');
    cambiarEstadoBoton(boton, true);

    try {
        const resultado = await solicitar(
            id ? `/bases-datos/${id}` : '/bases-datos',
            {
                method: id ? 'PUT' : 'POST',
                body: JSON.stringify(datos)
            }
        );
        modalBD.hide();
        await cargarDatos();
        mostrarNotificacion(
            resultado?.mensaje || (id
                ? 'Base de datos actualizada correctamente.'
                : 'Base de datos registrada correctamente.')
        );
    } catch (error) {
        if (error.estado !== 401) {
            $('mensajeFormulario').textContent = error.message;
        }
    } finally {
        cambiarEstadoBoton(boton, false);
    }
});

async function obtenerBaseDatos(id) {
    const baseDatos = await solicitar(`/bases-datos/${id}`);
    return normalizarBaseDatos(baseDatos);
}

async function editarBD(id) {
    if (!esAdministrador) {
        mostrarNotificacion('No tienes permisos para editar bases de datos.');
        return;
    }

    try {
        const [baseDatos, datosServidores] = await Promise.all([
            obtenerBaseDatos(id),
            solicitar('/servidores')
        ]);
        servidores = Array.isArray(datosServidores)
            ? datosServidores.map(normalizarServidor)
            : [];
        establecerFormulario(baseDatos);
        $('tituloModal').textContent = 'Editar base de datos.';
        $('mensajeFormulario').textContent = '';
        modalBD.show();
    } catch (error) {
        if (error.estado !== 401) mostrarNotificacion(error.message);
    }
}

async function verBD(id) {
    try {
        const [baseDatos, monitoreo] = await Promise.all([
            obtenerBaseDatos(id),
            solicitar(`/monitoreo-bd/${id}`)
        ]);
        const servidor = datosServidor(baseDatos);
        const detalles = [
            ['Nombre de la base de datos', baseDatos.nombreBD],
            ['Motor de base de datos', baseDatos.motorBD],
            ['Versión', baseDatos.version],
            ['Edición', baseDatos.edicion],
            ['Servidor asociado', servidor.nombre],
            ['Dirección IP', servidor.direccionIP],
            ['Fecha de instalación', fechaParaMostrar(baseDatos.fechaInstalacion)],
            ['Fecha de registro', fechaParaMostrar(baseDatos.fechaRegistro)],
            ['Estado administrativo', baseDatos.estado],
            ['Disponibilidad', monitoreo.disponibilidad || 'Sin verificar']
        ];
        $('detalleBD').innerHTML = detalles.map(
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
                        ${escaparHTML(baseDatos.descripcion || 'Sin descripción')}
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
            'No tienes permisos para cambiar el estado de bases de datos.'
        );
        return;
    }

    const baseDatos = basesDatos.find(
        registro => registro.idBaseDatos === id
    );

    if (!baseDatos) {
        mostrarNotificacion('La base de datos solicitada no fue encontrada.');
        return;
    }

    const nuevoEstado = baseDatos.estado === 'Activo'
        ? 'Inactivo'
        : 'Activo';
    const accion = nuevoEstado === 'Activo' ? 'activar' : 'desactivar';
    const confirmar = window.confirm(
        `¿Deseas ${accion} la base de datos ${baseDatos.nombreBD}?`
    );

    if (!confirmar) return;

    try {
        const resultado = await solicitar(
            `/bases-datos/${id}/estado`,
            {
                method: 'PATCH',
                body: JSON.stringify({ estado: nuevoEstado })
            }
        );
        await cargarDatos();
        mostrarNotificacion(
            resultado?.mensaje || 'Estado actualizado correctamente.'
        );
    } catch (error) {
        if (error.estado !== 401) mostrarNotificacion(error.message);
    }
}

$('tablaBasesDatos').addEventListener('click', event => {
    const boton = event.target.closest('button[data-accion]');
    if (!boton) return;
    const id = Number(boton.dataset.id);
    if (boton.dataset.accion === 'ver') verBD(id);
    if (boton.dataset.accion === 'editar') editarBD(id);
    if (boton.dataset.accion === 'estado') cambiarEstado(id);
});

$('buscarBD').addEventListener('input', renderizarTabla);
$('filtroMotor').addEventListener('change', renderizarTabla);
$('filtroEstado').addEventListener('change', renderizarTabla);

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

cargarDatos();
