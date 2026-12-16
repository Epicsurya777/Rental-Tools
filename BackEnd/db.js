const fs = require('fs');
const path = require('path');
const mysql = require('mysql2');
const { database, validateConfig } = require('./config');

validateConfig();

const db = mysql.createPool({
    ...database,
    ssl: {
        ca: fs.readFileSync(path.join(__dirname, 'certs', 'tidb-ca.pem'))
    },
    allowPublicKeyRetrieval: true,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

module.exports = db;
