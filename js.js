const formatPrice = (price) => new Intl.NumberFormat("es-AR", {
	style: "currency",
	currency: "ARS",
	maximumFractionDigits: 0,
}).format(price);

const categoryNames = {
	mujer: "Mujeres",
	hombre: "Hombres",
	ninos: "Niños",
	ninas: "Niñas",
	unisex_ninos: "Unisex niños",
	unisex_adultos: "Unisex adultos",
};
const categoryHeroImages = {
	mujer: "/assets/mujer-portada.jpg",
	hombre: "/assets/hombre-portada.jpg",
	ninos: "/assets/ni%C3%B1o-portada.webp",
	ninas: "/assets/ni%C3%B1a-portada.jpg",
	unisex_ninos: "/assets/ni%C3%B1os-unisex-portada.png",
	unisex_adultos: "/assets/unisex-portada.jpg",
};
const categoryPaths = {
	mujeres: "mujer",
	hombres: "hombre",
	ninos: "ninos",
	ninas: "ninas",
	unisex: "unisex_adultos",
	"unisex-adultos": "unisex_adultos",
	"unisex-ninos": "unisex_ninos",
};
const adultSizes = ["S", "M", "L", "XL", "XXL", "XXXL"];
const childrenSizes = ["4", "6", "8", "10", "12", "14", "16"];
const supportedSizes = new Set([...adultSizes, ...childrenSizes]);

const womenProductGrid = document.querySelector("#women-product-grid");

if (womenProductGrid) {
	const status = document.querySelector("#catalog-status");
	const sortFilter = document.querySelector("#catalog-sort");
	const colorFilter = document.querySelector("#catalog-color");
	const sizeFilter = document.querySelector("#catalog-size");
	const categoryPage = window.location.pathname.replace(/\/+$/, "").split("/").pop().replace(/\.html$/i, "");
	const category = new URLSearchParams(window.location.search).get("category") || categoryPaths[categoryPage];
	const categoryName = categoryNames[category];
	const sizeOrder = ["ninos", "ninas", "unisex_ninos"].includes(category)
		? [...childrenSizes, ...adultSizes]
		: [...adultSizes, ...childrenSizes];

	function populateFilter(select, values) {
		const selectedValue = select.value;
		select.replaceChildren(select.options[0]);
		values.forEach((value) => {
			const option = document.createElement("option");
			option.value = value;
			option.textContent = value;
			select.append(option);
		});
		select.value = values.includes(selectedValue) ? selectedValue : "";
	}

	function renderProduct(product) {
		const card = document.createElement("article");
		card.className = "women-product";
		card.dataset.productId = product.id;
		card.dataset.productName = product.name;
		card.dataset.productCategory = categoryName;
		card.dataset.productPrice = product.priceArs;

		const imageWrap = document.createElement("div");
		imageWrap.className = "women-product-image";
		const image = document.createElement("img");
		image.src = product.image;
		image.alt = product.name;
		image.loading = "lazy";
		const label = document.createElement("span");
		label.className = "product-label";
		label.textContent = categoryName.toUpperCase();
		imageWrap.append(image, label);

		const details = document.createElement("div");
		details.className = "women-product-info";
		const text = document.createElement("div");
		const name = document.createElement("h3");
		name.textContent = product.name;
		const description = document.createElement("p");
		description.className = "women-product-description";
		description.textContent = product.description;
		const price = document.createElement("p");
		price.className = "women-product-price";
		price.textContent = formatPrice(product.priceArs);
		text.append(name, description, price);
		details.append(text);

		const controls = document.createElement("div");
		controls.className = "women-product-controls";
		const colorLabel = document.createElement("label");
		colorLabel.textContent = "Color";
		const colorSelect = document.createElement("select");
		colorSelect.dataset.productColor = "";
		colorSelect.setAttribute("aria-label", `Color para ${product.name}`);
		const colors = product.colors.length ? product.colors : ["Sin especificar"];
		colors.forEach((color) => {
			const option = document.createElement("option");
			option.value = color;
			option.textContent = color;
			colorSelect.append(option);
		});
		colorLabel.append(colorSelect);

		const sizeLabel = document.createElement("label");
		sizeLabel.textContent = "Talle";
		const sizeSelect = document.createElement("select");
		sizeSelect.dataset.productSize = "";
		sizeSelect.setAttribute("aria-label", `Talle para ${product.name}`);
		let availableVariants = 0;
		product.variants.filter((variant) => supportedSizes.has(variant.size)).forEach((variant) => {
			const option = document.createElement("option");
			option.value = variant.size;
			option.textContent = variant.size;
			option.disabled = !variant.available;
			option.dataset.stock = variant.stock;
			if (variant.available) availableVariants += 1;
			sizeSelect.append(option);
		});
		if (availableVariants === 0) {
			const unavailable = document.createElement("option");
			unavailable.textContent = "Sin stock";
			unavailable.value = "";
			unavailable.selected = true;
			sizeSelect.append(unavailable);
		}
		sizeLabel.append(sizeSelect);

		const quantityLabel = document.createElement("label");
		quantityLabel.className = "product-quantity-label";
		quantityLabel.textContent = "Cantidad";
		const quantityInput = document.createElement("input");
		quantityInput.type = "number";
		quantityInput.min = "1";
		quantityInput.max = "10";
		quantityInput.value = "1";
		quantityInput.inputMode = "numeric";
		quantityInput.dataset.productQuantity = "";
		quantityInput.setAttribute("aria-label", `Cantidad de ${product.name}`);
		const stockWarning = document.createElement("span");
		stockWarning.className = "stock-warning";
		stockWarning.setAttribute("role", "alert");
		stockWarning.hidden = true;
		quantityInput.addEventListener("input", () => {
			stockWarning.hidden = true;
		});
		sizeSelect.addEventListener("change", () => {
			stockWarning.hidden = true;
		});
		quantityLabel.append(quantityInput, stockWarning);

		const addButton = document.createElement("button");
		addButton.className = "add-to-cart";
		addButton.type = "button";
		addButton.dataset.addToCart = "";
		addButton.textContent = availableVariants ? "Agregar" : "Agotado";
		addButton.disabled = availableVariants === 0;
		controls.append(colorLabel, sizeLabel, quantityLabel, addButton);

		card.append(imageWrap, details, controls);
		return card;
	}

	let catalogProducts = [];
	function renderCatalog() {
		let filteredProducts = catalogProducts.filter((product) => {
			const matchesColor = !colorFilter.value || (product.colors || []).includes(colorFilter.value);
			const matchesSize = !sizeFilter.value || product.variants.some((variant) => variant.size === sizeFilter.value && variant.available);
			return matchesColor && matchesSize;
		});
		if (sortFilter.value === "name-asc") {
			filteredProducts.sort((a, b) => a.name.localeCompare(b.name, "es"));
		} else if (sortFilter.value === "name-desc") {
			filteredProducts.sort((a, b) => b.name.localeCompare(a.name, "es"));
		} else if (sortFilter.value === "price-asc") {
			filteredProducts.sort((a, b) => a.priceArs - b.priceArs);
		} else if (sortFilter.value === "price-desc") {
			filteredProducts.sort((a, b) => b.priceArs - a.priceArs);
		}
		womenProductGrid.replaceChildren(...filteredProducts.map(renderProduct));
		status.textContent = filteredProducts.length
			? ""
			: catalogProducts.length ? "No hay prendas que coincidan con esos filtros." : "No hay productos publicados en esta categoría.";
	}

	if (!categoryName) {
		status.textContent = "La categoría solicitada no es válida.";
	} else {
		document.title = `Catálogo ${categoryName} | Los Olivos Indumentaria`;
		document.querySelector("#catalog-nav-category").textContent = categoryName;
		document.querySelector("#catalog-hero-image").src = categoryHeroImages[category];
		document.querySelector("#catalog-hero-label").textContent = `Los Olivos Indumentaria / ${categoryName.toUpperCase()}`;
		document.querySelector("#catalog-section-label").textContent = `SELECCIÓN ${categoryName.toUpperCase()}`;
		document.querySelector("#catalog-title").textContent = `Prendas para ${categoryName.toLowerCase()}`;

		fetch(`/api/products?category=${encodeURIComponent(category)}`)
			.then((response) => {
				if (!response.ok) throw new Error("No se pudo consultar el catálogo.");
				return response.json();
			})
			.then(({ products }) => {
				catalogProducts = products;
				const colors = [...new Set(products.flatMap((product) => product.colors || []))]
					.sort((a, b) => a.localeCompare(b, "es"));
				const sizes = [...new Set(products.flatMap((product) =>
					product.variants.filter((variant) => variant.available).map((variant) => variant.size).filter((size) => supportedSizes.has(size))
				))].sort((a, b) => sizeOrder.indexOf(a) - sizeOrder.indexOf(b));
				populateFilter(colorFilter, colors);
				populateFilter(sizeFilter, sizes);
				renderCatalog();
			})
			.catch(() => {
				status.textContent = "No se pudo cargar el catálogo. Inicia la tienda con npm start.";
			});
	}
	[sortFilter, colorFilter, sizeFilter].forEach((filter) => filter.addEventListener("change", renderCatalog));
}

const bagItems = document.querySelector("#bag-items");

if (bagItems) {
	const bagCount = document.querySelector("#bag-count");
	const bagTotal = document.querySelector("#bag-total");
	const checkoutButton = document.querySelector("#checkout-button");
	const checkoutStatus = document.querySelector("#checkout-status");
	const storageKey = "ales-women-bag";
	const currency = new Intl.NumberFormat("es-AR", {
		style: "currency",
		currency: "ARS",
		maximumFractionDigits: 0,
	});
	let bag = [];

	try {
		const savedBag = JSON.parse(localStorage.getItem(storageKey) || "[]");
		if (Array.isArray(savedBag)) {
			bag = savedBag.filter((item) =>
				typeof item.id === "string" &&
				typeof item.name === "string" &&
				Number.isInteger(item.price) &&
				typeof item.size === "string" &&
				Number.isInteger(item.quantity) &&
				item.quantity > 0
			);
		}
	} catch {
		bag = [];
	}

	const saveBag = () => {
		try {
			localStorage.setItem(storageKey, JSON.stringify(bag));
			return true;
		} catch {
			checkoutStatus.textContent = "No se pudo guardar la bolsa en este navegador.";
			return false;
		}
	};

	const renderBag = () => {
		bagItems.replaceChildren();
		const itemCount = bag.reduce((total, item) => total + item.quantity, 0);
		const total = bag.reduce((sum, item) => sum + item.price * item.quantity, 0);
		bagCount.textContent = `(${itemCount})`;
		bagTotal.textContent = currency.format(total);

		if (bag.length === 0) {
			checkoutButton.removeAttribute("href");
			checkoutButton.setAttribute("aria-disabled", "true");
			checkoutButton.setAttribute("tabindex", "-1");
			const emptyMessage = document.createElement("p");
			emptyMessage.className = "bag-empty";
			emptyMessage.textContent = "Todavía no agregaste prendas.";
			bagItems.append(emptyMessage);
			return;
		}

		bag.forEach((item, index) => {
			const row = document.createElement("div");
			row.className = "bag-item";

			const details = document.createElement("div");
			details.className = "bag-item-details";
			const name = document.createElement("strong");
			name.textContent = item.name;
			const meta = document.createElement("span");
			meta.textContent = `${item.category ? `${item.category} · ` : ""}${item.color && item.color !== "Sin especificar" ? `Color ${item.color} · ` : ""}Talle ${item.size} · Cant. ${item.quantity}`;
			details.append(name, meta);

			const price = document.createElement("span");
			price.className = "bag-item-price";
			price.textContent = currency.format(item.price * item.quantity);

			const remove = document.createElement("button");
			remove.className = "remove-item";
			remove.type = "button";
			remove.textContent = "Quitar";
			remove.setAttribute("aria-label", `Quitar ${item.name}, ${item.color ? `color ${item.color}, ` : ""}talle ${item.size}`);
			remove.addEventListener("click", () => {
				bag.splice(index, 1);
				saveBag();
				renderBag();
			});

			row.append(details, price, remove);
			bagItems.append(row);
		});

		const itemLines = bag.map((item, index) => [
			`${index + 1}. ${item.name}`,
			...(item.category ? [`Categoría: ${item.category}`] : []),
			...(item.color && item.color !== "Sin especificar" ? [`Color: ${item.color}`] : []),
			`Talle: ${item.size}`,
			`Cantidad: ${item.quantity}`,
			`Precio unitario: ${currency.format(item.price)}`,
			`Subtotal: ${currency.format(item.price * item.quantity)}`,
		].join("\n"));
		const message = [
			"Hola, quiero consultar por estas prendas:",
			"",
			itemLines.join("\n\n"),
			"",
			`Total estimado: ${currency.format(total)}`,
			"¿Me confirman disponibilidad y cómo coordinar la compra?",
		].join("\n");
		checkoutButton.href = `https://wa.me/543544448373?text=${encodeURIComponent(message)}`;
		checkoutButton.removeAttribute("aria-disabled");
		checkoutButton.removeAttribute("tabindex");
	};

	checkoutButton.addEventListener("click", () => {
		if (bag.length === 0) return;
		bag = [];
		const saved = saveBag();
		window.setTimeout(() => {
			renderBag();
			if (saved) {
				document.querySelector("#catalog-status").textContent = "La bolsa quedó vacía para tu próxima compra.";
			}
		}, 0);
	});

	womenProductGrid.addEventListener("click", (event) => {
		const button = event.target.closest("[data-add-to-cart]");
		if (!button || button.disabled) return;
			const product = button.closest("[data-product-id]");
			const sizeSelect = product.querySelector("[data-product-size]");
			const size = sizeSelect.value;
			const color = product.querySelector("[data-product-color]").value;
			const quantityInput = product.querySelector("[data-product-quantity]");
			const stockWarning = product.querySelector(".stock-warning");
			const quantity = Number(quantityInput.value);
			const status = document.querySelector("#catalog-status");
			const availableStock = Number(sizeSelect.selectedOptions[0]?.dataset.stock || 0);
			const existingItem = bag.find((item) =>
				item.id === product.dataset.productId && item.size === size && (item.color || "Sin especificar") === color
			);

			if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
				quantityInput.focus();
				if (status) status.textContent = "Ingresa una cantidad entre 1 y 10.";
				return;
			}

			const availableToAdd = Math.max(availableStock - (existingItem?.quantity || 0), 0);
			if (quantity > availableToAdd) {
				quantityInput.focus();
				stockWarning.textContent = `No hay stock suficiente. Quedan ${availableToAdd} unidades para el talle ${size}.`;
				stockWarning.hidden = false;
				return;
			}

			const productData = {
				id: product.dataset.productId,
				name: product.dataset.productName,
				category: product.dataset.productCategory,
				price: Number(product.dataset.productPrice),
				color,
				size,
				quantity,
			};

			if (existingItem) {
				existingItem.quantity += quantity;
			} else {
				bag.push(productData);
			}

			if (status) status.textContent = `${productData.name}, ${color !== "Sin especificar" ? `color ${color}, ` : ""}talle ${size}, agregado a la bolsa.`;
			quantityInput.value = "1";
			stockWarning.hidden = true;
			saveBag();
			renderBag();
	});

	renderBag();
}
