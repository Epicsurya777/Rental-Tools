const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const express = require('express');
const { after, before, test } = require('node:test');

const jwtSecret = 'test-secret-with-at-least-thirty-two-bytes';
process.env.JWT_SECRET = jwtSecret;

const dbPath = require.resolve('../db');
const originalDbModule = require.cache[dbPath];
let insertCall;
let currentImageUrl = null;
let updateCall;
const mockDb = {
    query(sql, values, callback) {
        if (sql.includes('INSERT INTO tools')) {
            insertCall = { sql, values };
            callback(null, { insertId: 246 });
            return;
        }
        if (sql.includes('SELECT image_url FROM tools')) {
            callback(null, [{ image_url: currentImageUrl }]);
            return;
        }
        if (sql.includes('UPDATE tools')) {
            updateCall = { sql, values };
            currentImageUrl = values[4];
            callback(null, { affectedRows: 1 });
            return;
        }
        callback(new Error(`Unexpected SQL in image upload test: ${sql}`));
    }
};
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: mockDb
};
const toolsRouter = require('../tools');
if (originalDbModule) {
    require.cache[dbPath] = originalDbModule;
} else {
    delete require.cache[dbPath];
}

const {
    managedImagePath,
    removeManagedImage,
    toolImagesDirectory,
    uploadsRoot
} = require('../image-upload');
const app = express();
app.use('/uploads', express.static(uploadsRoot));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false, limit: '2mb' }));
app.use('/api/tools', toolsRouter);
let server;
let apiBase;
const uploadedImageUrls = [];

before(async () => {
    server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    apiBase = `http://127.0.0.1:${server.address().port}/api/tools`;
});

after(async () => {
    await new Promise(resolve => server.close(resolve));
    await Promise.all(uploadedImageUrls.map(removeManagedImage));
});

function authHeaders() {
    const token = jwt.sign({ user_id: 23, role: 'seller' }, jwtSecret, {
        algorithm: 'HS256'
    });
    return { Authorization: `Bearer ${token}` };
}

function imageForm(content, mimeType, filename = 'tool.png') {
    const body = new FormData();
    body.append('name', 'Uploaded test tool');
    body.append('hourly_rate', '12');
    body.append('listing_type', 'rent');
    body.append('quantity', '1');
    body.append('image', new Blob([content], { type: mimeType }), filename);
    return body;
}

test('seller upload saves a disk path in image_url without Base64 data', async () => {
    insertCall = null;
    const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const response = await fetch(apiBase, {
        method: 'POST',
        headers: authHeaders(),
        body: imageForm(pngSignature, 'image/png')
    });
    const result = await response.json();

    assert.equal(response.status, 201);
    assert.match(result.image_url, /^\/uploads\/tool-images\/[a-f0-9-]+\.png$/i);
    assert.equal(insertCall.sql.includes('image_data'), false);
    assert.equal(insertCall.values.includes(result.image_url), true);
    assert.equal(fs.existsSync(managedImagePath(result.image_url)), true);
    currentImageUrl = result.image_url;
    uploadedImageUrls.push(result.image_url);

    const imageResponse = await fetch(new URL(result.image_url, apiBase));
    assert.equal(imageResponse.status, 200);
    assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), pngSignature);
});

test('seller can create listings with JSON and empty requests are handled safely', async () => {
    const jsonResponse = await fetch(apiBase, {
        method: 'POST',
        headers: {
            ...authHeaders(),
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            name: 'JSON request listing',
            hourly_rate: 12,
            listing_type: 'rent',
            quantity: 1
        })
    });
    assert.equal(jsonResponse.status, 201);

    const emptyResponse = await fetch(apiBase, {
        method: 'POST',
        headers: authHeaders()
    });
    assert.equal(emptyResponse.status, 400);
});

test('seller uploads accept JPEG and WEBP image signatures', async () => {
    const validImages = [
        { mime: 'image/jpeg', filename: 'tool.jpeg', bytes: [0xff, 0xd8, 0xff] },
        { mime: 'image/webp', filename: 'tool.webp', bytes: [...Buffer.from('RIFF'), 0, 0, 0, 0, ...Buffer.from('WEBP')] }
    ];

    for (const image of validImages) {
        const response = await fetch(apiBase, {
            method: 'POST',
            headers: authHeaders(),
            body: imageForm(Buffer.from(image.bytes), image.mime, image.filename)
        });
        const result = await response.json();
        assert.equal(response.status, 201);
        assert.ok(result.image_url.endsWith(
            image.mime === 'image/jpeg' ? '.jpg' : '.webp'
        ));
        uploadedImageUrls.push(result.image_url);
    }
});

test('unauthenticated uploads are rejected before files are written', async () => {
    const previousFiles = fs.readdirSync(toolImagesDirectory).sort();
    const response = await fetch(apiBase, {
        method: 'POST',
        body: imageForm(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), 'image/png')
    });

    assert.equal(response.status, 401);
    assert.deepEqual(fs.readdirSync(toolImagesDirectory).sort(), previousFiles);
});

test('editing a listing replaces its managed image and serves the new file', async () => {
    const previousImageUrl = currentImageUrl;
    const newPngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]);
    const response = await fetch(`${apiBase}/246`, {
        method: 'PUT',
        headers: authHeaders(),
        body: imageForm(newPngSignature, 'image/png')
    });
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.notEqual(result.image_url, previousImageUrl);
    assert.equal(updateCall.sql.includes('image_data'), false);
    assert.equal(updateCall.values[4], result.image_url);
    assert.equal(fs.existsSync(managedImagePath(previousImageUrl)), false);
    assert.equal(fs.existsSync(managedImagePath(result.image_url)), true);
    uploadedImageUrls.push(result.image_url);

    const imageResponse = await fetch(new URL(result.image_url, apiBase));
    assert.equal(imageResponse.status, 200);
    assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), newPngSignature);
});

test('editing listing details without a new photo preserves the existing path', async () => {
    const previousImageUrl = currentImageUrl;
    const body = new FormData();
    body.append('name', 'Updated tool details');
    body.append('hourly_rate', '18');
    body.append('listing_type', 'rent');
    body.append('quantity', '2');
    const response = await fetch(`${apiBase}/246`, {
        method: 'PUT',
        headers: authHeaders(),
        body
    });
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.image_url, previousImageUrl);
    assert.equal(updateCall.values[4], previousImageUrl);
    assert.equal(fs.existsSync(managedImagePath(previousImageUrl)), true);
});

test('upload rejects mismatched image contents and removes the temporary file', async () => {
    const previousFiles = fs.readdirSync(toolImagesDirectory).sort();
    const response = await fetch(apiBase, {
        method: 'POST',
        headers: authHeaders(),
        body: imageForm(Buffer.from('not a PNG image'), 'image/png')
    });

    assert.equal(response.status, 415);
    assert.deepEqual(fs.readdirSync(toolImagesDirectory).sort(), previousFiles);
});

test('upload rejects unsupported formats and files over the size limit', async () => {
    const unsupported = await fetch(apiBase, {
        method: 'POST',
        headers: authHeaders(),
        body: imageForm(Buffer.from('GIF89a'), 'image/gif', 'tool.gif')
    });
    assert.equal(unsupported.status, 415);

    const tooLarge = await fetch(apiBase, {
        method: 'POST',
        headers: authHeaders(),
        body: imageForm(Buffer.alloc(1024 * 1024 + 1), 'image/png')
    });
    assert.equal(tooLarge.status, 413);
});
