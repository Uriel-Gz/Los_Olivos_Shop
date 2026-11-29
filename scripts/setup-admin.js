const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createPasswordHash } = require("./password-hash");

if (!process.stdin.isTTY || !process.stdout.isTTY) {
	console.error("Ejecuta este comando desde una terminal interactiva.");
	process.exit(1);
}

const envPath = path.join(__dirname, "..", ".env");
let envContents = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
const username = process.env.ADMIN_USERNAME || "admin";
const stdin = process.stdin;
stdin.setRawMode(true);
stdin.setEncoding("utf8");
stdin.resume();
process.stdout.write(`Nueva contraseña para ${username} (mínimo 12 caracteres): `);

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

		const existingSecret = envContents.match(/^SESSION_SECRET=(.*)$/m)?.[1];
		const sessionSecret = process.env.SESSION_SECRET || existingSecret || crypto.randomBytes(48).toString("hex");
		const passwordHash = createPasswordHash(password, sessionSecret);
		password = "";
		const values = {
			ADMIN_USERNAME: username,
			ADMIN_PASSWORD_HASH: passwordHash,
			SESSION_SECRET: sessionSecret,
	};
		for (const [key, value] of Object.entries(values)) {
			const line = `${key}=${value}`;
			const expression = new RegExp(`^${key}=.*$`, "m");
			if (expression.test(envContents)) envContents = envContents.replace(expression, line);
			else envContents += `${envContents.endsWith("\n") || envContents.length === 0 ? "" : "\n"}${line}\n`;
		}
		fs.writeFileSync(envPath, envContents, { mode: 0o600 });
		console.log("Acceso administrador guardado en .env; la contraseña no se almacena en texto plano.");
		console.log("Reinicia el servidor y abre http://localhost:3000/admin.html");
		process.exit(0);
	}

	if (character === "\u007f" || character === "\b") {
		password = password.slice(0, -1);
		return;
	}

	password += character;
});