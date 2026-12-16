const assert = require('node:assert/strict');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret-with-at-least-thirty-two-bytes';

const authenticate = require('../auth-middleware');
const { isPublicAccountRole } = require('../roles');

function invoke(authorization, allowedRoles) {
    const response = {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
    const request = {
        get: () => authorization
    };

    return {
        user: authenticate(request, response, allowedRoles),
        response
    };
}

test('requires a bearer token', () => {
    const { user, response } = invoke(undefined);
    assert.equal(user, null);
    assert.equal(response.statusCode, 401);
});

test('rejects expired tokens', () => {
    const token = jwt.sign(
        { user_id: 1, role: 'buyer' },
        process.env.JWT_SECRET,
        { expiresIn: -1 }
    );
    const { user, response } = invoke(`Bearer ${token}`);
    assert.equal(user, null);
    assert.equal(response.statusCode, 401);
});

test('accepts a valid token for an allowed role', () => {
    const token = jwt.sign(
        { user_id: 1, role: 'buyer' },
        process.env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '1m' }
    );
    const { user, response } = invoke(`Bearer ${token}`, ['buyer']);
    assert.equal(response.statusCode, 200);
    assert.equal(user.role, 'buyer');
});

test('rejects valid tokens with roles not permitted on the route', () => {
    const token = jwt.sign(
        { user_id: 1, role: 'seller' },
        process.env.JWT_SECRET,
        { algorithm: 'HS256', expiresIn: '1m' }
    );
    const { user, response } = invoke(`Bearer ${token}`, ['buyer']);
    assert.equal(user, null);
    assert.equal(response.statusCode, 403);
});

test('public registration roles cannot grant admin or delivery access', () => {
    assert.equal(isPublicAccountRole('buyer'), true);
    assert.equal(isPublicAccountRole('seller'), true);
    assert.equal(isPublicAccountRole('both'), true);
    assert.equal(isPublicAccountRole('admin'), false);
    assert.equal(isPublicAccountRole('delivery'), false);
});
