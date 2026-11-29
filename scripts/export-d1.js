const fs = require("node:fs");
const path = require("node:path");
const initSqlJs = require("sql.js");

function sqlLiteral(value) {
	if (value === null || value === undefined) return "NULL";
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	if (typeof value === "string") return `'${value.replace(/'/g, "''")}'`;
	throw new TypeError("El archivo SQLite contiene un tipo de dato no compatible.");
}

function readRows(database, query) {
	const result = database.exec(query)[0];
	if (!result) return [];
	return result.values.map((values) => Object.fromEntries(
		result.columns.map((column, index) => [column, values[index]]),
	));
}

function insertStatement(table, columns, rows) {
	return rows.map((row) => {
		const values = columns.map((column) => sqlLiteral(row[column])).join(", ");
		return `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${values});`;
	});
}

async function main() {
	const root = path.join(__dirname, "..");
	const inputPath = path.resolve(root, process.argv[2] || "data/shop.sqlite");
	const outputPath = path.resolve(root, process.argv[3] || "data/d1-import.sql");
	if (!fs.existsSync(inputPath)) {
		throw new Error(`No se encontró la base SQLite: ${inputPath}`);
	}

	const SQL = await initSqlJs();
	const database = new SQL.Database(new Uint8Array(fs.readFileSync(inputPath)));
	const productColumns = new Set(readRows(database, "PRAGMA table_info(products)").map((column) => column.name));
	const productFields = [
		"id", "name", "category", "description", "price_cents", "image_path",
		...(productColumns.has("colors") ? ["colors"] : []),
		"active", "created_at", "updated_at",
	];
	const products = readRows(database, `SELECT ${productFields.join(", ")} FROM products ORDER BY id`);
	if (!productColumns.has("colors")) {
		for (const product of products) product.colors = "[]";
		productFields.splice(6, 0, "colors");
	}

	const variants = readRows(database, `
		SELECT id, product_id, size, stock
		FROM product_variants ORDER BY id
	`);
	const movements = readRows(database, `
		SELECT id, product_id, size, quantity_delta, reason, note, created_at
		FROM inventory_movements ORDER BY id
	`);
	const statements = [
		"-- Importación de una copia local de data/shop.sqlite a una D1 vacía.",
		...insertStatement("products", productFields, products),
		...insertStatement("product_variants", ["id", "product_id", "size", "stock"], variants),
		...insertStatement("inventory_movements", ["id", "product_id", "size", "quantity_delta", "reason", "note", "created_at"], movements),
		"",
	];
	fs.mkdirSync(path.dirname(outputPath), { recursive: true });
	fs.writeFileSync(outputPath, statements.join("\n"), "utf8");
	console.log(`Exportadas ${products.length} prendas, ${variants.length} talles y ${movements.length} movimientos a ${path.relative(root, outputPath)}.`);
}

main().catch((error) => {
	console.error(`No se pudo exportar la base: ${error.message}`);
	process.exitCode = 1;
});
