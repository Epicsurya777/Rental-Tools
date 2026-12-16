const express = require('express');
const db = require('./db');
const authenticate = require('./auth-middleware');

const router = express.Router();
const LOCATION_STALE_AFTER_MS = 30000;

function parseCoordinates(latitudeValue, longitudeValue) {
    const hasLatitude = latitudeValue !== null && latitudeValue !== undefined;
    const hasLongitude = longitudeValue !== null && longitudeValue !== undefined;

    if (!hasLatitude && !hasLongitude) {
        return { latitude: null, longitude: null, valid: true };
    }

    if (
        !hasLatitude ||
        !hasLongitude ||
        (typeof latitudeValue !== 'number' && typeof latitudeValue !== 'string') ||
        (typeof longitudeValue !== 'number' && typeof longitudeValue !== 'string') ||
        String(latitudeValue).trim() === '' ||
        String(longitudeValue).trim() === ''
    ) {
        return { latitude: null, longitude: null, valid: false };
    }

    const latitude = Number(latitudeValue);
    const longitude = Number(longitudeValue);
    const valid = Number.isFinite(latitude) &&
        Number.isFinite(longitude) &&
        latitude >= -90 && latitude <= 90 &&
        longitude >= -180 && longitude <= 180;

    return { latitude, longitude, valid };
}

// Create rental booking
router.post('/', async (req, res) => {
    const user = authenticate(req, res, ['buyer', 'both']);
    if (!user) return;

    const {
        tool_id,
        quantity: requestedQuantity = 1,
        start_at,
        end_at,
        destination_latitude,
        destination_longitude
    } = req.body || {};
    const toolId = Number(tool_id);
    const quantity = Number(requestedQuantity);
    const destination = parseCoordinates(destination_latitude, destination_longitude);

    const start = new Date(start_at);
    const end = new Date(end_at);

    if (
        !Number.isSafeInteger(toolId) ||
        toolId <= 0 ||
        !Number.isSafeInteger(quantity) ||
        quantity < 1 ||
        !Number.isFinite(start.getTime()) ||
        !Number.isFinite(end.getTime()) ||
        start <= new Date() ||
        end <= start ||
        !destination.valid ||
        ((destination_latitude == null) !== (destination_longitude == null))
    ) {
        return res.status(400).json({
            message: 'Invalid tool, booking dates, or destination coordinates'
        });
    }

    db.getConnection((connectionError, connection) => {
        if (connectionError) {
            console.error('Booking database connection failed:', connectionError.message);
            return res.status(500).json({ message: 'Booking failed' });
        }

        const fail = (status, message, error) => {
            if (error) console.error('Booking transaction failed:', error.message);
            connection.rollback(rollbackError => {
                if (rollbackError) console.error('Booking rollback failed:', rollbackError.message);
                connection.release();
                res.status(status).json({ message });
            });
        };

        connection.beginTransaction(transactionError => {
            if (transactionError) {
                console.error('Could not start booking transaction:', transactionError.message);
                connection.release();
                return res.status(500).json({ message: 'Booking failed' });
            }

            connection.query(
                `SELECT tool_id, hourly_rate, quantity, listing_type, status
                 FROM tools WHERE tool_id = ? FOR UPDATE`,
                [toolId],
                (toolError, tools) => {
                    if (toolError) return fail(500, 'Booking failed', toolError);
                    if (!tools.length || tools[0].status !== 'available') {
                        return fail(404, 'Tool unavailable');
                    }

                    const tool = tools[0];
                    if ((tool.listing_type || 'rent') === 'sale') {
                        return fail(409, 'Sale-only listings cannot be rented');
                    }

                    const availableQuantity = tool.quantity == null ? 1 : Number(tool.quantity);
                    if (!Number.isSafeInteger(availableQuantity) || availableQuantity < 1) {
                        return fail(409, 'Tool has no available stock');
                    }
                    if (quantity > availableQuantity) {
                        return fail(409, 'Requested quantity exceeds available stock');
                    }

                    connection.query(
                        `SELECT COALESCE(SUM(quantity), 0) AS reserved_quantity
                         FROM bookings
                         WHERE tool_id = ?
                           AND status IN ('pending', 'confirmed')
                           AND start_at < ?
                           AND end_at > ?`,
                        [toolId, end, start],
                        (bookingError, reservationRows) => {
                            if (bookingError) return fail(500, 'Booking failed', bookingError);

                            const reservedQuantity = Number(reservationRows[0].reserved_quantity) || 0;
                            if (reservedQuantity + quantity > availableQuantity) {
                                return fail(409, 'Not enough units are available for this time');
                            }

                            const hours = Math.ceil((end - start) / (1000 * 60 * 60));
                            const total = hours * Number(tool.hourly_rate) * quantity;
                            if (!Number.isFinite(total) || total <= 0 || total > 99999999.99) {
                                return fail(400, 'Booking total is outside the supported range');
                            }

                            connection.query(
                                `INSERT INTO bookings
                                    (tool_id, renter_id, start_at, end_at, total_amount,
                                     quantity, destination_latitude, destination_longitude)
                                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                                [
                                    toolId,
                                    user.user_id,
                                    start,
                                    end,
                                    total,
                                    quantity,
                                    destination.latitude,
                                    destination.longitude
                                ],
                                (insertError, result) => {
                                    if (insertError) return fail(500, 'Booking failed', insertError);

                                    connection.commit(commitError => {
                                        if (commitError) return fail(500, 'Booking failed', commitError);
                                        connection.release();
                                        res.status(201).json({
                                            message: 'Booking successful',
                                            booking_id: result.insertId,
                                            total_amount: total,
                                            quantity
                                        });
                                    });
                                }
                            );
                        }
                    );
                }
            );
        });
    });
});
// Get bookings for logged-in user
router.get('/my-bookings', (req, res) => {
    const user = authenticate(req, res, ['buyer', 'both']);
    if (!user) return;

    const sql = `
        SELECT 
            bookings.*,
            tools.name AS tool_name,
            tools.image_url
        FROM bookings
        JOIN tools ON bookings.tool_id = tools.tool_id
        WHERE bookings.renter_id = ?
        ORDER BY bookings.created_at DESC
    `;

    db.query(sql, [user.user_id], (err, results) => {
        if (err) {
            return res.status(500).json({
                message: 'Database error'
            });
        }

        res.json(results);
    });
});

// Get active bookings for a seller so they can choose an order to share for.
router.get('/my-seller-bookings', (req, res) => {
    const user = authenticate(req, res, ['seller', 'both']);
    if (!user) return;

    const sql = `
        SELECT
            bookings.booking_id,
            bookings.start_at,
            bookings.end_at,
            bookings.status,
            tools.name AS tool_name
        FROM bookings
        JOIN tools ON bookings.tool_id = tools.tool_id
        WHERE tools.seller_id = ?
          AND bookings.status IN ('pending', 'confirmed')
        ORDER BY bookings.created_at DESC
    `;

    db.query(sql, [user.user_id], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        res.json(results);
    });
});

router.post('/:id/cancel', (req, res) => {
    const user = authenticate(req, res, ['buyer', 'both']);
    if (!user) return;

    const bookingId = Number(req.params.id);
    if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({ message: 'Valid booking ID is required' });
    }

    db.query(
        `UPDATE bookings
         SET status = 'cancelled'
         WHERE booking_id = ? AND renter_id = ? AND status = 'pending'`,
        [bookingId, user.user_id],
        (err, result) => {
            if (err) {
                console.error('Booking cancellation database error:', err.message);
                return res.status(500).json({ message: 'Could not cancel booking' });
            }
            if (result.affectedRows) {
                return res.json({ message: 'Booking cancelled', booking_id: bookingId });
            }

            db.query(
                'SELECT status FROM bookings WHERE booking_id = ? AND renter_id = ?',
                [bookingId, user.user_id],
                (lookupError, bookings) => {
                    if (lookupError) {
                        console.error('Booking cancellation lookup error:', lookupError.message);
                        return res.status(500).json({ message: 'Could not check booking status' });
                    }
                    if (!bookings.length) {
                        return res.status(404).json({ message: 'Booking not found' });
                    }
                    res.status(409).json({
                        message: 'Only pending bookings can be cancelled by the buyer'
                    });
                }
            );
        }
    );
});

// Share the seller's latest GPS position for a booking.
router.post('/:id/location', (req, res) => {
    const user = authenticate(req, res, ['seller', 'both']);
    if (!user) return;

    const bookingId = Number(req.params.id);
    const coordinates = parseCoordinates(req.body?.latitude, req.body?.longitude);
    if (
        !Number.isSafeInteger(bookingId) ||
        bookingId <= 0 ||
        !coordinates.valid ||
        coordinates.latitude == null ||
        coordinates.longitude == null
    ) {
        return res.status(400).json({ message: 'Valid booking and GPS coordinates are required' });
    }

    const bookingSql = `
        SELECT bookings.booking_id, bookings.status
        FROM bookings
        JOIN tools ON bookings.tool_id = tools.tool_id
        WHERE bookings.booking_id = ? AND tools.seller_id = ?
    `;

    db.query(bookingSql, [bookingId, user.user_id], (err, bookings) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        if (!bookings.length) {
            return res.status(404).json({ message: 'Booking not found for this seller' });
        }

        if (!['pending', 'confirmed'].includes(bookings[0].status)) {
            return res.status(409).json({ message: 'Location sharing is only available for active bookings' });
        }

        const sql = `
            INSERT INTO booking_tracking_locations
                (booking_id, seller_id, latitude, longitude)
            VALUES (?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                seller_id = VALUES(seller_id),
                latitude = VALUES(latitude),
                longitude = VALUES(longitude),
                is_active = 1,
                updated_at = CURRENT_TIMESTAMP
        `;

        db.query(sql, [
            bookingId,
            user.user_id,
            coordinates.latitude,
            coordinates.longitude
        ], (saveError) => {
            if (saveError) {
                return res.status(500).json({ message: 'Could not save seller location' });
            }

            res.json({
                message: 'Location updated',
                updated_at: new Date().toISOString()
            });
        });
    });
});

// Stop sharing while retaining the inactive row for tracking status.
router.delete('/:id/location', (req, res) => {
    const user = authenticate(req, res, ['seller', 'both']);
    if (!user) return;

    const bookingId = Number(req.params.id);
    if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({ message: 'Valid booking ID is required' });
    }

    const sql = `
        UPDATE booking_tracking_locations
        JOIN bookings ON booking_tracking_locations.booking_id = bookings.booking_id
        JOIN tools ON bookings.tool_id = tools.tool_id
        SET booking_tracking_locations.is_active = 0
        WHERE booking_tracking_locations.booking_id = ?
          AND tools.seller_id = ?
    `;

    db.query(sql, [bookingId, user.user_id], (err) => {
        if (err) {
            return res.status(500).json({ message: 'Could not stop location sharing' });
        }

        res.json({ message: 'Location sharing stopped' });
    });
});

// Buyers can only access the tracking record for their own booking.
router.get('/:id/tracking', (req, res) => {
    const user = authenticate(req, res, ['buyer', 'both']);
    if (!user) return;

    const bookingId = Number(req.params.id);
    if (!Number.isSafeInteger(bookingId) || bookingId <= 0) {
        return res.status(400).json({ message: 'Valid booking ID is required' });
    }

    const sql = `
        SELECT
            bookings.booking_id,
            bookings.status,
            bookings.destination_latitude,
            bookings.destination_longitude,
            tools.seller_id,
            seller.full_name AS seller_name,
            booking_tracking_locations.latitude,
            booking_tracking_locations.longitude,
            booking_tracking_locations.updated_at,
            booking_tracking_locations.is_active
        FROM bookings
        JOIN tools ON bookings.tool_id = tools.tool_id
        JOIN users AS seller ON tools.seller_id = seller.user_id
        LEFT JOIN booking_tracking_locations
            ON booking_tracking_locations.booking_id = bookings.booking_id
           AND booking_tracking_locations.seller_id = tools.seller_id
        WHERE bookings.booking_id = ? AND bookings.renter_id = ?
    `;

    db.query(sql, [bookingId, user.user_id], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        if (!results.length) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        const booking = results[0];
        const updatedAt = booking.updated_at
            ? new Date(booking.updated_at)
            : null;
        const updatedAtMs = updatedAt && updatedAt.getTime();
        const locationIsFresh = Number.isFinite(updatedAtMs) &&
            booking.is_active === 1 &&
            Date.now() - updatedAtMs >= 0 &&
            Date.now() - updatedAtMs <= LOCATION_STALE_AFTER_MS;

        const hasDestination = booking.destination_latitude != null &&
            booking.destination_longitude != null;

        res.json({
            booking_id: booking.booking_id,
            status: booking.status,
            seller_name: booking.seller_name,
            destination: hasDestination
                ? {
                    latitude: Number(booking.destination_latitude),
                    longitude: Number(booking.destination_longitude)
                }
                : null,
            location: locationIsFresh
                ? {
                    latitude: Number(booking.latitude),
                    longitude: Number(booking.longitude),
                    updated_at: updatedAt.toISOString()
                }
                : null,
            last_updated_at: updatedAt && updatedAt.toISOString(),
            tracking_status: locationIsFresh
                ? 'active'
                : booking.is_active === 0
                    ? 'stopped'
                    : booking.updated_at
                    ? 'stale'
                    : 'not_sharing'
        });
    });
});

// Save a buyer-selected map destination for an existing booking.
router.post('/:id/destination', (req, res) => {
    const user = authenticate(req, res, ['buyer', 'both']);
    if (!user) return;

    const bookingId = Number(req.params.id);
    const coordinates = parseCoordinates(
        req.body?.destination_latitude,
        req.body?.destination_longitude
    );
    if (
        !Number.isSafeInteger(bookingId) ||
        bookingId <= 0 ||
        !coordinates.valid ||
        coordinates.latitude == null ||
        coordinates.longitude == null
    ) {
        return res.status(400).json({ message: 'Valid booking and destination coordinates are required' });
    }

    const sql = `
        UPDATE bookings
        SET destination_latitude = ?, destination_longitude = ?
        WHERE booking_id = ? AND renter_id = ?
    `;

    db.query(sql, [
        coordinates.latitude,
        coordinates.longitude,
        bookingId,
        user.user_id
    ], (err, result) => {
        if (err) {
            return res.status(500).json({ message: 'Could not save destination' });
        }

        if (result.affectedRows === 0) {
            return db.query(
                'SELECT booking_id FROM bookings WHERE booking_id = ? AND renter_id = ?',
                [bookingId, user.user_id],
                (lookupError, matches) => {
                    if (lookupError) {
                        return res.status(500).json({ message: 'Database error' });
                    }

                    if (!matches.length) {
                        return res.status(404).json({ message: 'Booking not found' });
                    }

                    res.json({
                        message: 'Destination saved',
                        destination: {
                            latitude: coordinates.latitude,
                            longitude: coordinates.longitude
                        }
                    });
                }
            );
        }

        res.json({
            message: 'Destination saved',
            destination: {
                latitude: coordinates.latitude,
                longitude: coordinates.longitude
            }
        });
    });
});

module.exports = router;