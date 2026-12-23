
(() => {
    const API_URL = `http://${window.location.hostname}:3000/api`;
    const sesion = sessionStorage.getItem('abc_sesion_activa');
    let cerrando = false;

    function finalizarSesion() {
        sessionStorage.removeItem('abc_token');
        sessionStorage.removeItem('abc_sesion_activa');
        sessionStorage.removeItem('abc_usuario');
        window.location.replace('index.html');
    }

    async function cerrarSesion() {
        if (cerrando) return;
        cerrando = true;
        try {
            const respuesta = await fetch(`${API_URL}/auth/logout`, {
                method: 'POST',
                credentials: 'include'
            });
            if (!respuesta.ok) throw new Error();
            finalizarSesion();
        } catch {
            window.alert('No se pudo confirmar el cierre de sesión. Vuelve a intentarlo cuando se restablezca la conexión.');
        } finally {
            cerrando = false;
        }
    }

    window.cerrarSesion = cerrarSesion;
    window.finalizarSesion = finalizarSesion;

    if (!sesion) {
        finalizarSesion();
        return;
    }

    async function verificarSesion() {
        try {
            const respuesta = await fetch(`${API_URL}/auth/perfil`, {
                credentials: 'include',
                cache: 'no-store'
            });

            if (respuesta.status === 401) finalizarSesion();
        } catch {}
    }

    function mostrarUsuario() {
        try {
            const usuario = JSON.parse(
                sessionStorage.getItem('abc_usuario')
            );

            if (!usuario || !usuario.nombre || !usuario.rol) {
                finalizarSesion();
                return;
            }

            const iniciales = usuario.nombre
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map(palabra => palabra.charAt(0))
                .join('')
                .toUpperCase();

            document.querySelectorAll('.avatar').forEach(avatar => {
                avatar.textContent = iniciales;
            });

            document.querySelectorAll('.perfil-usuario p').forEach(nombre => {
                nombre.textContent = usuario.nombre;
            });

            document.querySelectorAll('.perfil-usuario small').forEach(rol => {
                rol.textContent = usuario.rol;
            });

            document.querySelectorAll(
                '.sidebar-footer a[href="index.html"]'
            ).forEach(boton => {
                boton.addEventListener('click', (event) => {
                    event.preventDefault();
                    cerrarSesion();
                });
            });

        } catch {
            finalizarSesion();
        }
    }

    verificarSesion();

    document.addEventListener('DOMContentLoaded', mostrarUsuario);
    window.addEventListener('online', verificarSesion);

    window.addEventListener('pageshow', (event) => {
        if (event.persisted) {
            verificarSesion();
        }
    });
})();
