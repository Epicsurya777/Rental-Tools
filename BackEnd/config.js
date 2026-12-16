const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '.env') });

function required(name) {
    const value = process.env[name];
    if (value === undefined || value.trim() === '') {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value.trim();
}

function validateConfig() {
    const jwtSecret = required('JWT_SECRET');
    if (Buffer.byteLength(jwtSecret, 'utf8') < 32) {
        throw new Error('JWT_SECRET must be at least 32 bytes');
    }

    required('MYSQL_HOST');
    required('MYSQL_USER');
    required('MYSQL_DATABASE');
    if (process.env.MYSQL_PASSWORD === undefined) {
        throw new Error('Missing required environment variable: MYSQL_PASSWORD');
    }

    const port = Number(process.env.PORT || 5000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('PORT must be a valid TCP port');
    }

    const mysqlPort = Number(process.env.MYSQL_PORT || 3306);
    if (!Number.isInteger(mysqlPort) || mysqlPort < 1 || mysqlPort > 65535) {
        throw new Error('MYSQL_PORT must be a valid TCP port');
    }
}

const database = {
    host: process.env.MYSQL_HOST,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE,
    port: Number(process.env.MYSQL_PORT || 3306)
};

module.exports = {
    database,
    getJwtSecret: () => required('JWT_SECRET'),
    getPort: () => Number(process.env.PORT || 5000),
    validateConfig
};
