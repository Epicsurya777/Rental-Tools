const express = require('express');
const db = require('./db');
const authenticate = require('./auth-middleware');
const {
    hasValidImageSignature,
    isValidImageUrl,
    publicImagePath,
    removeManagedImage,
    removeUploadedFile,
    uploadSingleToolImage
} = require('./image-upload');

const router = express.Router();

function requireSeller(req, res, next) {
    const user = authenticate(req, res, ['seller', 'both']);
    if (!user) return;
    req.authenticatedUser = user;
    next();
}

async function validateUploadedImage(req, res) {
    if (!req.file) return true;
    try {
        if (await hasValidImageSignature(req.file)) return true;
    } catch (error) {
        console.error('Could not inspect uploaded image:', error.message);
        await removeUploadedFile(req.file);
        res.status(500).json({ message: 'Could not verify uploaded image.' });
        return false;
    }

    await removeUploadedFile(req.file);
    res.status(415).json({
        message: 'The uploaded file is not a valid JPG, JPEG, PNG, or WEBP image.'
    });
    return false;
}

function listingColumns(prefix = '') {
    return [
        `${prefix}tool_id`,
        `${prefix}seller_id`,
        `${prefix}name`,
        `${prefix}category`,
        `${prefix}description`,
        `${prefix}hourly_rate`,
        `${prefix}image_url`,
        `${prefix}status`,
        `${prefix}created_at`,
        `${prefix}listing_type`,
        `${prefix}sale_price`,
        `${prefix}quantity`
    ].join(', ');
}

// View all available tools
router.get('/', (req, res) => {
    const sql = `SELECT ${listingColumns()} FROM tools WHERE status = ?`;
    db.query(sql, ['available'], (err, results) => {
        if (err) {
            console.error('Could not load tools:', err.message);
            return res.status(500).json({ message: 'Could not load tools.' });
        }
        res.json(results);
    });
});

// Add a new tool for rent, sale, or both
router.post('/', requireSeller, uploadSingleToolImage, async (req, res) => {
    if (!(await validateUploadedImage(req, res))) return;

    const {
        name,
        category,
        description,
        hourly_rate,
        image_url,
        listing_type = 'rent',
        sale_price,
        quantity = 1
    } = req.body || {};
    const savedImageUrl = req.file ? publicImagePath(req.file.filename) : image_url || null;

    if (!name || !['rent', 'sale', 'both'].includes(listing_type)) {
        await removeUploadedFile(req.file);
        return res.status(400).json({
            message: 'Valid tool name and listing type are required'
        });
    }

    if (!isValidImageUrl(savedImageUrl)) {
        await removeUploadedFile(req.file);
        return res.status(400).json({
            message: 'Image URL must be HTTP(S) or a managed tool image path, no longer than 2048 characters.'
        });
    }

    const rate = Number(hourly_rate);
    const price = Number(sale_price);
    const stock = Number(quantity);

    if (
        (listing_type === 'rent' || listing_type === 'both') &&
        (!Number.isFinite(rate) || rate <= 0)
    ) {
        await removeUploadedFile(req.file);
        return res.status(400).json({ message: 'Valid hourly rental rate is required' });
    }
    if (
        (listing_type === 'sale' || listing_type === 'both') &&
        (!Number.isFinite(price) || price <= 0)
    ) {
        await removeUploadedFile(req.file);
        return res.status(400).json({ message: 'Valid selling price is required' });
    }
    if (!Number.isInteger(stock) || stock < 1) {
        await removeUploadedFile(req.file);
        return res.status(400).json({ message: 'Quantity must be at least 1' });
    }

    const sql = `
        INSERT INTO tools
        (seller_id, name, category, description, hourly_rate,
         image_url, listing_type, sale_price, quantity)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    db.query(sql, [
        req.authenticatedUser.user_id,
        name,
        category || null,
        description || null,
        listing_type === 'sale' ? 0 : rate,
        savedImageUrl,
        listing_type,
        listing_type === 'rent' ? null : price,
        stock
    ], (err, result) => {
        if (err) {
            console.error('Could not save tool listing:', err.message);
            void removeUploadedFile(req.file);
            return res.status(500).json({ message: 'Could not save tool listing.' });
        }
        res.status(201).json({
            message: 'Tool listed successfully!',
            tool_id: result.insertId,
            listing_type,
            sale_price: listing_type === 'rent' ? null : price,
            quantity: stock,
            image_url: savedImageUrl
        });
    });
});

// Seller dashboard
router.get('/my-listings', (req, res) => {
    const user = authenticate(req, res, ['seller', 'both']);
    if (!user) return;
    const sql = `
        SELECT ${listingColumns()}
        FROM tools
        WHERE seller_id = ?
        ORDER BY created_at DESC
    `;
    db.query(sql, [user.user_id], (err, results) => {
        if (err) {
            console.error('Could not load seller listings:', err.message);
            return res.status(500).json({ message: 'Could not load seller listings.' });
        }
        res.json(results);
    });
});

// Get individual tool details
router.get('/:id', (req, res) => {
    const sql = `
        SELECT ${listingColumns('tools.')}, users.full_name AS seller_name
        FROM tools
        JOIN users ON tools.seller_id = users.user_id
        WHERE tools.tool_id = ?
    `;
    db.query(sql, [req.params.id], (err, results) => {
        if (err) {
            console.error('Could not load tool details:', err.message);
            return res.status(500).json({ message: 'Could not load tool details.' });
        }
        if (results.length === 0) {
            return res.status(404).json({ message: 'Tool not found' });
        }
        res.json(results[0]);
    });
});

// Delete a seller's own listing
router.delete('/:id', (req, res) => {
    const user = authenticate(req, res, ['seller', 'both']);
    if (!user) return;

    db.query(
        'SELECT image_url FROM tools WHERE tool_id = ? AND seller_id = ?',
        [req.params.id, user.user_id],
        (lookupError, listings) => {
            if (lookupError) {
                console.error('Could not look up listing before delete:', lookupError.message);
                return res.status(500).json({ message: 'Could not delete listing.' });
            }
            if (listings.length === 0) {
                return res.status(404).json({ message: 'Listing not found or unauthorized' });
            }
            db.query(
                'DELETE FROM tools WHERE tool_id = ? AND seller_id = ?',
                [req.params.id, user.user_id],
                async (err, result) => {
                    if (err) {
                        console.error('Could not delete listing:', err.message);
                        return res.status(500).json({ message: 'Could not delete listing.' });
                    }
                    if (result.affectedRows === 0) {
                        return res.status(404).json({
                            message: 'Listing not found or unauthorized'
                        });
                    }
                    await removeManagedImage(listings[0].image_url);
                    res.json({ message: 'Listing deleted successfully!' });
                }
            );
        }
    );
});

// Update an existing seller listing
router.put('/:id', requireSeller, uploadSingleToolImage, async (req, res) => {
    if (!(await validateUploadedImage(req, res))) return;

    const {
        name,
        category,
        description,
        hourly_rate,
        image_url,
        listing_type,
        sale_price,
        quantity
    } = req.body || {};

    if (!name || !['rent', 'sale', 'both'].includes(listing_type)) {
        await removeUploadedFile(req.file);
        return res.status(400).json({
            message: 'Valid name and listing type are required'
        });
    }

    if (req.file && image_url !== undefined) {
        await removeUploadedFile(req.file);
        return res.status(400).json({ message: 'Send either an image file or image_url, not both.' });
    }
    if (!req.file && !isValidImageUrl(image_url)) {
        await removeUploadedFile(req.file);
        return res.status(400).json({
            message: 'Image URL must be HTTP(S) or a managed tool image path, no longer than 2048 characters.'
        });
    }

    const rate = Number(hourly_rate);
    const price = Number(sale_price);
    const stock = Number(quantity);
    if (
        (listing_type === 'rent' || listing_type === 'both') &&
        (!Number.isFinite(rate) || rate <= 0)
    ) {
        await removeUploadedFile(req.file);
        return res.status(400).json({ message: 'Valid hourly rental rate is required' });
    }
    if (
        (listing_type === 'sale' || listing_type === 'both') &&
        (!Number.isFinite(price) || price <= 0)
    ) {
        await removeUploadedFile(req.file);
        return res.status(400).json({ message: 'Valid sale price is required' });
    }
    if (!Number.isInteger(stock) || stock < 1) {
        await removeUploadedFile(req.file);
        return res.status(400).json({ message: 'Quantity must be at least 1' });
    }

    db.query(
        'SELECT image_url FROM tools WHERE tool_id = ? AND seller_id = ?',
        [req.params.id, req.authenticatedUser.user_id],
        (lookupError, listings) => {
            if (lookupError) {
                console.error('Could not look up listing before update:', lookupError.message);
                void removeUploadedFile(req.file);
                return res.status(500).json({ message: 'Could not update listing.' });
            }
            if (listings.length === 0) {
                void removeUploadedFile(req.file);
                return res.status(404).json({ message: 'Listing not found or unauthorized' });
            }

            const previousImageUrl = listings[0].image_url;
            const savedImageUrl = req.file
                ? publicImagePath(req.file.filename)
                : image_url === undefined ? previousImageUrl : image_url || null;
            const sql = `
                UPDATE tools
                SET name = ?,
                    category = ?,
                    description = ?,
                    hourly_rate = ?,
                    image_url = ?,
                    listing_type = ?,
                    sale_price = ?,
                    quantity = ?
                WHERE tool_id = ? AND seller_id = ?
            `;
            db.query(sql, [
                name,
                category || null,
                description || null,
                listing_type === 'sale' ? 0 : rate,
                savedImageUrl,
                listing_type,
                listing_type === 'rent' ? null : price,
                stock,
                req.params.id,
                req.authenticatedUser.user_id
            ], async (err, result) => {
                if (err) {
                    console.error('Could not update listing:', err.message);
                    await removeUploadedFile(req.file);
                    return res.status(500).json({ message: 'Could not update listing.' });
                }
                if (result.affectedRows === 0) {
                    await removeUploadedFile(req.file);
                    return res.json({
                        message: 'Listing updated successfully!',
                        image_url: previousImageUrl
                    });
                }
                if (previousImageUrl !== savedImageUrl) {
                    await removeManagedImage(previousImageUrl);
                }
                res.json({
                    message: 'Listing updated successfully!',
                    image_url: savedImageUrl
                });
            });
        }
    );
});

module.exports = router;
