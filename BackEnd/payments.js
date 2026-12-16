const express = require('express');
const db = require('./db');
const authenticate = require('./auth-middleware');

const router = express.Router();
const PAYMENT_METHODS = new Set(['Card •••• 4242', 'UPI / Instant', 'Apple Pay']);

// Create payment record
router.post('/', (req, res) => {
    const user = authenticate(req, res, ['buyer', 'both']);
    if (!user) return;

    const { booking_id, payment_method } = req.body || {};

    if (
        !Number.isSafeInteger(Number(booking_id)) ||
        Number(booking_id) <= 0 ||
        !PAYMENT_METHODS.has(payment_method)
    ) {
        return res.status(400).json({
            message: 'Valid booking ID and supported payment method are required'
        });
    }

    const sql = `
        SELECT * FROM bookings
        WHERE booking_id = ? AND renter_id = ?
    `;

    db.query(sql, [booking_id, user.user_id], (err, results) => {
        if (err) {
            return res.status(500).json({ message: 'Database error' });
        }

        if (!results.length) {
            return res.status(404).json({ message: 'Booking not found' });
        }

        const booking = results[0];

        if (booking.status === 'cancelled') {
            return res.status(400).json({ message: 'Booking cancelled' });
        }

        const existingPaymentSql = `
            SELECT payment_id, amount, status
            FROM payments
            WHERE booking_id = ?
        `;

        db.query(existingPaymentSql, [booking_id], (err, payments) => {
            if (err) {
                return res.status(500).json({ message: 'Database error' });
            }

            if (payments.length) {
                return res.status(200).json({
                    message: 'Payment record already exists',
                    payment_id: payments[0].payment_id,
                    amount: payments[0].amount,
                    status: payments[0].status
                });
            }

            const paymentSql = `
                INSERT INTO payments
                (booking_id, amount, payment_method, status)
                VALUES (?, ?, ?, 'pending')
            `;

            db.query(
                paymentSql,
                [booking_id, booking.total_amount, payment_method],
                (err, result) => {
                    if (err) {
                        if (err.code === 'ER_DUP_ENTRY') {
                            return db.query(
                                'SELECT payment_id, amount, status FROM payments WHERE booking_id = ?',
                                [booking_id],
                                (lookupError, existing) => {
                                    if (lookupError) {
                                        return res.status(500).json({ message: 'Payment lookup failed' });
                                    }
                                    if (!existing.length) {
                                        return res.status(500).json({ message: 'Payment creation failed' });
                                    }
                                    res.json({
                                        message: 'Payment record already exists',
                                        payment_id: existing[0].payment_id,
                                        amount: existing[0].amount,
                                        status: existing[0].status
                                    });
                                }
                            );
                        }
                        console.error('Payment record database error:', err.message);
                        return res.status(500).json({
                            message: 'Payment record creation failed'
                        });
                    }

                    res.status(201).json({
                        message: 'Payment record created',
                        payment_id: result.insertId,
                        amount: booking.total_amount,
                        status: 'pending'
                    });
                }
            );
        });
    });
});

router.get('/my-payments', (req, res) => {
    const user = authenticate(req, res, ['buyer', 'both']);
    if (!user) return;

    const sql = `
        SELECT
            payments.payment_id,
            payments.booking_id,
            payments.amount,
            payments.payment_method,
            payments.status,
            payments.paid_at,
            bookings.status AS booking_status,
            tools.name AS tool_name
        FROM payments
        JOIN bookings ON payments.booking_id = bookings.booking_id
        JOIN tools ON bookings.tool_id = tools.tool_id
        WHERE bookings.renter_id = ?
        ORDER BY payments.payment_id DESC
    `;

    db.query(sql, [user.user_id], (err, results) => {
        if (err) {
            console.error('Payment history database error:', err.message);
            return res.status(500).json({ message: 'Could not load payment history' });
        }
        res.json(results);
    });
});

module.exports = router;