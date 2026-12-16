const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');
const authenticate = require('./auth-middleware');
const { getJwtSecret } = require('./config');
const { isPublicAccountRole } = require('./roles');

const router = express.Router();

router.post('/register', async (req, res) => {
    const { full_name, email, password } = req.body || {};
    const role = req.body && req.body.role ? String(req.body.role).toLowerCase() : 'buyer';
    const normalizedName = typeof full_name === 'string' ? full_name.trim() : '';
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (
        !normalizedName ||
        normalizedName.length > 120 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
        normalizedEmail.length > 255 ||
        typeof password !== 'string' ||
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72
    ) {
        return res.status(400).json({
            message: 'Provide a valid name, email, and password between 8 and 72 bytes'
        });
    }

    if (!isPublicAccountRole(role)) {
        return res.status(400).json({
            message: 'Choose a supported public account role'
        });
    }

    try {
        const passwordHash = await bcrypt.hash(password, 10);
        const sql = `
            INSERT INTO users (full_name, email, password_hash, role)
            VALUES (?, ?, ?, ?)
        `;

        db.query(sql, [normalizedName, normalizedEmail, passwordHash, role], (err, result) => {
            if (err) {
                if (err.code === 'ER_DUP_ENTRY') {
                    return res.status(409).json({ message: 'Email already registered' });
                }

                console.error('Registration database error:', err.message);
                return res.status(500).json({ message: 'Registration failed' });
            }

            res.status(201).json({
                message: 'Registration successful',
                user_id: result.insertId
            });
        });
    } catch (error) {
        console.error('Password hashing failed:', error.message);
        res.status(500).json({ message: 'Registration failed' });
    }
});

router.post('/login', (req, res) => {
    const { email, password } = req.body || {};
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

    if (!normalizedEmail || typeof password !== 'string') {
        return res.status(400).json({ message: 'Email and password are required' });
    }

    db.query(
        'SELECT user_id, full_name, email, password_hash, role FROM users WHERE email = ?',
        [normalizedEmail],
        async (err, results) => {
            if (err) {
                console.error('Login database error:', err.message);
                return res.status(500).json({ message: 'Login failed' });
            }

            if (!results.length) {
                return res.status(401).json({ message: 'Invalid email or password' });
            }

            const user = results[0];
            try {
                const isMatch = await bcrypt.compare(password, user.password_hash);
                if (!isMatch) {
                    return res.status(401).json({ message: 'Invalid email or password' });
                }

                const token = jwt.sign(
                    { user_id: user.user_id, role: user.role },
                    getJwtSecret(),
                    { algorithm: 'HS256', expiresIn: '1d' }
                );

                res.json({
                    message: 'Login successful',
                    token,
                    user: {
                        user_id: user.user_id,
                        full_name: user.full_name,
                        email: user.email,
                        role: user.role
                    }
                });
            } catch (error) {
                console.error('Login verification failed:', error.message);
                res.status(500).json({ message: 'Login failed' });
            }
        }
    );
});

router.get('/me', (req, res) => {
    const user = authenticate(req, res);
    if (!user) return;

    db.query(
        'SELECT user_id, full_name, email, role, created_at FROM users WHERE user_id = ?',
        [user.user_id],
        (err, results) => {
            if (err) {
                console.error('Profile lookup database error:', err.message);
                return res.status(500).json({ message: 'Could not load profile' });
            }
            if (!results.length) {
                return res.status(404).json({ message: 'Account not found' });
            }
            res.json(results[0]);
        }
    );
});

router.put('/me', (req, res) => {
    const user = authenticate(req, res);
    if (!user) return;

    const { full_name, email } = req.body || {};
    const normalizedName = typeof full_name === 'string' ? full_name.trim() : '';
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (
        !normalizedName ||
        normalizedName.length > 120 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
        normalizedEmail.length > 255
    ) {
        return res.status(400).json({ message: 'Provide a valid name and email address' });
    }

    db.query(
        'UPDATE users SET full_name = ?, email = ? WHERE user_id = ?',
        [normalizedName, normalizedEmail, user.user_id],
        (err, result) => {
            if (err) {
                if (err.code === 'ER_DUP_ENTRY') {
                    return res.status(409).json({ message: 'Email already registered' });
                }
                console.error('Profile update database error:', err.message);
                return res.status(500).json({ message: 'Could not update profile' });
            }

            res.json({
                message: 'Profile updated',
                user: {
                    user_id: user.user_id,
                    full_name: normalizedName,
                    email: normalizedEmail,
                    role: user.role
                }
            });
        }
    );
});

module.exports = router;
