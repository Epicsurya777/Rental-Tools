const assert = require('node:assert/strict');
const { test } = require('node:test');
const ensureCoreSchema = require('../core-schema');

function createSchemaDatabase() {
    const statements = [];
    const columns = {
        tools: new Set([
            'tool_id',
            'seller_id',
            'name',
            'category',
            'description',
            'hourly_rate',
            'image_url',
            'status',
            'created_at'
        ]),
        payments: new Set([
            'payment_id',
            'booking_id',
            'amount',
            'payment_method',
            'status'
        ])
    };

    return {
        statements,
        query(sql, callback) {
            statements.push(sql);

            const showColumns = sql.match(/^SHOW COLUMNS FROM (tools|payments)$/);
            if (showColumns) {
                const table = showColumns[1];
                return callback(null, [...columns[table]].map(Field => ({ Field })));
            }

            const addColumn = sql.match(/^ALTER TABLE (tools|payments) ADD COLUMN (\w+)/);
            if (addColumn) {
                columns[addColumn[1]].add(addColumn[2]);
            }

            callback(null, {});
        }
    };
}

test('core schema creates dependencies in order and safely adds legacy columns', async () => {
    const db = createSchemaDatabase();

    await ensureCoreSchema(db);
    await ensureCoreSchema(db);

    const createStatements = db.statements.filter(sql => /CREATE TABLE IF NOT EXISTS/.test(sql));
    const createdTables = createStatements.map(sql => {
        const match = sql.match(/CREATE TABLE IF NOT EXISTS (\w+)/);
        return match && match[1];
    });

    assert.deepEqual(createdTables, [
        'users', 'tools', 'bookings', 'payments',
        'users', 'tools', 'bookings', 'payments'
    ]);
    assert.ok(createStatements.every(sql => /FOREIGN KEY/.test(sql) || /users/.test(sql)));
    assert.equal(
        db.statements.filter(sql => /^ALTER TABLE tools ADD COLUMN/.test(sql)).length,
        3
    );
    assert.equal(
        db.statements.filter(sql => /^ALTER TABLE payments ADD COLUMN/.test(sql)).length,
        1
    );
    assert.equal(db.statements.some(sql => /^\s*(DROP|TRUNCATE|DELETE)\b/i.test(sql)), false);
});
