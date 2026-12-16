function query(db, sql) {
    return new Promise((resolve, reject) => {
        db.query(sql, (error, result) => {
            if (error) {
                reject(error);
                return;
            }

            resolve(result);
        });
    });
}

async function ensureTrackingSchema(db) {
    const columns = await query(db, 'SHOW COLUMNS FROM bookings');
    const existingColumns = new Set(columns.map(column => column.Field));

    if (!existingColumns.has('destination_latitude')) {
        await query(
            db,
            'ALTER TABLE bookings ADD COLUMN destination_latitude DECIMAL(10,7) NULL'
        );
    }

    if (!existingColumns.has('destination_longitude')) {
        await query(
            db,
            'ALTER TABLE bookings ADD COLUMN destination_longitude DECIMAL(10,7) NULL'
        );
    }

    if (!existingColumns.has('quantity')) {
        await query(
            db,
            'ALTER TABLE bookings ADD COLUMN quantity INT UNSIGNED NOT NULL DEFAULT 1'
        );
    }

    await query(db, `
        CREATE TABLE IF NOT EXISTS booking_tracking_locations (
            booking_id BIGINT UNSIGNED NOT NULL,
            seller_id BIGINT UNSIGNED NOT NULL,
            latitude DECIMAL(10,7) NOT NULL,
            longitude DECIMAL(10,7) NOT NULL,
            updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            is_active TINYINT(1) NOT NULL DEFAULT 1,
            PRIMARY KEY (booking_id),
            KEY idx_booking_tracking_seller_id (seller_id),
            CONSTRAINT fk_booking_tracking_booking
                FOREIGN KEY (booking_id) REFERENCES bookings (booking_id)
                ON DELETE CASCADE,
            CONSTRAINT fk_booking_tracking_seller
                FOREIGN KEY (seller_id) REFERENCES users (user_id)
                ON DELETE CASCADE
        ) ENGINE=InnoDB
    `);

    const trackingColumns = await query(
        db,
        'SHOW COLUMNS FROM booking_tracking_locations'
    );
    const trackingColumnMap = new Map(
        trackingColumns.map(column => [column.Field, column])
    );

    if (!trackingColumnMap.has('is_active')) {
        await query(
            db,
            'ALTER TABLE booking_tracking_locations ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1'
        );
    }

    const updatedAtColumn = trackingColumnMap.get('updated_at');
    if (updatedAtColumn && /on update/i.test(updatedAtColumn.Extra || '')) {
        await query(
            db,
            'ALTER TABLE booking_tracking_locations MODIFY COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP'
        );
    }
}

module.exports = ensureTrackingSchema;
