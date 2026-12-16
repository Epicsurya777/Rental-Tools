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

const TABLE_STATEMENTS = [
    `
        CREATE TABLE IF NOT EXISTS users (
            user_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            full_name VARCHAR(120) NOT NULL,
            email VARCHAR(255) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            role VARCHAR(16) NOT NULL DEFAULT 'buyer',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (user_id),
            UNIQUE KEY uq_users_email (email)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `,
    `
        CREATE TABLE IF NOT EXISTS tools (
            tool_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            seller_id BIGINT UNSIGNED NOT NULL,
            name VARCHAR(255) NOT NULL,
            category VARCHAR(255) NULL,
            description TEXT NULL,
            hourly_rate DECIMAL(12,2) NOT NULL DEFAULT 0.00,
            image_url VARCHAR(2048) NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'available',
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            listing_type VARCHAR(16) NOT NULL DEFAULT 'rent',
            sale_price DECIMAL(12,2) NULL,
            quantity INT UNSIGNED NOT NULL DEFAULT 1,
            PRIMARY KEY (tool_id),
            KEY idx_tools_seller_id (seller_id),
            KEY idx_tools_status (status),
            CONSTRAINT fk_tools_seller
                FOREIGN KEY (seller_id) REFERENCES users (user_id)
                ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `,
    `
        CREATE TABLE IF NOT EXISTS bookings (
            booking_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            tool_id BIGINT UNSIGNED NOT NULL,
            renter_id BIGINT UNSIGNED NOT NULL,
            start_at DATETIME NOT NULL,
            end_at DATETIME NOT NULL,
            total_amount DECIMAL(10,2) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            quantity INT UNSIGNED NOT NULL DEFAULT 1,
            destination_latitude DECIMAL(10,7) NULL,
            destination_longitude DECIMAL(10,7) NULL,
            created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (booking_id),
            KEY idx_bookings_tool_status_time (tool_id, status, start_at, end_at),
            KEY idx_bookings_renter_created (renter_id, created_at),
            CONSTRAINT fk_bookings_tool
                FOREIGN KEY (tool_id) REFERENCES tools (tool_id)
                ON DELETE RESTRICT,
            CONSTRAINT fk_bookings_renter
                FOREIGN KEY (renter_id) REFERENCES users (user_id)
                ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `,
    `
        CREATE TABLE IF NOT EXISTS payments (
            payment_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            booking_id BIGINT UNSIGNED NOT NULL,
            amount DECIMAL(10,2) NOT NULL,
            payment_method VARCHAR(100) NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'pending',
            paid_at DATETIME NULL,
            PRIMARY KEY (payment_id),
            UNIQUE KEY uq_payments_booking_id (booking_id),
            CONSTRAINT fk_payments_booking
                FOREIGN KEY (booking_id) REFERENCES bookings (booking_id)
                ON DELETE RESTRICT
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `
];

async function addMissingColumns(db, table, columns) {
    const existingColumns = await query(db, `SHOW COLUMNS FROM ${table}`);
    const existingNames = new Set(existingColumns.map(column => column.Field));

    for (const [name, definition] of columns) {
        if (!existingNames.has(name)) {
            await query(db, `ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
        }
    }
}

async function ensureCoreSchema(db) {
    for (const statement of TABLE_STATEMENTS) {
        await query(db, statement);
    }

    await addMissingColumns(db, 'tools', [
        ['listing_type', "VARCHAR(16) NOT NULL DEFAULT 'rent'"],
        ['sale_price', 'DECIMAL(12,2) NULL'],
        ['quantity', 'INT UNSIGNED NOT NULL DEFAULT 1']
    ]);
    await addMissingColumns(db, 'payments', [
        ['paid_at', 'DATETIME NULL']
    ]);
}

module.exports = ensureCoreSchema;
