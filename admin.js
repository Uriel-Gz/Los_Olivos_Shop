const loginPanel = document.querySelector("#admin-login-panel");
const dashboard = document.querySelector("#admin-dashboard");
const logoutButton = document.querySelector("#admin-logout");
const loginForm = document.querySelector("#admin-login-form");
const productForm = document.querySelector("#product-form");
const productMessage = document.querySelector("#product-message");
const inventoryMessage = document.querySelector("#inventory-message");
const adminProducts = document.querySelector("#admin-products");
const movementList = document.querySelector("#movement-list");
const sizeStockGrid = document.querySelector("#size-stock-grid");
const adultSizes = ["S", "M", "L", "XL", "XXL", "XXXL"];
const childrenSizes = ["4", "6", "8", "10", "12", "14", "16"];
const childrenCategories = new Set(["ninos", "ninas", "unisex_ninos"]);
const categoryNames = {
	mujer: "Mujer",
	hombre: "Hombre",
	ninos: "Niños",
	ninas: "Niñas",
	unisex_ninos: "Unisex niños",
	unisex_adultos: "Unisex adultos",
};

async function request(url, options = {}) {
	const response = await fetch(url, { credentials: "same-origin", ...options });
	if (response.status === 204) return null;
	const result = await response.json();
	if (!response.ok) throw new Error(result.error || "No se pudo completar la operación.");
	return result;
}

function showDashboard(authenticated) {
	loginPanel.hidden = authenticated;
	dashboard.hidden = !authenticated;
	logoutButton.hidden = !authenticated;
	if (authenticated) {
		loadProducts();
		loadMovements();
	}
}

function selectedSizes() {
	return new Map([...productForm.querySelectorAll("[data-size-enabled]:checked")].map((checkbox) => [
		checkbox.value,
		Number(productForm.querySelector(`[data-size-stock="${checkbox.value}"]`).value),
	]));
}

function buildSizeInputs(category, variants = null) {
	const categorySizes = childrenCategories.has(category) ? childrenSizes : adultSizes;
	const preservedSizes = variants ? [...variants.keys()].filter((size) => !categorySizes.includes(size)) : [];
	sizeStockGrid.replaceChildren();
	[...categorySizes, ...preservedSizes].forEach((size) => {
		const row = document.createElement("label");
		row.className = "size-stock-row";
		const checkbox = document.createElement("input");
		checkbox.type = "checkbox";
		checkbox.value = size;
		checkbox.dataset.sizeEnabled = "";
		checkbox.checked = variants ? variants.has(size) : true;
		const name = document.createElement("span");
		name.textContent = size;
		const stock = document.createElement("input");
		stock.type = "number";
		stock.min = "0";
		stock.max = "10000";
		stock.value = variants?.get(size) ?? 0;
		stock.disabled = !checkbox.checked;
		stock.dataset.sizeStock = size;
		stock.setAttribute("aria-label", `Stock inicial talle ${size}`);
		checkbox.addEventListener("change", () => {
			stock.disabled = !checkbox.checked;
		});
		row.append(checkbox, name, stock);
		sizeStockGrid.append(row);
	});
}

function resetForm() {
	productForm.reset();
	productForm.elements.productId.value = "";
	productForm.elements.imageUrl.required = true;
	productForm.elements.imageUrl.value = "";
	buildSizeInputs(productForm.elements.category.value);
	document.querySelector("#product-form-title").textContent = "Agregar producto";
	document.querySelector("#save-product").textContent = "Crear producto";
	document.querySelector("#cancel-edit").hidden = true;
	productMessage.textContent = "";
}

function editProduct(product) {
	productForm.elements.productId.value = product.id;
	productForm.elements.name.value = product.name;
	productForm.elements.category.value = product.category;
	productForm.elements.priceArs.value = product.priceArs;
	productForm.elements.colors.value = (product.colors || []).join(", ");
	productForm.elements.description.value = product.description;
	productForm.elements.imageUrl.required = false;
	productForm.elements.imageUrl.value = "";

	const variantMap = new Map(product.variants.map((variant) => [variant.size, variant.stock]));
	buildSizeInputs(product.category, variantMap);
	document.querySelector("#product-form-title").textContent = "Editar producto";
	document.querySelector("#save-product").textContent = "Guardar cambios";
	document.querySelector("#cancel-edit").hidden = false;
	productForm.scrollIntoView({ behavior: "smooth", block: "start" });
}

function addText(parent, tag, className, value) {
	const element = document.createElement(tag);
	if (className) element.className = className;
	element.textContent = value;
	parent.append(element);
	return element;
}

function renderProduct(product) {
	const card = document.createElement("article");
	card.className = "admin-product";
	const top = document.createElement("div");
	top.className = "admin-product-top";
	const image = document.createElement("img");
	image.src = product.image;
	image.alt = "";
	image.loading = "lazy";
	const summary = document.createElement("div");
	summary.className = "admin-product-summary";
	addText(summary, "h3", "", product.name);
	addText(summary, "p", "", `${categoryNames[product.category] || product.category} · ${new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(product.priceArs)}`);
	if (product.colors?.length) addText(summary, "p", "", `Colores: ${product.colors.join(", ")}`);
	addText(summary, "span", product.active ? "admin-status-active" : "admin-status-inactive", product.active ? "Publicado" : "Archivado");
	top.append(image, summary);
	const actions = document.createElement("div");
	actions.className = "admin-product-actions";
	const edit = document.createElement("button");
	edit.type = "button";
	edit.className = "admin-secondary-button";
	edit.textContent = "Editar";
	edit.addEventListener("click", () => editProduct(product));
	const visibility = document.createElement("button");
	visibility.type = "button";
	visibility.className = "admin-secondary-button";
	visibility.textContent = product.active ? "Archivar" : "Publicar";
	visibility.addEventListener("click", async () => {
		try {
			await request(`/api/admin/products/${product.id}/active`, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ active: !product.active }),
			});
			await loadProducts();
		} catch (error) {
			inventoryMessage.textContent = error.message;
		}
	});
	const remove = document.createElement("button");
	remove.type = "button";
	remove.className = "admin-danger-button";
	remove.textContent = "Eliminar";
	remove.setAttribute("aria-label", `Eliminar definitivamente ${product.name}`);
	remove.addEventListener("click", async () => {
		if (!window.confirm(`¿Eliminar definitivamente "${product.name}"? Se borrarán también sus talles y movimientos de inventario.`)) return;
		try {
			await request(`/api/admin/products/${product.id}`, { method: "DELETE" });
			if (productForm.elements.productId.value === String(product.id)) resetForm();
			inventoryMessage.textContent = "Producto eliminado definitivamente.";
			await Promise.all([loadProducts(), loadMovements()]);
		} catch (error) {
			inventoryMessage.textContent = error.message;
		}
	});
	actions.append(edit, visibility, remove);
	card.append(top, actions);

	const stockTable = document.createElement("div");
	stockTable.className = "admin-variant-list";
	product.variants.forEach((variant) => {
		const row = document.createElement("div");
		row.className = "admin-variant-row";
		addText(row, "strong", "", variant.size);
		addText(row, "span", "", `${variant.stock} u.`);
		stockTable.append(row);
	});
	card.append(stockTable);

	const stockForm = document.createElement("form");
	stockForm.className = "admin-stock-form";
	const size = document.createElement("select");
	size.name = "size";
	size.required = true;
	product.variants.forEach((variant) => {
		const option = document.createElement("option");
		option.value = variant.size;
		option.textContent = `Talle ${variant.size} · ${variant.stock} u.`;
		size.append(option);
	});
	const action = document.createElement("select");
	action.name = "action";
	action.setAttribute("aria-label", "Tipo de movimiento de stock");
	[
		["restock", "Ingresar stock"],
		["sale", "Venta presencial"],
		["adjust-up", "Ajuste: sumar"],
		["adjust-down", "Ajuste: restar"],
	].forEach(([value, label]) => {
		const option = document.createElement("option");
		option.value = value;
		option.textContent = label;
		action.append(option);
	});
	const quantity = document.createElement("input");
	quantity.name = "quantity";
	quantity.type = "number";
	quantity.min = "1";
	quantity.max = "10000";
	quantity.value = "1";
	quantity.required = true;
	quantity.setAttribute("aria-label", "Cantidad del movimiento");
	const note = document.createElement("input");
	note.name = "note";
	note.type = "text";
	note.maxLength = 200;
	note.placeholder = "Nota opcional";
	const save = document.createElement("button");
	save.type = "submit";
	save.className = "admin-primary-button";
	save.textContent = "Registrar";
	stockForm.append(size, action, quantity, note, save);
	stockForm.addEventListener("submit", async (event) => {
		event.preventDefault();
		const amount = Number(quantity.value);
		if (!Number.isInteger(amount) || amount < 1) return;
		const actionValue = action.value;
		const delta = actionValue === "sale" || actionValue === "adjust-down" ? -amount : amount;
		const reason = actionValue === "restock" ? "restock" : actionValue === "sale" ? "sale" : "adjustment";
		try {
			await request(`/api/admin/products/${product.id}/stock`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ size: size.value, delta, reason, note: note.value }),
			});
			inventoryMessage.textContent = "Movimiento de stock registrado.";
			await Promise.all([loadProducts(), loadMovements()]);
		} catch (error) {
			inventoryMessage.textContent = error.message;
		}
	});
	card.append(stockForm);
	return card;
}

async function loadProducts() {
	try {
		const { products } = await request("/api/admin/products", { cache: "no-store" });
		adminProducts.replaceChildren();
		if (products.length === 0) {
			addText(adminProducts, "p", "admin-muted", "Todavía no hay productos.");
			return;
		}
		products.forEach((product) => adminProducts.append(renderProduct(product)));
	} catch (error) {
		inventoryMessage.textContent = error.message;
		if (error.message.includes("sesión")) showDashboard(false);
	}
}

async function loadMovements() {
	try {
		const { movements } = await request("/api/admin/movements");
		movementList.replaceChildren();
		if (movements.length === 0) {
			addText(movementList, "p", "admin-muted", "Todavía no hay movimientos de inventario.");
			return;
		}
		movements.forEach((movement) => {
			const row = document.createElement("div");
			row.className = "movement-row";
			const date = new Date(`${movement.createdAt.replace(" ", "T")}Z`);
			const detail = `${movement.productName} · talle ${movement.size} · ${movement.reason}${movement.note ? ` · ${movement.note}` : ""}`;
			addText(row, "span", "", detail);
			addText(row, "strong", movement.delta > 0 ? "movement-in" : "movement-out", `${movement.delta > 0 ? "+" : ""}${movement.delta}`);
			addText(row, "time", "", Number.isNaN(date.getTime()) ? movement.createdAt : date.toLocaleString("es-AR"));
			movementList.append(row);
		});
	} catch (error) {
		inventoryMessage.textContent = error.message;
	}
}

buildSizeInputs(productForm.elements.category.value);
productForm.elements.category.addEventListener("change", () => {
	const variants = productForm.elements.productId.value ? selectedSizes() : null;
	buildSizeInputs(productForm.elements.category.value, variants);
});

loginForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	const message = document.querySelector("#login-message");
	message.textContent = "";
	const data = new FormData(loginForm);
	try {
		await request("/api/admin/login", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ username: data.get("username"), password: data.get("password") }),
		});
		loginForm.reset();
		showDashboard(true);
	} catch (error) {
		message.textContent = error.message;
	}
});

productForm.addEventListener("submit", async (event) => {
	event.preventDefault();
	productMessage.textContent = "";
	const formData = new FormData(productForm);
	const productId = formData.get("productId");
	const sizesToSave = [...productForm.querySelectorAll("[data-size-enabled]:checked")].map((checkbox) => ({
		size: checkbox.value,
		stock: Number(productForm.querySelector(`[data-size-stock="${checkbox.value}"]`).value),
	}));
	if (sizesToSave.length === 0) {
		productMessage.textContent = "Selecciona al menos un talle.";
		return;
	}
	formData.set("sizes", JSON.stringify(sizesToSave));
	const productData = Object.fromEntries(formData.entries());
	try {
		await request(productId ? `/api/admin/products/${productId}` : "/api/admin/products", {
			method: productId ? "PUT" : "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(productData),
		});
		resetForm();
		await loadProducts();
		await loadMovements();
		productMessage.textContent = productId ? "Producto actualizado." : "Producto creado.";
	} catch (error) {
		productMessage.textContent = error.message;
	}
});

document.querySelector("#cancel-edit").addEventListener("click", resetForm);
document.querySelector("#refresh-products").addEventListener("click", loadProducts);
document.querySelector("#refresh-movements").addEventListener("click", loadMovements);

logoutButton.addEventListener("click", async () => {
	try {
		await request("/api/admin/logout", { method: "POST" });
		showDashboard(false);
	} catch (error) {
		inventoryMessage.textContent = error.message;
	}
});

request("/api/admin/session")
	.then(({ authenticated }) => showDashboard(authenticated))
	.catch(() => {
		showDashboard(false);
		document.querySelector("#login-message").textContent = "No se pudo comprobar la sesión. Inicia la tienda con npm start.";
	});