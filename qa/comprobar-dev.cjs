const objetivos = [
    ['Backend DEV', 'http://127.0.0.1:3000/api/health'],
    ['Frontend DEV', 'http://127.0.0.1:5501/']
];

async function comprobar([servicio, url]) {
    try {
        const respuesta = await fetch(url, { signal: AbortSignal.timeout(5000) });
        console.log(servicio + ': HTTP ' + respuesta.status);
        return respuesta.ok;
    } catch (error) {
        console.log(servicio + ': ' + (error.cause?.code || error.name));
        return false;
    }
}

Promise.all(objetivos.map(comprobar)).then(async ([backend, frontend]) => {
    if (backend) {
        const respuesta = await fetch('http://127.0.0.1:3000/api/auth/login', {
            method: 'OPTIONS',
            headers: { Origin: 'http://127.0.0.1:5502', 'Access-Control-Request-Method': 'POST' },
            signal: AbortSignal.timeout(5000)
        });
        const bloqueado = !respuesta.headers.has('access-control-allow-origin');
        console.log('DEV no autoriza el origen QA: ' + bloqueado);
        if (!bloqueado) process.exitCode = 1;
    }
    if (!backend || !frontend) process.exitCode = 1;
}).catch(error => {
    console.log('Comprobación DEV: ' + (error.cause?.code || error.name));
    process.exitCode = 1;
});
