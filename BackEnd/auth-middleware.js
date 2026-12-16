const jwt = require('jsonwebtoken');
const { getJwtSecret } = require('./config');

function authenticate(req, res, allowedRoles) {
    const authorization = req.get('authorization') || '';
    const match = /^Bearer\s+(\S+)$/i.exec(authorization);

    if (!match) {
        res.status(401).json({ message: 'Login required' });
        return null;
    }

    let user;
    try {
        user = jwt.verify(match[1], getJwtSecret(), {
            algorithms: ['HS256']
        });
    } catch {
        res.status(401).json({ message: 'Invalid or expired token' });
        return null;
    }

    if (
        !user ||
        typeof user !== 'object' ||
        (typeof user.user_id !== 'number' && typeof user.user_id !== 'string')
    ) {
        res.status(401).json({ message: 'Invalid token payload' });
        return null;
    }

    if (allowedRoles && !allowedRoles.includes(user.role)) {
        res.status(403).json({ message: 'You do not have permission to perform this action' });
        return null;
    }

    return user;
}

module.exports = authenticate;
