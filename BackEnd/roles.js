const PUBLIC_ACCOUNT_ROLES = new Set(['buyer', 'seller', 'both']);

function isPublicAccountRole(role) {
    return PUBLIC_ACCOUNT_ROLES.has(role);
}

module.exports = { isPublicAccountRole };
