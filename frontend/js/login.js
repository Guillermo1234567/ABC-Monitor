const correo = document.getElementById('correo');
const contrasena = document.getElementById('contrasena');
const verContrasena = document.getElementById('verContrasena');
const formLogin = document.getElementById('formLogin');
const mensajeLogin = document.getElementById('mensajeLogin');
const botonLogin = formLogin.querySelector('button[type="submit"]');

const API_URL = `http://${window.location.hostname}:3000/api`;

verContrasena.addEventListener('click', () => {
    const mostrar = contrasena.type === 'password';

    contrasena.type = mostrar ? 'text' : 'password';

    verContrasena.innerHTML = mostrar
        ? '<i class="bi bi-eye-slash"></i>'
        : '<i class="bi bi-eye"></i>';

    verContrasena.setAttribute(
        'aria-label',
        mostrar ? 'Ocultar contraseña' : 'Mostrar contraseña'
    );
});

formLogin.addEventListener('submit', async (event) => {
    event.preventDefault();

    mensajeLogin.textContent = '';
    mensajeLogin.className = 'small mt-3';

    botonLogin.disabled = true;
    botonLogin.innerHTML = `
        <span class="spinner-border spinner-border-sm me-2"></span>
        Verificando credenciales...
    `;

    try {
        const respuesta = await fetch(`${API_URL}/auth/login`, {
            credentials: 'include',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                correo: correo.value.trim(),
                contrasena: contrasena.value
            })
        });

        const datos = await respuesta.json();

        if (!respuesta.ok) {
            mensajeLogin.classList.add('text-danger');
            mensajeLogin.textContent = datos.mensaje;
            return;
        }

        sessionStorage.removeItem('abc_token');
        sessionStorage.setItem('abc_sesion_activa', '1');
        sessionStorage.setItem(
            'abc_usuario',
            JSON.stringify(datos.usuario)
        );

        mensajeLogin.classList.add('text-success');
        mensajeLogin.textContent = 'Inicio de sesión exitoso';

        window.location.href = 'dashboard.html';

    } catch (error) {
        mensajeLogin.classList.add('text-danger');
        mensajeLogin.textContent =
            'No se pudo conectar con el servidor. Intente nuevamente.';
    } finally {
        botonLogin.disabled = false;
        botonLogin.innerHTML = `
            Iniciar sesión
            <i class="bi bi-arrow-right ms-2"></i>
        `;
    }
});
