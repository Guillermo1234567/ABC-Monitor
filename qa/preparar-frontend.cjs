const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const carpeta = path.resolve(__dirname, 'frontend');
const scripts = path.join(carpeta, 'js');
for (const archivo of fs.readdirSync(scripts).filter(nombre => nombre.endsWith('.js'))) {
    const destino = path.join(scripts, archivo);
    const codigo = fs.readFileSync(destino, 'utf8');
    const origen = 'http://${window.location.hostname}:3000/api';
    assert.ok(codigo.includes(origen), 'URL de DEV esperada en ' + archivo);
    const preparado = codigo.replaceAll(origen, 'http://127.0.0.1:3001/qa-api');
    assert.doesNotMatch(preparado, /:3000\b/);
    fs.writeFileSync(destino, preparado);
}

const etiqueta = '<span class="badge text-bg-warning" aria-label="Ambiente de pruebas">QA</span>';
for (const pagina of fs.readdirSync(carpeta).filter(nombre => nombre.endsWith('.html'))) {
    const destino = path.join(carpeta, pagina);
    const html = fs.readFileSync(destino, 'utf8');
    const ubicacion = pagina === 'index.html' ? '<form id="formLogin">' : '<span class="etiqueta-demo">';
    assert.ok(html.includes(ubicacion), 'Falta el punto de inserción en ' + pagina);
    fs.writeFileSync(destino, html.replace(ubicacion, etiqueta + '\n' + ubicacion));
}
