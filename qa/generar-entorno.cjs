const { randomBytes } = require('node:crypto');
const { writeFileSync } = require('node:fs');
const { resolve } = require('node:path');

const destino = resolve(__dirname, '../.env.qa');
const variables = {
    QA_MYSQL_ROOT_PASSWORD: randomBytes(24).toString('hex'),
    QA_MYSQL_PASSWORD: randomBytes(24).toString('hex'),
    QA_JWT_SECRET: randomBytes(48).toString('hex'),
    QA_ADMIN_PASSWORD: randomBytes(24).toString('hex'),
    QA_OPERADOR_PASSWORD: randomBytes(24).toString('hex')
};

try {
    writeFileSync(destino, Object.entries(variables).map(([k, v]) => k + '=' + v).join('\n') + '\n',
        { mode: 0o600, flag: 'wx' });
    console.log('Se creó .env.qa con valores exclusivos de QA.');
} catch (error) {
    if (error.code !== 'EEXIST') throw error;
    console.log('Se conserva el archivo .env.qa existente.');
}
