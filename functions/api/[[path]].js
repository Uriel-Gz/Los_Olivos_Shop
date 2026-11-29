const adultSizes = new Set(["S", "M", "L", "XL", "XXL", "XXXL"]);
const childrenSizes = new Set(["4", "6", "8", "10", "12", "14", "16"]);
const childrenCategories = new Set(["ninos", "ninas", "unisex_ninos"]);
const categories = new Set(["mujer", "hombre", "ninos", "ninas", "unisex_ninos", "unisex_adultos"]);
const sessionLifetime = 8 * 60 * 60 * 1000;
const loginWindow = 15 * 60 * 1000;
const loginLimit = 8;

class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

function jsonResponse(data, status = 200, headers = {}) {
	return new Response(data === null ? null : JSON.stringify(data), {
		status,
		headers: {
			"Cache-Control": "no-store",
			...(data === null ? {} : { "Content-Type": "application/json; charset=utf-8" }),
			...headers,
		},
	});
}

function bytesToBase64Url(bytes) {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
	const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
	const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
	return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

function hexToBytes(value) {
	return Uint8Array.from(value.match(/../g), (byte) => Number.parseInt(byte, 16));
}

async function hmacKey(secret) {
	return crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign", "verify"],
	);
}

async function createSessionCookie(username, secret, request) {
	const encodedPayload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({
		admin: true,
		username,
		expiresAt: Date.now() + sessionLifetime,
	})));
	const signature = await crypto.subtle.sign(
		"HMAC",
		await hmacKey(secret),
		new TextEncoder().encode(`session:${encodedPayload}`),
	);
	const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
	return `ales_admin=${encodedPayload}.${bytesToBase64Url(new Uint8Array(signature))}; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=${sessionLifetime / 1000}`;
}

function readCookie(request, name) {
	const cookieHeader = request.headers.get("Cookie") || "";
	for (const part of cookieHeader.split(";")) {
		const separator = part.indexOf("=");
		if (separator < 0) continue;
		if (part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim();
	}
	return null;
}

async function readSession(request, secret) {
	if (!secret) return null;
	const cookie = readCookie(request, "ales_admin");
	if (!cookie || cookie.length > 2048) return null;
	const separator = cookie.lastIndexOf(".");
	if (separator <= 0) return null;
	const payloadPart = cookie.slice(0, separator);
	try {
		const valid = await crypto.subtle.verify(
			"HMAC",
			await hmacKey(secret),
			base64UrlToBytes(cookie.slice(separator + 1)),
			new TextEncoder().encode(`session:${payloadPart}`),
		);
		if (!valid) return null;
		const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadPart)));
		if (payload.admin !== true || typeof payload.username !== "string"
			|| !Number.isFinite(payload.expiresAt) || payload.expiresAt <= Date.now()) return null;
		return payload;
	} catch {
		return null;
	}
}

async function verifyPassword(password, encodedHash, secret) {
	const [scheme, digest] = String(encodedHash || "").split("$");
	if (scheme !== "hmac-sha256" || !/^[\da-f]{64}$/i.test(digest || "")) return false;
	try {
		const signature = await crypto.subtle.sign(
			"HMAC",
			await hmacKey(secret),
			new TextEncoder().encode(`password:${password}`),
		);
		const actual = new Uint8Array(signature);
		const expected = hexToBytes(digest.toLowerCase());
		let difference = 0;
		for (let index = 0; index < actual.length; index += 1) {
			difference |= actual[index] ^ expected[index];
		}
		return difference === 0;
	} catch {
		return false;
	}
}

async function readJson(request) {
	const declaredLength = Number(request.headers.get("Content-Length") || 0);
	if (declaredLength > 32768) throw new HttpError(413, "La solicitud es demasiado grande.");
	if (!request.body) throw new HttpError(400, "El cuerpo JSON no es válido.");
	const reader = request.body.getReader();
	const chunks = [];
	let size = 0;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.byteLength;
			if (size > 32768) {
				await reader.cancel();
				throw new HttpError(413, "La solicitud es demasiado grande.");
			}
			chunks.push(value);
		}
	} catch {
		if (size > 32768) throw new HttpError(413, "La solicitud es demasiado grande.");
		throw new HttpError(400, "El cuerpo de la solicitud no es válido.");
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	const text = new TextDecoder().decode(bytes);
	try {
		const body = JSON.parse(text);
		if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("invalid object");
		return body;
	} catch {
		throw new HttpError(400, "El cuerpo JSON no es válido.");
	}
}

function requireSameOrigin(request) {
	if (request.headers.get("Origin") !== new URL(request.url).origin) {
		throw new HttpError(403, "Origen no permitido.");
	}
}

async function requireAdmin(request, env) {
	const session = await readSession(request, env.SESSION_SECRET);
	if (!session) throw new HttpError(401, "Inicia sesión para continuar.");
	return session;
}

function parseSizes(value, category, preservedSizes = []) {
	let sizes;
	try {
		sizes = JSON.parse(value || "[]");
	} catch {
		throw new HttpError(400, "La lista de talles no tiene un formato válido.");
	}
	if (!Array.isArray(sizes) || sizes.length === 0 || sizes.length > 13) {
		throw new HttpError(400, "Indica al menos un talle.");
	}
	const allowedSizes = new Set([
		...(childrenCategories.has(category) ? childrenSizes : adultSizes),
		...preservedSizes,
	]);
	const normalized = sizes.map((item) => ({
		size: String(item.size || "").trim().toUpperCase(),
		stock: Number(item.stock),
	}));
	if (normalized.some((item) => !allowedSizes.has(item.size)
		|| !Number.isInteger(item.stock) || item.stock < 0 || item.stock > 10000)) {
		throw new HttpError(400, "Revisa los talles y el stock inicial.");
	}
	if (new Set(normalized.map((item) => item.size)).size !== normalized.length) {
		throw new HttpError(400, "No repitas talles.");
	}
	return normalized;
}

function validateProduct(fields) {
	const name = String(fields.name || "").trim();
	const category = String(fields.category || "");
	const description = String(fields.description || "").trim();
	const price = Number(fields.priceArs);
	const rawColors = String(fields.colors || "");
	if (rawColors.length > 300) throw new HttpError(400, "La lista de colores no puede superar 300 caracteres.");
	const colors = rawColors.split(",").map((color) => color.trim()).filter(Boolean);
	if (colors.length > 8 || colors.some((color) => color.length > 30)) {
		throw new HttpError(400, "Indica hasta 8 colores, con un máximo de 30 caracteres cada uno.");
	}
	if (new Set(colors.map((color) => color.toLocaleLowerCase("es-AR"))).size !== colors.length) {
		throw new HttpError(400, "No repitas colores.");
	}
	if (!name || name.length > 100) throw new HttpError(400, "El nombre es obligatorio y no puede superar 100 caracteres.");
	if (!categories.has(category)) throw new HttpError(400, "Selecciona una categoría válida.");
	if (description.length > 1000) throw new HttpError(400, "La descripción no puede superar 1000 caracteres.");
	if (!Number.isSafeInteger(price) || price < 0 || price > 100000000) {
		throw new HttpError(400, "Ingresa un precio válido en pesos argentinos.");
	}
	return { name, category, description, priceCents: price * 100, colors: JSON.stringify(colors) };
}

function validateImageUrl(value) {
	const imageUrl = String(value || "").trim();
	if (!imageUrl || imageUrl.length > 2048) {
		throw new HttpError(400, "Pega un enlace público a la imagen de hasta 2048 caracteres.");
	}
	let parsedUrl;
	try {
		parsedUrl = new URL(imageUrl);
	} catch {
		throw new HttpError(400, "El enlace de la imagen no es válido.");
	}
	if (parsedUrl.protocol !== "https:" || parsedUrl.username || parsedUrl.password) {
		throw new HttpError(400, "La imagen debe tener un enlace HTTPS público y sin credenciales.");
	}
	return parsedUrl.href;
}

async function getProducts(env, { category, includeInactive = false } = {}) {
	const conditions = [];
	const bindings = [];
	if (!includeInactive) conditions.push("p.active = 1");
	if (category) {
		conditions.push("p.category = ?");
		bindings.push(category);
	}
	const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
	const statement = env.DB.prepare(`
		SELECT p.id, p.name, p.category, p.description, p.price_cents, p.image_path, p.colors, p.active, p.created_at,
			v.size, v.stock
		FROM products p
		LEFT JOIN product_variants v ON v.product_id = p.id
		${where}
		ORDER BY p.created_at DESC, p.id, v.id
	`);
	const query = bindings.length ? await statement.bind(...bindings).all() : await statement.all();
	const products = new Map();
	for (const row of query.results || []) {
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

async function loginRateLimit(request, env) {
	const secret = env.SESSION_SECRET;
	const address = request.headers.get("CF-Connecting-IP") || "unknown";
	const signature = await crypto.subtle.sign(
		"HMAC",
		await hmacKey(secret),
		new TextEncoder().encode(`rate-limit:${address}`),
	);
	const ipHash = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
	const windowStart = Math.floor(Date.now() / loginWindow) * loginWindow;
	const result = await env.DB.prepare(`
		INSERT INTO login_attempts (ip_hash, window_start, attempts)
		VALUES (?, ?, 1)
		ON CONFLICT (ip_hash, window_start) DO UPDATE SET attempts = attempts + 1
		RETURNING attempts
	`).bind(ipHash, windowStart).first();
	if (windowStart % (60 * 60 * 1000) === 0) {
		await env.DB.prepare("DELETE FROM login_attempts WHERE window_start < ?")
			.bind(windowStart - loginWindow).run();
	}
	return result?.attempts > loginLimit;
}

async function createProduct(request, env) {
	const fields = await readJson(request);
	const product = validateProduct(fields);
	const sizes = parseSizes(fields.sizes, product.category);
	const imagePath = validateImageUrl(fields.imageUrl);
	const inserted = await env.DB.prepare(`
		INSERT INTO products (name, category, description, price_cents, image_path, colors)
		VALUES (?, ?, ?, ?, ?, ?)
	`).bind(product.name, product.category, product.description, product.priceCents, imagePath, product.colors).run();
	const id = Number(inserted.meta.last_row_id);
	try {
		const statements = [];
		for (const variant of sizes) {
			statements.push(env.DB.prepare(`
				INSERT INTO product_variants (product_id, size, stock) VALUES (?, ?, ?)
			`).bind(id, variant.size, variant.stock));
			if (variant.stock > 0) {
				statements.push(env.DB.prepare(`
					INSERT INTO inventory_movements (product_id, size, quantity_delta, reason, note)
					VALUES (?, ?, ?, 'initial', 'Stock inicial')
				`).bind(id, variant.size, variant.stock));
			}
		}
		await env.DB.batch(statements);
	} catch (error) {
		try {
			await env.DB.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
		} catch (cleanupError) {
			console.error("No se pudo revertir la creación incompleta del producto:", cleanupError);
		}
		throw error;
	}
	const saved = (await getProducts(env, { includeInactive: true })).find((item) => item.id === id);
	return jsonResponse({ product: saved }, 201);
}

async function updateProduct(id, request, env) {
	if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "Identificador inválido.");
	const current = await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(id).first();
	if (!current) throw new HttpError(404, "Producto no encontrado.");
	const fields = await readJson(request);
	const product = validateProduct(fields);
	const existingVariants = (await env.DB.prepare(
		"SELECT size, stock FROM product_variants WHERE product_id = ?",
	).bind(id).all()).results || [];
	const sizes = parseSizes(fields.sizes, product.category, existingVariants.map((variant) => variant.size));
	const imagePath = fields.imageUrl ? validateImageUrl(fields.imageUrl) : current.image_path;
	const statements = [env.DB.prepare(`
		UPDATE products SET name = ?, category = ?, description = ?, price_cents = ?,
			image_path = ?, colors = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`).bind(product.name, product.category, product.description, product.priceCents, imagePath, product.colors, id)];
	const requestedSizes = new Set(sizes.map((variant) => variant.size));
	for (const variant of sizes) {
		const existing = existingVariants.find((item) => item.size === variant.size);
		if (existing) {
			const delta = variant.stock - existing.stock;
			if (delta !== 0) {
				statements.push(env.DB.prepare(`
					UPDATE product_variants SET stock = ? WHERE product_id = ? AND size = ?
				`).bind(variant.stock, id, variant.size));
				statements.push(env.DB.prepare(`
					INSERT INTO inventory_movements (product_id, size, quantity_delta, reason, note)
					VALUES (?, ?, ?, 'adjustment', 'Ajuste desde edición del producto')
				`).bind(id, variant.size, delta));
			}
			continue;
		}
		statements.push(env.DB.prepare(`
			INSERT INTO product_variants (product_id, size, stock) VALUES (?, ?, ?)
		`).bind(id, variant.size, variant.stock));
		if (variant.stock > 0) {
			statements.push(env.DB.prepare(`
				INSERT INTO inventory_movements (product_id, size, quantity_delta, reason, note)
				VALUES (?, ?, ?, 'initial', 'Talle agregado al producto')
			`).bind(id, variant.size, variant.stock));
		}
	}
	for (const variant of existingVariants) {
		if (requestedSizes.has(variant.size)) continue;
		if (variant.stock > 0) throw new HttpError(400, `No puedes quitar el talle ${variant.size} mientras tenga stock.`);
		statements.push(env.DB.prepare(
			"DELETE FROM product_variants WHERE product_id = ? AND size = ?",
		).bind(id, variant.size));
	}
	await env.DB.batch(statements);
	const saved = (await getProducts(env, { includeInactive: true })).find((item) => item.id === id);
	return jsonResponse({ product: saved });
}

async function recordStockMovement(id, request, env) {
	if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "Identificador inválido.");
	const body = await readJson(request);
	const size = String(body.size || "").trim().toUpperCase();
	const delta = Number(body.delta);
	const reason = String(body.reason || "");
	const note = String(body.note || "").trim().slice(0, 200);
	if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 10000) {
		throw new HttpError(400, "Indica una cantidad válida distinta de cero.");
	}
	if (!["restock", "sale", "adjustment"].includes(reason)) {
		throw new HttpError(400, "Selecciona el motivo del movimiento.");
	}
	if ((reason === "sale" && delta >= 0) || (reason === "restock" && delta <= 0)) {
		throw new HttpError(400, "El signo de la cantidad no coincide con el tipo de movimiento.");
	}
	const updateStock = env.DB.prepare(`
		UPDATE product_variants SET stock = stock + ?
		WHERE product_id = ? AND size = ? AND stock + ? >= 0
		RETURNING stock
	`).bind(delta, id, size, delta);
	const movement = env.DB.prepare(`
		INSERT INTO inventory_movements (product_id, size, quantity_delta, reason, note)
		SELECT ?, ?, ?, ?, ?
		WHERE changes() > 0
	`).bind(id, size, delta, reason, note);
	const results = await env.DB.batch([updateStock, movement]);
	if (!results[0].meta.changes) {
		const variant = await env.DB.prepare(
			"SELECT stock FROM product_variants WHERE product_id = ? AND size = ?",
		).bind(id, size).first();
		if (!variant) throw new HttpError(400, "No existe ese talle para el producto.");
		throw new HttpError(400, "No hay suficiente stock para registrar esa venta.");
	}
	return jsonResponse({ stock: results[0].results[0].stock });
}

async function route(request, env) {
	const url = new URL(request.url);
	const path = url.pathname;
	const method = request.method.toUpperCase();

	if (path === "/api/health" && method === "GET") {
		await env.DB.prepare("SELECT 1").first();
		return jsonResponse({ status: "ok" });
	}
	if (path === "/api/products" && method === "GET") {
		const category = url.searchParams.get("category") || "";
		if (category && !categories.has(category)) throw new HttpError(400, "Selecciona una categoría válida.");
		return jsonResponse({ products: await getProducts(env, { category }) });
	}
	if (path === "/api/admin/session" && method === "GET") {
		const session = await readSession(request, env.SESSION_SECRET);
		return jsonResponse({ authenticated: session?.admin === true, username: session?.username || null });
	}
	if (path === "/api/admin/login" && method === "POST") {
		requireSameOrigin(request);
		if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD_HASH || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
			throw new HttpError(503, "Configura ADMIN_USERNAME, ADMIN_PASSWORD_HASH y SESSION_SECRET en Cloudflare.");
		}
		if (await loginRateLimit(request, env)) {
			return jsonResponse({ error: "Demasiados intentos. Espera unos minutos y vuelve a probar." }, 429);
		}
		const body = await readJson(request);
		const usernameMatches = typeof body.username === "string" && body.username === env.ADMIN_USERNAME;
		const passwordMatches = typeof body.password === "string" && body.password.length <= 1024
			&& await verifyPassword(body.password, env.ADMIN_PASSWORD_HASH, env.SESSION_SECRET);
		if (!usernameMatches || !passwordMatches) {
			throw new HttpError(401, "Usuario o contraseña incorrectos.");
		}
		return jsonResponse({ authenticated: true }, 200, {
			"Set-Cookie": await createSessionCookie(env.ADMIN_USERNAME, env.SESSION_SECRET, request),
		});
	}
	if (path === "/api/admin/logout" && method === "POST") {
		requireSameOrigin(request);
		await requireAdmin(request, env);
		const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
		return jsonResponse(null, 204, {
			"Set-Cookie": `ales_admin=; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=0`,
		});
	}

	if (path === "/api/admin/products" && method === "GET") {
		await requireAdmin(request, env);
		return jsonResponse({ products: await getProducts(env, { includeInactive: true }) });
	}
	if (path === "/api/admin/movements" && method === "GET") {
		await requireAdmin(request, env);
		const query = await env.DB.prepare(`
			SELECT m.id, m.product_id AS productId, p.name AS productName, m.size, m.quantity_delta AS delta,
				m.reason, m.note, m.created_at AS createdAt
			FROM inventory_movements m
			JOIN products p ON p.id = m.product_id
			ORDER BY m.id DESC LIMIT 100
		`).all();
		return jsonResponse({ movements: query.results || [] });
	}
	if (path === "/api/admin/products" && method === "POST") {
		requireSameOrigin(request);
		await requireAdmin(request, env);
		return createProduct(request, env);
	}

	const productMatch = path.match(/^\/api\/admin\/products\/(\d+)(?:\/(active|stock))?$/);
	if (productMatch) {
		requireSameOrigin(request);
		await requireAdmin(request, env);
		const id = Number(productMatch[1]);
		const action = productMatch[2];
		if (!action && method === "PUT") return updateProduct(id, request, env);
		if (!action && method === "DELETE") {
			const product = await env.DB.prepare("SELECT id FROM products WHERE id = ?").bind(id).first();
			if (!product) throw new HttpError(404, "Producto no encontrado.");
			await env.DB.batch([
				env.DB.prepare("DELETE FROM inventory_movements WHERE product_id = ?").bind(id),
				env.DB.prepare("DELETE FROM product_variants WHERE product_id = ?").bind(id),
				env.DB.prepare("DELETE FROM products WHERE id = ?").bind(id),
			]);
			return jsonResponse(null, 204);
		}
		if (action === "active" && method === "PATCH") {
			const body = await readJson(request);
			if (typeof body.active !== "boolean") throw new HttpError(400, "Datos inválidos.");
			const result = await env.DB.prepare(`
				UPDATE products SET active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
			`).bind(Number(body.active), id).run();
			if (!result.meta.changes) throw new HttpError(404, "Producto no encontrado.");
			return jsonResponse({ active: body.active });
		}
		if (action === "stock" && method === "POST") return recordStockMovement(id, request, env);
	}
	throw new HttpError(404, "Recurso no encontrado.");
}

export async function onRequest({ request, env }) {
	if (!request.url.includes("/api/")) return new Response("No encontrado.", { status: 404 });
	if (!env.DB) return jsonResponse({ error: "La base D1 no está configurada." }, 503);
	try {
		return await route(request, env);
	} catch (error) {
		if (error instanceof HttpError) return jsonResponse({ error: error.message }, error.status);
		console.error("Error en API de tienda:", error);
		return jsonResponse({ error: "Ocurrió un error inesperado." }, 500);
	}
}
