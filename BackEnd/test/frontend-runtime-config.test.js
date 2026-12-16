const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const configPath = path.resolve(
    __dirname,
    '..',
    '..',
    'FrontEnd',
    'stitch_rental_tools_frontend_app',
    'stitch_rental_tools_frontend_app',
    'runtime-config.js'
);
const configSource = fs.readFileSync(configPath, 'utf8');

function getApiBase(location) {
    const context = {
        location,
        window: {},
        document: {
            currentScript: { src: 'https://rental.example/runtime-config.js' },
            addEventListener() {}
        },
        URL,
        HTMLImageElement: function HTMLImageElement() {}
    };
    vm.runInNewContext(configSource, context);
    return {
        apiBase: context.window.RENTAL_TOOLS_API_BASE,
        imageFallback: context.window.RENTAL_TOOLS_IMAGE_FALLBACK,
        imageUrl: context.window.RENTAL_TOOLS_IMAGE_URL
    };
}

test('local frontend uses the local API server', () => {
    assert.equal(
        getApiBase({ protocol: 'http:', port: '5500' }).apiBase,
        'http://127.0.0.1:5000/api'
    );
    assert.equal(
        getApiBase({ protocol: 'file:', port: '' }).apiBase,
        'http://127.0.0.1:5000/api'
    );
});

test('hosted frontend uses the same-origin API', () => {
    const config = getApiBase({
        protocol: 'https:',
        port: '',
        href: 'https://rental.example/home_rental_tools/code.html'
    });
    assert.equal(config.apiBase, '/api');
    assert.equal(config.imageFallback, 'https://rental.example/assets/tool-placeholder.svg');
    assert.equal(
        config.imageUrl('/uploads/tool-images/photo.png'),
        'https://rental.example/uploads/tool-images/photo.png'
    );
    assert.equal(config.imageUrl('data:image/png;base64,abc'), config.imageFallback);
});

test('local uploaded images resolve against the API server origin', () => {
    const config = getApiBase({
        protocol: 'http:',
        port: '5500',
        href: 'http://localhost:5500/home_rental_tools/code.html'
    });
    assert.equal(
        config.imageUrl('/uploads/tool-images/photo.png'),
        'http://127.0.0.1:5000/uploads/tool-images/photo.png'
    );
});
