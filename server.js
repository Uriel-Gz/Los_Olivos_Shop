const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const cookieSession = require("cookie-session");
require("dotenv").config();
const express = require("express");
const { rateLimit } = require("express-rate-limit");
const helmet = require("helmet");
const initSqlJs = require("sql.js");

const root = __dirname;
const dataDirectory = path.resolve(process.env.DATA_DIRECTORY || path.join(root, "data"));
const uploadsDirectory = path.resolve(process.env.UPLOADS_DIRECTORY || path.join(root, "uploads"));
fs.mkdirSync(dataDirectory, { recursive: true });
fs.mkdirSync(uploadsDirectory, { recursive: true });

let database;

function createDatabaseAdapter(rawDatabase, persist) {
	let transactionDepth = 0;
	const saveIfNeeded = (sql) => {
		if (transactionDepth === 0 && !/^\s*(SELECT|PRAGMA)/i.test(sql)) persist();
	};
	const bindParameters = (statement, sql, parameters) => {
		if (parameters.length === 1 && parameters[0] && !Array.isArray(parameters[0]) && typeof parameters[0] === "object") {
			const values = parameters[0];
			const bindings = {};
			for (const match of sql.matchAll(/[@:$][A-Za-z_]\w*/g)) {
				const name = match[0].slice(1);
				if (Object.hasOwn(values, name)) bindings[match[0]] = values[name];
			}
			statement.bind(bindings);
		} else if (parameters.length > 0) {
			statement.bind(parameters);
		}
	};
	const prepare = (sql) => ({
		run(...parameters) {
			const statement = rawDatabase.prepare(sql);
			bindParameters(statement, sql, parameters);
			while (statement.step()) { /* consume result rows from RETURNING queries */ }
			statement.free();
			const changes = rawDatabase.getRowsModified();
			const lastInsertRowid = rawDatabase.exec("SELECT last_insert_rowid() AS id")[0]?.values[0][0] || 0;
			saveIfNeeded(sql);
			return { changes, lastInsertRowid };
		},
		get(...parameters) {
			const statement = rawDatabase.prepare(sql);
			bindParameters(statement, sql, parameters);
			const row = statement.step() ? statement.getAsObject() : undefined;
			statement.free();
			return row;
		},
		all(...parameters) {
			const statement = rawDatabase.prepare(sql);
			bindParameters(statement, sql, parameters);
			const rows = [];
			while (statement.step()) rows.push(statement.getAsObject());
			statement.free();
			return rows;
		},
	});

	return {
		pragma(value) {
			rawDatabase.run(`PRAGMA ${value}`);
		},
		exec(sql) {
			rawDatabase.run(sql);
			saveIfNeeded(sql);
		},
		prepare,
		transaction(callback) {
			return (...args) => {
				rawDatabase.run("BEGIN");
				transactionDepth += 1;
				try {
					const result = callback(...args);
					rawDatabase.run("COMMIT");
					transactionDepth -= 1;
					persist();
					return result;
				} catch (error) {
					rawDatabase.run("ROLLBACK");
					transactionDepth -= 1;
					throw error;
				}
			};
		},
	};
}

async function openDatabase() {
	const SQL = await initSqlJs();
	const databasePath = path.join(dataDirectory, "shop.sqlite");
	const rawDatabase = fs.existsSync(databasePath)
		? new SQL.Database(new Uint8Array(fs.readFileSync(databasePath)))
		: new SQL.Database();
	const persist = () => fs.writeFileSync(databasePath, Buffer.from(rawDatabase.export()));
	return createDatabaseAdapter(rawDatabase, persist);
}

(async () => {
	database = await openDatabase();
database.pragma("foreign_keys = ON");
database.exec(`
	CREATE TABLE IF NOT EXISTS products (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL,
		category TEXT NOT NULL CHECK (category IN ('mujer', 'hombre', 'ninos', 'ninas', 'unisex_ninos', 'unisex_adultos')),
		description TEXT NOT NULL DEFAULT '',
		price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
		image_path TEXT NOT NULL,
		colors TEXT NOT NULL DEFAULT '[]',
		active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
		created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS product_variants (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		product_id INTEGER NOT NULL REFERENCES products(id),
		size TEXT NOT NULL,
		stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
		UNIQUE(product_id, size)
	);

	CREATE TABLE IF NOT EXISTS inventory_movements (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		product_id INTEGER NOT NULL REFERENCES products(id),
		size TEXT NOT NULL,
		quantity_delta INTEGER NOT NULL CHECK (quantity_delta != 0),
		reason TEXT NOT NULL CHECK (reason IN ('initial', 'restock', 'sale', 'adjustment')),
		note TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
`);

const productColumns = database.prepare("PRAGMA table_info(products)").all();
if (!productColumns.some((column) => column.name === "colors")) {
	database.exec("ALTER TABLE products ADD COLUMN colors TEXT NOT NULL DEFAULT '[]'");
}

const productSchema = database.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'products'").get()?.sql || "";
if (!productSchema.includes("'unisex_ninos'") || !productSchema.includes("'unisex_adultos'")) {
	database.pragma("foreign_keys = OFF");
	try {
		database.transaction(() => {
			database.exec(`
				CREATE TABLE products_new (
					id INTEGER PRIMARY KEY AUTOINCREMENT,
					name TEXT NOT NULL,
					category TEXT NOT NULL CHECK (category IN ('mujer', 'hombre', 'ninos', 'ninas', 'unisex_ninos', 'unisex_adultos')),
					description TEXT NOT NULL DEFAULT '',
					price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
					image_path TEXT NOT NULL,
					colors TEXT NOT NULL DEFAULT '[]',
					active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
					created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
					updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
				)
			`);
			database.exec(`
				INSERT INTO products_new (id, name, category, description, price_cents, image_path, colors, active, created_at, updated_at)
				SELECT id, name, CASE category
					WHEN 'trans' THEN 'unisex_adultos'
					WHEN 'unisex' THEN 'unisex_adultos'
					ELSE category
				END,
					description, price_cents, image_path, colors, active, created_at, updated_at
				FROM products
			`);
			database.exec("DROP TABLE products");
			database.exec("ALTER TABLE products_new RENAME TO products");
		})();
	} finally {
		database.pragma("foreign_keys = ON");
	}
}
database.prepare("DELETE FROM product_variants WHERE size IN ('XS', 'UNICO') AND stock = 0").run();
database.prepare(`
	DELETE FROM product_variants
	WHERE size = 'XXXL' AND stock = 0
		AND product_id IN (SELECT id FROM products WHERE category IN ('ninos', 'ninas', 'unisex_ninos'))
`).run();
database.prepare(`
	INSERT OR IGNORE INTO product_variants (product_id, size, stock)
	SELECT id, 'XXXL', 0 FROM products
	WHERE category NOT IN ('ninos', 'ninas', 'unisex_ninos')
`).run();

const app = express();
const port = Number(process.env.PORT) || 3000;
const production = process.env.NODE_ENV === "production";
const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(48).toString("hex");
if (production && !process.env.SESSION_SECRET) {
	throw new Error("SESSION_SECRET es obligatorio en producción.");
}

app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
app.use(helmet({
	contentSecurityPolicy: {
		directives: {
			defaultSrc: ["'self'"],
			styleSrc: ["'self'", "https://fonts.googleapis.com"],
			fontSrc: ["'self'", "https://fonts.gstatic.com"],
			imgSrc: ["'self'", "data:", "https:"],
			scriptSrc: ["'self'"],
			connectSrc: ["'self'"],
			frameSrc: ["https://maps.google.com", "https://www.google.com"],
			objectSrc: ["'none'"],
			baseUri: ["'self'"],
			frameAncestors: ["'none'"],
			formAction: ["'self'"],
		},
	},
}));
app.use(express.json({ limit: "32kb" }));
app.use(cookieSession({
	name: "ales_admin",
	keys: [sessionSecret],
	httpOnly: true,
	secure: production,
	sameSite: "strict",
	maxAge: 8 * 60 * 60 * 1000,
}));

const pageFiles = {
	"/": "index.html",
	"/index.html": "index.html",
	"/mujeres.html": "mujeres.html",
	"/hombres.html": "hombres.html",
	"/ninos.html": "ninos.html",
	"/ninas.html": "ninas.html",
	"/unisex.html": "unisex.html",
	"/unisex-adultos.html": "unisex.html",
	"/unisex-ninos.html": "unisex.html",
	"/admin.html": "admin.html",
	"/admin.css": "admin.css",
	"/admin.js": "admin.js",
	"/style.css": "style.css",
	"/js.js": "js.js",
	"/admin.js": "admin.js",
};
const categoryCoverFiles = new Set([
	"Los_o_ico.ico",
	"mujer-portada.jpg",
	"hombre-portada.jpg",
	"niño-portada.webp",
	"niña-portada.jpg",
	"niños-unisex-portada.png",
	"unisex-portada.jpg",
]);

for (const [url, filename] of Object.entries(pageFiles)) {
	app.get(url, (request, response) => response.sendFile(path.join(root, filename)));
}

app.get("/assets/:filename", (request, response, next) => {
	const { filename } = request.params;
	if (/^OIP-\d+\.jpg$/.test(filename)) {
		return response.sendFile(path.join(root, filename));
	}
	if (!categoryCoverFiles.has(filename)) return next();
	response.sendFile(path.join(root, "assets", filename));
});

app.get("/uploads/:filename", (request, response, next) => {
	if (!/^[\da-f-]+\.(jpg|png|webp)$/.test(request.params.filename)) return next();
	response.sendFile(path.join(uploadsDirectory, request.params.filename), (error) => {
		if (error && !response.headersSent) next();
	});
});

const loginLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 8,
	standardHeaders: "draft-8",
	legacyHeaders: false,
	message: { error: "Demasiados intentos. Espera unos minutos y vuelve a probar." },
});

function requireSameOrigin(request, response, next) {
	const origin = request.get("origin");
	const expectedOrigin = `${request.protocol}://${request.get("host")}`;
	if (origin !== expectedOrigin) return response.status(403).json({ error: "Origen no permitido." });
	next();
}

function requireAdmin(request, response, next) {
	if (request.session?.admin === true) return next();
	response.status(401).json({ error: "Inicia sesión para continuar." });
}

function verifyPassword(password, encodedHash, secret) {
	const [scheme, digest] = String(encodedHash || "").split("$");
	if (scheme === "hmac-sha256" && /^[\da-f]{64}$/i.test(digest || "")) {
		const actual = crypto.createHmac("sha256", secret)
			.update("password:")
			.update(password)
			.digest();
		const expected = Buffer.from(digest, "hex");
		return crypto.timingSafeEqual(actual, expected);
	}

	const [salt, expectedHex] = String(encodedHash || "").split(":");
	if (!salt || !/^[\da-f]{128}$/i.test(expectedHex || "")) return false;
	const actual = crypto.scryptSync(password, salt, 64);
	const expected = Buffer.from(expectedHex, "hex");
	return crypto.timingSafeEqual(actual, expected);
}

const adultSizes = new Set(["S", "M", "L", "XL", "XXL", "XXXL"]);
const childrenSizes = new Set(["4", "6", "8", "10", "12", "14", "16"]);
const childrenCategories = new Set(["ninos", "ninas", "unisex_ninos"]);

function parseSizes(value, category, preservedSizes = []) {
	let sizes;
	try {
		sizes = JSON.parse(value || "[]");
	} catch {
		throw new Error("La lista de talles no tiene un formato válido.");
	}
	if (!Array.isArray(sizes) || sizes.length === 0 || sizes.length > 13) {
		throw new Error("Indica al menos un talle.");
	}
	const allowedSizes = new Set([
		...(childrenCategories.has(category) ? childrenSizes : adultSizes),
		...preservedSizes,
	]);
	const normalized = sizes.map((item) => ({
		size: String(item.size || "").trim().toUpperCase(),
		stock: Number(item.stock),
	}));
	if (normalized.some((item) => !allowedSizes.has(item.size) || !Number.isInteger(item.stock) || item.stock < 0 || item.stock > 10000)) {
		throw new Error("Revisa los talles y el stock inicial.");
	}
	if (new Set(normalized.map((item) => item.size)).size !== normalized.length) {
		throw new Error("No repitas talles.");
	}
	return normalized;
}

function validateProduct(fields) {
	const name = String(fields.name || "").trim();
	const category = String(fields.category || "");
	const description = String(fields.description || "").trim();
	const price = Number(fields.priceArs);
	const rawColors = String(fields.colors || "");
	if (rawColors.length > 300) throw new Error("La lista de colores no puede superar 300 caracteres.");
	const colors = rawColors.split(",").map((color) => color.trim()).filter(Boolean);
	if (colors.length > 8 || colors.some((color) => color.length > 30)) {
		throw new Error("Indica hasta 8 colores, con un máximo de 30 caracteres cada uno.");
	}
	if (new Set(colors.map((color) => color.toLocaleLowerCase("es-AR"))).size !== colors.length) {
		throw new Error("No repitas colores.");
	}
	if (!name || name.length > 100) throw new Error("El nombre es obligatorio y no puede superar 100 caracteres.");
	if (!["mujer", "hombre", "ninos", "ninas", "unisex_ninos", "unisex_adultos"].includes(category)) throw new Error("Selecciona una categoría válida.");
	if (description.length > 1000) throw new Error("La descripción no puede superar 1000 caracteres.");
	if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) throw new Error("Ingresa un precio válido en pesos argentinos.");
	return { name, category, description, priceCents: price * 100, colors: JSON.stringify(colors) };
}

function validateImageUrl(value) {
	const imageUrl = String(value || "").trim();
	if (!imageUrl || imageUrl.length > 2048) {
		throw new Error("Pega un enlace público a la imagen de hasta 2048 caracteres.");
	}

	let parsedUrl;
	try {
		parsedUrl = new URL(imageUrl);
	} catch {
		throw new Error("El enlace de la imagen no es válido.");
	}
	if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
		throw new Error("La imagen debe tener un enlace HTTPS público y sin credenciales.");
	}
	return parsedUrl.href;
}

function deleteUploadedImage(imagePath) {
	if (!imagePath?.startsWith("/uploads/")) return;
	const filename = path.basename(imagePath);
	if (/^[\da-f-]+\.(jpg|png|webp)$/.test(filename)) {
		fs.rmSync(path.join(uploadsDirectory, filename), { force: true });
	}
}

function getProducts({ category, includeInactive = false } = {}) {
	const conditions = [];
	const parameters = {};
	if (!includeInactive) conditions.push("p.active = 1");
	if (category && ["mujer", "hombre", "ninos", "ninas", "unisex_ninos", "unisex_adultos"].includes(category)) {
		conditions.push("p.category = @category");
		parameters.category = category;
	}
	const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
	const rows = database.prepare(`
		SELECT p.id, p.name, p.category, p.description, p.price_cents, p.image_path, p.colors, p.active, p.created_at,
			v.size, v.stock
		FROM products p
		LEFT JOIN product_variants v ON v.product_id = p.id
		${where}
		ORDER BY p.created_at DESC, p.id, v.id
	`).all(parameters);
	const products = new Map();
	for (const row of rows) {
		if (!products.has(row.id)) {
			products.set(row.id, {
				id: row.id,
				name: row.name,
				category: row.category,
				description: row.description,
				priceArs: row.price_cents / 100,
				image: row.image_path,
				colors: JSON.parse(row.colors || "[]"),
				active: Boolean(row.active),
				createdAt: row.created_at,
				variants: [],
			});
		}
		if (row.size) products.get(row.id).variants.push({
			size: row.size,
			stock: row.stock,
			available: row.stock > 0,
		});
	}
	return [...products.values()];
}

app.get("/api/products", (request, response) => {
	if (request.query.category && !["mujer", "hombre", "ninos", "ninas", "unisex_ninos", "unisex_adultos"].includes(request.query.category)) {
		return response.status(400).json({ error: "Selecciona una categoría válida." });
	}
	response.json({ products: getProducts({ category: request.query.category }) });
});

app.get("/api/health", (request, response) => {
	try {
		database.prepare("SELECT 1").get();
		response.json({ status: "ok" });
	} catch (error) {
		response.status(503).json({ status: "unavailable" });
	}
});

app.get("/api/admin/session", (request, response) => {
	response.json({ authenticated: request.session?.admin === true, username: request.session?.username || null });
});

app.post("/api/admin/login", requireSameOrigin, loginLimiter, (request, response) => {
	const { username, password } = request.body || {};
	if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD_HASH) {
		return response.status(503).json({ error: "Configura las variables ADMIN_USERNAME y ADMIN_PASSWORD_HASH para habilitar el panel." });
	}
	const usernameMatches = typeof username === "string" && username === process.env.ADMIN_USERNAME;
	const passwordMatches = typeof password === "string"
		&& verifyPassword(password, process.env.ADMIN_PASSWORD_HASH, sessionSecret);
	if (!usernameMatches || !passwordMatches) return response.status(401).json({ error: "Usuario o contraseña incorrectos." });
	request.session = { admin: true, username: process.env.ADMIN_USERNAME };
	response.json({ authenticated: true });
});

app.post("/api/admin/logout", requireSameOrigin, requireAdmin, (request, response) => {
	request.session = null;
	response.status(204).end();
});

app.get("/api/admin/products", requireAdmin, (request, response) => {
	response.json({ products: getProducts({ includeInactive: true }) });
});

app.get("/api/admin/movements", requireAdmin, (request, response) => {
	const movements = database.prepare(`
		SELECT m.id, m.product_id AS productId, p.name AS productName, m.size, m.quantity_delta AS delta,
			m.reason, m.note, m.created_at AS createdAt
		FROM inventory_movements m
		JOIN products p ON p.id = m.product_id
		ORDER BY m.id DESC LIMIT 100
	`).all();
	response.json({ movements });
});

app.post("/api/admin/products", requireSameOrigin, requireAdmin, (request, response) => {
	try {
		const product = validateProduct(request.body);
		const sizes = parseSizes(request.body.sizes, product.category);
		const imagePath = validateImageUrl(request.body.imageUrl);
		const createProduct = database.transaction(() => {
			const result = database.prepare(`
				INSERT INTO products (name, category, description, price_cents, image_path, colors)
				VALUES (@name, @category, @description, @priceCents, @imagePath, @colors)
			`).run({ ...product, imagePath });
			const variantInsert = database.prepare("INSERT INTO product_variants (product_id, size, stock) VALUES (?, ?, ?)");
			const movementInsert = database.prepare(`
				INSERT INTO inventory_movements (product_id, size, quantity_delta, reason, note)
				VALUES (?, ?, ?, ?, ?)
			`);
			for (const variant of sizes) {
				variantInsert.run(result.lastInsertRowid, variant.size, variant.stock);
				if (variant.stock > 0) movementInsert.run(result.lastInsertRowid, variant.size, variant.stock, "initial", "Stock inicial");
			}
			return result.lastInsertRowid;
		});
		const id = createProduct();
		response.status(201).json({ product: getProducts({ includeInactive: true }).find((item) => item.id === id) });
	} catch (error) {
		response.status(400).json({ error: error.message || "No se pudo crear el producto." });
	}
});

app.put("/api/admin/products/:id", requireSameOrigin, requireAdmin, (request, response) => {
	try {
		const id = Number(request.params.id);
		if (!Number.isInteger(id)) return response.status(400).json({ error: "Identificador inválido." });
		const current = database.prepare("SELECT * FROM products WHERE id = ?").get(id);
		if (!current) return response.status(404).json({ error: "Producto no encontrado." });
		const product = validateProduct(request.body);
		const existingVariants = database.prepare("SELECT size, stock FROM product_variants WHERE product_id = ?").all(id);
		const sizes = parseSizes(request.body.sizes, product.category, existingVariants.map((variant) => variant.size));
		const imagePath = request.body.imageUrl ? validateImageUrl(request.body.imageUrl) : current.image_path;
		const updateProduct = database.transaction(() => {
			database.prepare(`
				UPDATE products SET name = @name, category = @category, description = @description,
					price_cents = @priceCents, image_path = @imagePath, colors = @colors, updated_at = CURRENT_TIMESTAMP
				WHERE id = @id
			`).run({ ...product, imagePath, id });
			const requestedSizes = new Set(sizes.map((variant) => variant.size));
			for (const variant of sizes) {
				const existing = existingVariants.find((item) => item.size === variant.size);
				if (existing) {
					const delta = variant.stock - existing.stock;
					if (delta !== 0) {
						database.prepare("UPDATE product_variants SET stock = ? WHERE product_id = ? AND size = ?")
							.run(variant.stock, id, variant.size);
						database.prepare(`
							INSERT INTO inventory_movements (product_id, size, quantity_delta, reason, note)
							VALUES (?, ?, ?, 'adjustment', 'Ajuste desde edición del producto')
						`).run(id, variant.size, delta);
					}
					continue;
				}
				database.prepare("INSERT INTO product_variants (product_id, size, stock) VALUES (?, ?, ?)").run(id, variant.size, variant.stock);
				if (variant.stock > 0) {
					database.prepare(`
						INSERT INTO inventory_movements (product_id, size, quantity_delta, reason, note)
						VALUES (?, ?, ?, 'initial', 'Talle agregado al producto')
					`).run(id, variant.size, variant.stock);
				}
			}
			for (const variant of existingVariants) {
				if (requestedSizes.has(variant.size)) continue;
				if (variant.stock > 0) throw new Error(`No puedes quitar el talle ${variant.size} mientras tenga stock.`);
				database.prepare("DELETE FROM product_variants WHERE product_id = ? AND size = ?").run(id, variant.size);
			}
		});
		updateProduct();
		if (imagePath !== current.image_path) deleteUploadedImage(current.image_path);
		response.json({ product: getProducts({ includeInactive: true }).find((item) => item.id === id) });
	} catch (error) {
		response.status(400).json({ error: error.message || "No se pudo actualizar el producto." });
	}
});

app.delete("/api/admin/products/:id", requireSameOrigin, requireAdmin, (request, response) => {
	const id = Number(request.params.id);
	if (!Number.isInteger(id)) return response.status(400).json({ error: "Identificador inválido." });
	const product = database.prepare("SELECT image_path FROM products WHERE id = ?").get(id);
	if (!product) return response.status(404).json({ error: "Producto no encontrado." });
	const removeProduct = database.transaction(() => {
		database.prepare("DELETE FROM inventory_movements WHERE product_id = ?").run(id);
		database.prepare("DELETE FROM product_variants WHERE product_id = ?").run(id);
		database.prepare("DELETE FROM products WHERE id = ?").run(id);
	});
	removeProduct();
	deleteUploadedImage(product.image_path);
	response.status(204).end();
});

app.patch("/api/admin/products/:id/active", requireSameOrigin, requireAdmin, (request, response) => {
	const id = Number(request.params.id);
	const active = request.body?.active;
	if (!Number.isInteger(id) || typeof active !== "boolean") return response.status(400).json({ error: "Datos inválidos." });
	const result = database.prepare("UPDATE products SET active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(Number(active), id);
	if (!result.changes) return response.status(404).json({ error: "Producto no encontrado." });
	response.json({ active });
});

app.post("/api/admin/products/:id/stock", requireSameOrigin, requireAdmin, (request, response) => {
	const id = Number(request.params.id);
	const size = String(request.body?.size || "").trim().toUpperCase();
	const delta = Number(request.body?.delta);
	const reason = String(request.body?.reason || "");
	const note = String(request.body?.note || "").trim().slice(0, 200);
	if (!Number.isInteger(id) || !Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10000) {
		return response.status(400).json({ error: "Indica una cantidad válida distinta de cero." });
	}
	if (!["restock", "sale", "adjustment"].includes(reason)) return response.status(400).json({ error: "Selecciona el motivo del movimiento." });
	if ((reason === "sale" && delta >= 0) || (reason === "restock" && delta <= 0)) {
		return response.status(400).json({ error: "El signo de la cantidad no coincide con el tipo de movimiento." });
	}
	const moveStock = database.transaction(() => {
		const variant = database.prepare("SELECT stock FROM product_variants WHERE product_id = ? AND size = ?").get(id, size);
		if (!variant) throw new Error("No existe ese talle para el producto.");
		const nextStock = variant.stock + delta;
		if (nextStock < 0) throw new Error("No hay suficiente stock para registrar esa venta.");
		database.prepare("UPDATE product_variants SET stock = ? WHERE product_id = ? AND size = ?").run(nextStock, id, size);
		database.prepare(`
			INSERT INTO inventory_movements (product_id, size, quantity_delta, reason, note)
			VALUES (?, ?, ?, ?, ?)
		`).run(id, size, delta, reason, note);
		return nextStock;
	});
	try {
		const stock = moveStock();
		response.json({ stock });
	} catch (error) {
		response.status(400).json({ error: error.message || "No se pudo actualizar el stock." });
	}
});

app.use((error, request, response, next) => {
	if (response.headersSent) return next(error);
	response.status(400).json({ error: error.message || "Ocurrió un error inesperado." });
});

app.listen(port, () => {
	console.log(`Los Olivos Indumentaria disponible en http://localhost:${port}`);
	if (!process.env.ADMIN_PASSWORD_HASH) console.log("Configura ADMIN_PASSWORD_HASH para habilitar el acceso de administrador.");
});
})().catch((error) => {
	console.error("No se pudo iniciar la tienda:", error);
	process.exitCode = 1;
});