const assert = require('node:assert/strict');
const { test } = require('node:test');
const ensureTrackingSchema = require('../tracking-schema');

function createSchemaDatabase() {
    const statements = [];
    return {
        statements,
        query(sql, callback) {
            statements.push(sql);
            if (sql === 'SHOW COLUMNS FROM bookings') {
                return callback(null, [
                    { Field: 'destination_latitude' },
                    { Field: 'destination_longitude' },
                    { Field: 'quantity' }
                ]);
            }
            if (sql === 'SHOW COLUMNS FROM booking_tracking_locations') {
                return callback(null, [
                    { Field: 'updated_at', Extra: '' },
                    { Field: 'is_active', Extra: '' }
                ]);
            }
            callback(null, {});
        }
    };
}

test('tracking schema does not create a Base64 image column', async () => {
    const db = createSchemaDatabase();
    await ensureTrackingSchema(db);

    assert.equal(
        db.statements.some(sql => /image_data|MEDIUMTEXT/.test(sql)),
        false
    );
});
