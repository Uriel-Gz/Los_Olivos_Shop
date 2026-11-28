const { randomBytes, scryptSync } = require("node:crypto");

if (!process.stdin.isTTY || !process.stdout.isTTY) {
	console.error("Ejecuta este comando desde una terminal interactiva.");
	process.exit(1);
}

const stdin = process.stdin;
stdin.setRawMode(true);
stdin.setEncoding("utf8");
stdin.resume();
process.stdout.write("Nueva contraseña de administrador (mínimo 12 caracteres): ");

let password = "";
stdin.on("data", (character) => {
	if (character === "\u0003") {
		process.stdout.write("\nCancelado.\n");
		process.exit(1);
	}

	if (character === "\r" || character === "\n") {
		stdin.setRawMode(false);
		stdin.pause();
		process.stdout.write("\n");
		if (password.length < 12) {
			console.error("La contraseña debe tener al menos 12 caracteres.");
			process.exit(1);
		}

		const salt = randomBytes(16).toString("hex");
		const hash = scryptSync(password, salt, 64).toString("hex");
		console.log(`ADMIN_PASSWORD_HASH=${salt}:${hash}`);
		password = "";
		process.exit(0);
	}

	if (character === "\u007f" || character === "\b") {
		password = password.slice(0, -1);
		return;
	}

	password += character;
});