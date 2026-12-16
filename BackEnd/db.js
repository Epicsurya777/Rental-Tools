const mysql = require('mysql2');
const { database, validateConfig } = require('./config');

validateConfig();

const db = mysql.createPool({
    ...database,
    allowPublicKeyRetrieval: true,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

module.exports = db;
