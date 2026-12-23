const fechaActual = document.getElementById('fechaActual');

fechaActual.textContent = new Date().toLocaleDateString('es-PE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
});

const sidebar = document.getElementById('sidebar');
const botonMenu = document.getElementById('botonMenu');
const sidebarOverlay = document.getElementById('sidebarOverlay');

function cerrarMenu() {
    sidebar.classList.remove('abierto');
    sidebarOverlay.classList.remove('visible');
    botonMenu.setAttribute('aria-expanded', 'false');
}

botonMenu.addEventListener('click', () => {

    const abierto = sidebar.classList.toggle('abierto');

    sidebarOverlay.classList.toggle('visible', abierto);

    botonMenu.setAttribute('aria-expanded', String(abierto));

});

sidebarOverlay.addEventListener('click', cerrarMenu);

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        cerrarMenu();
    }
});

const $ = id => document.getElementById(id);
const sesionDashboard = sessionStorage.getItem('abc_sesion_activa');
let graficoRendimiento;
let graficoEstado;
let consultaRendimiento;
let resumenEnCurso = false;
let sesionExpirada = false;

async function consultarDashboard(ruta, signal) {
    let respuesta;
    try {
        respuesta = await fetch(`http://${window.location.hostname}:3000/api/dashboard${ruta}`, {
            credentials: 'include',
            cache: 'no-store',
            signal
        });
    } catch (error) {
        if (signal?.aborted) throw error;
        throw new Error('No se pudo conectar con el backend.');
    }

    if (respuesta.status === 401) {
        sesionExpirada = true;
        window.finalizarSesion();
        throw new Error('La sesión expiró.');
    }

    const datos = await respuesta.json().catch(() => null);
    if (!respuesta.ok || !datos) {
        throw new Error(datos?.mensaje || 'No se pudo consultar el dashboard.');
    }
    return datos;
}

function porcentaje(valor) {
    return valor == null ? '—' : Number(valor).toLocaleString('es-PE', {
        maximumFractionDigits: 2
    }) + '%';
}

function escaparHTML(valor) {
    const caracteres = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(valor ?? '').replace(/[&<>"']/g, caracter => caracteres[caracter]);
}

function renderizarResumen(datos) {
    const descripcion = conteo =>
        `${conteo.disponibles} disponibles · ${conteo.noDisponibles} no disponibles · ${conteo.sinVerificar} sin verificar`;

    $('servidoresDashboard').textContent = datos.servidores.total;
    $('basesDashboard').textContent = datos.basesDatos.total;
    $('estadoServidoresDashboard').textContent = descripcion(datos.servidores);
    $('estadoBasesDashboard').textContent = descripcion(datos.basesDatos);
    $('disponibilidadDashboard').textContent = porcentaje(datos.disponibilidad);
    $('detalleDisponibilidadDashboard').textContent = datos.disponibilidad == null
        ? 'Sin recursos con mediciones verificables'
        : (datos.procedenciaVerificada ? 'Entre recursos medidos por el recolector' : 'Disponibilidad estimada por evidencia indirecta');
    $('alertasDashboard').textContent = datos.alertas.activas;
    $('contadorAlertasDashboard').textContent = datos.alertas.activas;
    $('criticasDashboard').textContent = `${datos.alertas.criticas} de severidad alta`;

    const { total, disponibles, noDisponibles, sinVerificar } = datos.estado;
    $('totalRecursosDashboard').textContent = total;
    $('disponiblesDashboard').textContent = disponibles;
    $('noDisponiblesDashboard').textContent = noDisponibles;
    $('sinVerificarDashboard').textContent = sinVerificar;
    if (graficoEstado) {
        graficoEstado.data.datasets[0].data = [disponibles, noDisponibles, sinVerificar];
        graficoEstado.update('none');
    }

    const clases = {
        Disponible: 'estado-disponible',
        'No disponible': 'estado-critico',
        'Sin verificar': 'estado-bajo'
    };
    $('tablaServidoresDashboard').innerHTML = datos.listaServidores.map(servidor => `
        <tr>
            <td>${escaparHTML(servidor.nombreServidor)}</td>
            <td>${escaparHTML(servidor.direccionIP)}</td>
            <td>${porcentaje(servidor.cpu)}</td>
            <td>${porcentaje(servidor.memoriaRAM)}</td>
            <td>${porcentaje(servidor.almacenamiento)}</td>
            <td><span class="estado ${clases[servidor.disponibilidad] || 'estado-bajo'}">${escaparHTML(servidor.disponibilidad)}</span></td>
        </tr>
    `).join('') || '<tr><td colspan="6">No hay servidores registrados.</td></tr>';

    const estilos = {
        Alta: ['alta', 'bi-exclamation-circle', 'critico'],
        Media: ['media', 'bi-exclamation-triangle', 'advertencia'],
        Baja: ['baja', 'bi-info-circle', 'bajo']
    };
    $('incidenciasDashboard').innerHTML = datos.incidencias.map(alerta => {
        const [color, icono, clase] = estilos[alerta.severidad] || estilos.Baja;
        return `
            <div class="alerta-fila">
                <div class="alerta-icono alerta-${color}"><i class="bi ${icono}"></i></div>
                <div class="flex-grow-1">
                    <p>${escaparHTML(alerta.tipoAlerta)}</p>
                    <small>${escaparHTML(alerta.nombreRecurso)} · ${escaparHTML(alerta.descripcion)}</small>
                </div>
                <span class="estado estado-${clase}">${escaparHTML(alerta.severidad)}</span>
            </div>`;
    }).join('') || '<p class="text-secondary mb-0">No hay incidencias registradas.</p>';
}

function mostrarEstadoDashboard(mensaje) {
    $('estadoDashboard').textContent = mensaje;
    $('estadoDashboard').classList.toggle('d-none', !mensaje);
}

async function cargarResumenDashboard() {
    if (resumenEnCurso) return;
    resumenEnCurso = true;
    try {
        renderizarResumen(await consultarDashboard('/resumen'));
        mostrarEstadoDashboard('');
    } catch (error) {
        mostrarEstadoDashboard(error.message);
    } finally {
        resumenEnCurso = false;
    }
}

async function cargarRendimiento(cambio = false) {
    consultaRendimiento?.abort();
    const controlador = new AbortController();
    consultaRendimiento = controlador;
    const { signal } = controlador;
    const periodo = $('periodoGrafico').value;
    if (cambio && graficoRendimiento) {
        graficoRendimiento.data.labels = [];
        graficoRendimiento.data.datasets.forEach(dataset => { dataset.data = []; });
        graficoRendimiento.update('none');
        $('estadoRendimiento').textContent = 'Cargando rendimiento…';
    }
    try {
        const datos = await consultarDashboard(`/rendimiento?periodo=${periodo}`, signal);
        if (signal.aborted) return;
        const serie = datos.serie;
        const hayDatos = serie.some(punto =>
            ['cpu', 'ram', 'almacenamiento'].some(metrica => punto[metrica] != null));
        $('estadoRendimiento').textContent = !hayDatos
            ? 'Sin mediciones identificables para este periodo.'
            : (!graficoRendimiento ? 'No se pudo cargar Chart.js.' :
                (datos.procedenciaVerificada ? '' : 'Procedencia estimada por evidencia indirecta.'));
        if (!graficoRendimiento) return;

        const formato = periodo === '24'
            ? { hour: '2-digit', minute: '2-digit' }
            : { day: '2-digit', month: 'short' };
        graficoRendimiento.data.labels = serie.map(punto =>
            new Date(punto.fecha).toLocaleString('es-PE', formato));
        ['cpu', 'ram', 'almacenamiento'].forEach((metrica, indice) => {
            graficoRendimiento.data.datasets[indice].data = serie.map(punto => punto[metrica]);
        });
        graficoRendimiento.update('none');
    } catch (error) {
        if (!signal.aborted) $('estadoRendimiento').textContent = error.message;
    } finally {
        if (!signal.aborted) consultaRendimiento = null;
    }
}

if (typeof Chart !== 'undefined') {

    Chart.defaults.font.family = 'Inter, sans-serif';
    Chart.defaults.font.size = 12;
    Chart.defaults.color = '#777777';

    graficoRendimiento = new Chart(
        document.getElementById('graficoRendimiento'),
        {
            type: 'line',

            data: {
                labels: [],

                datasets: [
                    {
                        label: 'CPU',
                        data: [],
                        borderColor: '#00543d',
                        backgroundColor: '#00543d',
                        borderWidth: 2,
                        tension: 0.4,
                        pointRadius: 2,
                        pointHoverRadius: 5
                    },
                    {
                        label: 'RAM',
                        data: [],
                        borderColor: '#86a9e2',
                        backgroundColor: '#86a9e2',
                        borderWidth: 2,
                        tension: 0.4,
                        pointRadius: 2,
                        pointHoverRadius: 5
                    },
                    {
                        label: 'Disco',
                        data: [],
                        borderColor: '#d69bcc',
                        backgroundColor: '#d69bcc',
                        borderWidth: 2,
                        tension: 0.4,
                        pointRadius: 2,
                        pointHoverRadius: 5
                    }
                ]
            },

            options: {
                responsive: true,
                maintainAspectRatio: false,

                interaction: {
                    mode: 'index',
                    intersect: false
                },

                plugins: {
                    legend: {
                        position: 'bottom',
                        labels: {
                            usePointStyle: true,
                            pointStyle: 'circle',
                            padding: 24
                        }
                    },

                    tooltip: {
                        callbacks: {
                            label: (context) =>
                                `${context.dataset.label}: ${context.parsed.y}%`
                        }
                    }
                },

                scales: {
                    y: {
                        min: 0,
                        max: 100,

                        ticks: {
                            stepSize: 25,
                            callback: (valor) => valor + '%'
                        },

                        grid: {
                            color: '#eeeeee'
                        },

                        border: {
                            display: false
                        }
                    },

                    x: {
                        grid: {
                            display: false
                        },

                        border: {
                            display: false
                        }
                    }
                }
            }
        }
    );

    graficoEstado = new Chart(document.getElementById('graficoEstado'), {

        type: 'doughnut',

        data: {
            labels: ['Disponibles', 'No disponibles', 'Sin verificar'],

            datasets: [
                {
                    data: [],
                    backgroundColor: ['#00543d', '#ffbbfc', '#6c757d'],
                    borderWidth: 0,
                    hoverOffset: 4,
                    spacing: 4,
                    borderRadius: 5
                }
            ]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '80%',

            plugins: {
                legend: {
                    display: false
                }
            }
        }

    });

} else {

    document.querySelector('.contenedor-grafico').textContent =
        'No se pudo cargar Chart.js. Verifica tu conexión a Internet.';

    document.querySelector('.grafico-estado').textContent =
        'Gráfico no disponible.';

}

$('periodoGrafico').addEventListener('change', () => {
    if (sesionDashboard && !sesionExpirada) cargarRendimiento(true);
});

if (sesionDashboard) {
    mostrarEstadoDashboard('Cargando resumen…');
    $('estadoRendimiento').textContent = 'Cargando rendimiento…';
    cargarResumenDashboard();
    cargarRendimiento();

    setInterval(() => {
        if (sesionExpirada || document.hidden) return;
        cargarResumenDashboard();
        if (!consultaRendimiento) cargarRendimiento();
    }, 30000);
}
