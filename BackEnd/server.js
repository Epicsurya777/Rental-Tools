const express = require('express');
const config = require('./config');
const path = require('path');
const { uploadsRoot } = require('./image-upload');

config.validateConfig();

const db = require('./db');
const authRoutes = require('./auth');
const toolRoutes = require('./tools');
const bookingRoutes = require('./bookings');
const paymentRoutes = require('./payments');
const cors = require('cors');
const ensureCoreSchema = require('./core-schema');
const ensureTrackingSchema = require('./tracking-schema');

const app = express();
const allowedOrigins = new Set(
    (process.env.CORS_ORIGINS || 'http://localhost:5500,http://127.0.0.1:5500')
        .split(',')
        .map(origin => origin.trim())
        .filter(Boolean)
);
app.use(cors({
    origin(origin, callback) {
        callback(null, !origin || allowedOrigins.has(origin));
    }
}));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));
app.use('/api/tools', toolRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/payments', paymentRoutes);

// Authentication routes
app.use('/api/auth', authRoutes);

app.get('/health', (req, res) => {
    res.status(200).json({ status: 'ok' });
});

app.use('/uploads', express.static(uploadsRoot, {
    dotfiles: 'deny',
    fallthrough: false,
    index: false,
    maxAge: '1d'
}));

const frontendRoot = path.resolve(
    __dirname,
    '..',
    'FrontEnd',
    'stitch_rental_tools_frontend_app',
    'stitch_rental_tools_frontend_app'
);
app.use(express.static(frontendRoot));
app.get('/', (req, res) => {
    res.redirect('/home_rental_tools/code.html');
});

const PORT = Number(process.env.PORT || 5000);

ensureCoreSchema(db)
    .then(() => ensureTrackingSchema(db))
    .then(() => {
        console.log('MySQL Connected Successfully!');
        app.listen(PORT, '0.0.0.0', () => {
            console.log(`Rental Tools Server running on port ${PORT}`);
        });
    })
    .catch((error) => {
        console.error('Database schema initialization failed:', error.message);
        db.end(() => {});
        process.exitCode = 1;
    });