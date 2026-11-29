const { createHmac } = require("node:crypto");

function createPasswordHash(password, secret) {
	const hash = createHmac("sha256", secret)
		.update("password:")
		.update(password)
		.digest("hex");
	return `hmac-sha256$${hash}`;
}

module.exports = { createPasswordHash };
