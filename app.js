/* ==========================================================================
   Niebla · Tostaduría mágica — lógica del sitio (vanilla JS, sin build)
   --------------------------------------------------------------------------
   Catálogo: Google Sheet con columnas
   id,nombre,categoria,origen,proceso,tueste,notas_sabor,fecha_tostado,formato,
   molienda,precio_clp,stock,descripcion,imagen_url,visible,altura,variedad
   - Una fila por producto + formato. Filas con el mismo id = mismo café.
   - imagen_url: ruta de la etiqueta (ej: assets/labels/vampiros.webp) o URL completa.
   - altura y variedad son opcionales (ej: "1400 msnm", "Parainema").
   - visible = NO oculta la fila.
   - molienda: opciones separadas por "|" (ej: Grano|Molido espresso|Molido filtro).
   - fecha_tostado: ya no se muestra en el sitio; la columna puede quedar vacía o no existir (se ignora).
   ========================================================================== */
(() => {
  "use strict";

  /* ---------- Configuración ---------- */
  // Pegar aquí el enlace de Google Sheets > Archivo > Compartir > Publicar en la web > (hoja) > CSV.
  // Ej: "https://docs.google.com/spreadsheets/d/e/2PACX-XXXX/pub?gid=0&single=true&output=csv"
  // Mientras esté vacío (o falle), se usa assets/productos-ejemplo.csv y se muestra el aviso "Datos de ejemplo".
  const PROMO = { precio: 10000, excluir: ["espantapajaros-descafeinado"], desde: Date.parse("2026-11-02T00:00:00-03:00"), hasta: Date.parse("2026-11-08T23:59:59-03:00") };
  const promoOn = () => { const t = Date.now(); return t >= PROMO.desde && t <= PROMO.hasta; };
  const SHEET_CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vR3q6EliurFneCq_EGOYeC24JWwfwXeNEB3nK0h0StznvtLdKEsoLL2iW-ts4K6KXtlrzdmt6tdstM5/pub?gid=356496886&single=true&output=csv";
  const LOCAL_CSV_URL = "assets/productos-ejemplo.csv";
  const WA_NUMBER = "56940220026";
  const CART_KEY = "niebla-carrito-v1";
  const NAME_KEY = "niebla-nombre-v1";
  const SITE_URL = "https://nieblacoffee.cl/";
  // Mantener los mismos premios en BARAJA_PREMIOS de apps-script/clientes.gs
  const BARAJA_PREMIOS = [
    { premio: "10 % de descuento en tu primera compra", codigo: "NIEBLA10", corto: "10 %", detalle: "en tu primera compra" },
    { premio: "15 % de descuento en tu primera compra", codigo: "NIEBLA15", corto: "15 %", detalle: "en tu primera compra" },
    { premio: "10 % de descuento en Atelier de Niebla", codigo: "ATELIER10", corto: "10 %", detalle: "en Atelier de Niebla" },
    { premio: "20 % de descuento en Atelier de Niebla", codigo: "ATELIER20", corto: "20 %", detalle: "en Atelier de Niebla" },
  ];

  const DESCUENTOS_CARRITO = { NIEBLA10: 10, NIEBLA15: 15 }; // descuentos de primera compra sobre el subtotal de productos
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Utilidades ---------- */
  const clp = (n) => "$" + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // encodeURIComponent + paréntesis codificados (algunas apps cortan el enlace en ")")
  const waLink = (text) => `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(text).replace(/[()]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())}`;


  /* ---------- CSV robusto (RFC 4180: comillas, comas y saltos dentro de campos, "" escapadas) ---------- */
  function parseCSV(text) {
    const rows = [];
    let row = [], field = "", i = 0, q = false;
    text = String(text).replace(/^\uFEFF/, "");
    while (i < text.length) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          q = false; i++; continue;
        }
        field += c; i++; continue;
      }
      if (c === '"') { q = true; i++; continue; }
      if (c === ",") { row.push(field); field = ""; i++; continue; }
      if (c === "\r") { i++; continue; }
      if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; i++; continue; }
      field += c; i++;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    const nonEmpty = rows.filter((r) => r.some((v) => v.trim() !== ""));
    if (!nonEmpty.length) return [];
    const head = nonEmpty[0].map((h) => h.trim().toLowerCase());
    return nonEmpty.slice(1).map((r) => Object.fromEntries(head.map((h, k) => [h, (r[k] ?? "").trim()])));
  }

  const isHidden = (v) => /^(no|false|0|n)$/i.test(String(v || "").trim());
  const toInt = (v) => { const n = parseInt(String(v).replace(/[^\d-]/g, ""), 10); return Number.isFinite(n) ? n : 0; };

  const LABEL_BY_ID = { gabriela: "espantapajaros-gabriela", huila: "huila-2026-11" };
  const safeImg = (u) => {
    const v = String(u || "").trim(); if (!v) return "";
    try { const x = new URL(v, location.href); return x.protocol === "https:" || (x.origin === location.origin && !/^[a-z][a-z0-9+.-]*:/i.test(v)) ? v : ""; } catch { return ""; }
  };
  function groupProducts(rows) {
    const map = new Map();
    for (const r of rows) {
      if (!r.id || isHidden(r.visible)) continue;
      if (!map.has(r.id)) {
        map.set(r.id, {
          id: r.id, nombre: r.nombre, categoria: r.categoria, origen: r.origen, proceso: r.proceso,
          tueste: r.tueste, notas: (r.notas_sabor || "").split(/[,;·]/).map((s) => s.trim()).filter(Boolean),
          descripcion: r.descripcion, imagen: r.imagen_url,
          altura: r.altura, variedad: r.variedad, formatos: [],
        });
      }
      const p = map.get(r.id);
      // Si alguna fila del grupo trae más info, se completa
      for (const k of ["nombre", "categoria", "origen", "proceso", "tueste", "descripcion", "altura", "variedad"]) if (!p[k] && r[k]) p[k] = r[k];
      if (!p.imagen && r.imagen_url) p.imagen = safeImg(r.imagen_url);
      // Sin imagen_url en la hoja: se usa la etiqueta por id (assets/labels/<id>.webp); si no existe, cae a la bolsa ilustrada.
      if (!p.imagen && !r.imagen_url && r.id) p.imagen = safeImg(`assets/labels/${LABEL_BY_ID[r.id] || r.id}.webp`);
      p.formatos.push({
        formato: r.formato || "Único",
        precio: toInt(r.precio_clp),
        stock: hasStock(r.stock),
        low: isLowStock(r.stock),
        moliendas: (r.molienda || "").split(/[|;]/).map((s) => s.trim()).filter(Boolean),
      });
    }
    const list = [...map.values()];
    // Promo de Carlos: 250 g a $10.000 hasta el 8-nov-2026 23:59:59 (Chile, UTC-3). Después se apaga sola.
    if (promoOn()) for (const p of list) if (!PROMO.excluir.includes(p.id)) for (const f of p.formatos) {
      if (grams(f.formato) === 250 && f.precio > PROMO.precio) { f.precioNormal = f.precio; f.precio = PROMO.precio; }
    }
    for (const p of list) {
      p.formatos.sort((a, b) => grams(a.formato) - grams(b.formato));
      for (const f of p.formatos) if (!f.moliendas.length) f.moliendas = ["Grano", "Molido"];
    }
    // Disponibles primero, agotados al final
    return list.sort((a, b) => (totalStock(b) > 0) - (totalStock(a) > 0));
  }
  function grams(f) {
    const m = String(f).toLowerCase().replace(",", ".").match(/([\d.]+)\s*(kg|g)/);
    return m ? parseFloat(m[1]) * (m[2] === "kg" ? 1000 : 1) : 1e9;
  }
  const totalStock = (p) => p.formatos.reduce((s, f) => s + Math.max(0, f.stock), 0);
  const stockState = (f) => (f.stock <= 0 ? { key: "out", label: "Sin stock" } : f.low ? { key: "low", label: "Poco stock" } : { key: "ok", label: "Con stock" });
  // Stock: "SI" / "Con stock" / cualquier número > 0 = hay (tope 99 por carrito);
  // "poco stock" / "poco" = hay, con badge «Poco stock»; vacío, "NO", "Sin stock", "Agotado" o 0 = no hay.
  function normStock(v) {
    return String(v || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  function isLowStock(v) { return /^(poco stock|poco)$/.test(normStock(v)); }
  function hasStock(v) {
    const t = normStock(v);
    if (!t || /^(no|sin stock|agotado|0+)$/.test(t)) return 0;
    if (/^\d+$/.test(t)) return parseInt(t, 10) > 0 ? 99 : 0;
    return /^(si|s|yes|hay|con stock|disponible|x|poco stock|poco)$/.test(t) ? 99 : 0;
  }

  async function fetchText(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
    return res.text();
  }

  async function loadCatalog() {
    if (SHEET_CSV_URL) {
      try {
        const rows = parseCSV(await fetchText(SHEET_CSV_URL));
        const prods = groupProducts(rows);
        if (prods.length) return { prods, demo: false };
        console.warn("[Niebla] La planilla no trajo productos visibles; usando CSV de ejemplo.");
      } catch (e) {
        console.warn("[Niebla] No se pudo leer la planilla publicada; usando CSV de ejemplo.", e);
      }
    }
    const rows = parseCSV(await fetchText(LOCAL_CSV_URL));
    return { prods: groupProducts(rows), demo: true };
  }

  /* ---------- Placeholder de bolsa (SVG) ---------- */
  const BAGS = [
    { body: "#1b1614", edge: "#2c2320", label: "#D8C7A1" },
    { body: "#4A281B", edge: "#5d3424", label: "#E6D6B0" },
    { body: "#1D2720", edge: "#2a372e", label: "#D8C7A1" },
  ];
  function bagSVG(p, idx) {
    const c = BAGS[idx % BAGS.length];
    const words = String(p.nombre || "").replace(/\(.*?\)/g, "").trim().split(/\s+/);
    const l1 = words.shift() || "";
    const l2 = words.join(" ");
    const uid = "b" + idx;
    const meta = [p.proceso, p.tueste].filter(Boolean).join(" · ").toUpperCase();
    // tamaño de letra que cabe en la etiqueta (ancho aprox. en unidades SVG)
    const fit = (txt, max, width, k = 0.8) => Math.min(max, +(width / Math.max(1, txt.length * k)).toFixed(2));
    return `
<svg viewBox="0 0 400 300" role="img" aria-label="Ilustración provisoria de bolsa de café ${esc(p.nombre)}" preserveAspectRatio="xMidYMid meet">
  <defs>
    <radialGradient id="${uid}g" cx="50%" cy="55%" r="50%"><stop offset="0" stop-color="#E0A840" stop-opacity=".28"/><stop offset="1" stop-color="#E0A840" stop-opacity="0"/></radialGradient>
    <linearGradient id="${uid}s" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".25" stop-color="#fff" stop-opacity=".07"/><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient>
  </defs>
  <ellipse cx="200" cy="160" rx="170" ry="130" fill="url(#${uid}g)"/>
  <ellipse cx="200" cy="272" rx="88" ry="9" fill="#000" opacity=".55"/>
  <path d="M138 44 h124 l6 16 v186 q0 20 -20 22 h-96 q-20 -2 -20 -22 v-186 z" fill="${c.body}" stroke="${c.edge}" stroke-width="1.5"/>
  <path d="M138 44 h124 l6 16 v186 q0 20 -20 22 h-96 q-20 -2 -20 -22 v-186 z" fill="url(#${uid}s)"/>
  <rect x="136" y="44" width="128" height="12" rx="2" fill="${c.edge}"/>
  <line x1="140" y1="68" x2="260" y2="68" stroke="#000" stroke-opacity=".4" stroke-dasharray="3 3"/>
  <circle cx="200" cy="84" r="7" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="2"/>
  <rect x="152" y="104" width="96" height="124" rx="6" fill="${c.label}"/>
  <rect x="157" y="109" width="86" height="114" rx="4" fill="none" stroke="#4A281B" stroke-opacity=".55" stroke-width=".8"/>
  <text x="200" y="130" text-anchor="middle" font-family="Amarante, serif" font-size="13" letter-spacing="2.5" fill="#1a110c">NIEBLA</text>
  <line x1="176" y1="138" x2="224" y2="138" stroke="#A75A2B" stroke-width=".8"/>
  <text x="200" y="160" text-anchor="middle" font-family="Amarante, serif" font-size="${fit(l1, 11, 76)}" font-weight="600" letter-spacing="1" fill="#2a1a12">${esc(l1.toUpperCase())}</text>
  <text x="200" y="174" text-anchor="middle" font-family="Amarante, serif" font-size="${fit(l2, 10, 76)}" letter-spacing="1" fill="#2a1a12">${esc(l2.toUpperCase())}</text>
  <text x="200" y="194" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="${fit(meta, 6.5, 78, 0.68)}" letter-spacing=".6" fill="#4A281B">${esc(meta)}</text>
  <circle cx="232" cy="212" r="9" fill="#8E2A22"/><circle cx="232" cy="212" r="5.8" fill="none" stroke="#5e1a15" stroke-width="1"/>
  <text x="187" y="214" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="4.6" letter-spacing=".8" fill="#4A281B" opacity=".7">IMAGEN PROVISORIA</text>
</svg>`;
  }

  /* ---------- Render de productos ---------- */
  let PRODUCTS = [];
  const selection = new Map(); // id -> { f: índice formato, m: molienda }
  const productById = (id) => PRODUCTS.find((p) => p.id === id);

  function firstAvailable(p) { const i = p.formatos.findIndex((f) => f.stock > 0); return i < 0 ? 0 : i; }

  function roastDots(t) {
    const lvl = /oscur/i.test(t) ? 3 : /medi/i.test(t) ? 2 : /clar/i.test(t) ? 1 : 0;
    if (!lvl) return "";
    return `<span class="roast-dots" aria-hidden="true">${[1, 2, 3].map((n) => `<i class="${n <= lvl ? "on" : ""}"></i>`).join("")}</span>`;
  }

  // Si la etiqueta no existe (aún sin foto), se muestra la bolsa ilustrada en su lugar.
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.closest(".product__media")) return;
    const card = img.closest(".product"); const idx = PRODUCTS.findIndex((x) => x.id === card?.dataset.id);
    if (idx < 0) return;
    PRODUCTS[idx].imagen = "";
    img.closest(".product__media").classList.remove("product__media--label");
    img.outerHTML = bagSVG(PRODUCTS[idx], idx);
  }, true);

  function cardHTML(p, idx) {
    const sel = selection.get(p.id);
    const f = p.formatos[sel.f];
    const st = stockState(f);
    const allOut = totalStock(p) <= 0;
    const media = p.imagen
      ? `<img src="${esc(p.imagen)}" alt="Etiqueta de ${esc(p.nombre)}${p.origen ? ` · ${esc(p.origen)}` : ""}" width="520" height="800" loading="lazy" decoding="async">`
      : bagSVG(p, idx);
    return `
    <article class="card product reveal ${allOut ? "is-out" : ""}" data-id="${esc(p.id)}" style="--d:${(idx % 3) * 0.08}s">
      <div class="product__media ${p.imagen ? "product__media--label" : ""}">
        ${media}
        <div class="product__badges">
          <span class="badge badge--${st.key}" data-role="stock">${st.label}</span>
        </div>
      </div>
      <div class="product__body">
        <p class="product__origin">${esc(p.origen || "")}${p.categoria ? ` · ${esc(p.categoria)}` : ""}</p>
        <h3 class="product__name">${esc(p.nombre)}</h3>
        <dl class="product__meta">
          ${p.altura ? `<div><dt>Altura</dt><dd>${esc(p.altura)}</dd></div>` : ""}
          ${p.variedad ? `<div><dt>Variedad</dt><dd>${esc(p.variedad)}</dd></div>` : ""}
          ${p.proceso ? `<div><dt>Proceso</dt><dd>${esc(p.proceso)}</dd></div>` : ""}
          ${p.tueste ? `<div><dt>Tueste</dt><dd>${esc(p.tueste)}${roastDots(p.tueste)}</dd></div>` : ""}
        </dl>
        ${p.notas.length ? `<ul class="notes" aria-label="Notas de sabor">${p.notas.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
        ${p.descripcion ? `<p class="product__desc">${esc(p.descripcion)}</p>` : ""}
        <div class="product__opts">
          <div>
            <span class="opt-label" id="fl-${esc(p.id)}">Formato</span>
            <div class="seg" role="group" aria-labelledby="fl-${esc(p.id)}">
              ${p.formatos.map((fo, i) => `<button type="button" data-act="fmt" data-i="${i}" aria-pressed="${i === sel.f}" class="${fo.stock <= 0 ? "is-out" : ""}" ${fo.stock <= 0 ? `title="Sin stock"` : ""}>${esc(fo.formato)}</button>`).join("")}
            </div>
          </div>
          <label>
            <span class="opt-label">Molienda</span>
            <span class="select"><select data-act="mol" ${f.stock <= 0 ? "disabled" : ""}>${f.moliendas.map((m) => `<option ${m === sel.m ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></span>
          </label>
        </div>
        <div class="product__buy">
          <p class="price" data-role="price">${f.precioNormal ? `<s class="price__was">${clp(f.precioNormal)}</s> ` : ""}${clp(f.precio)}<small>${esc(f.formato)}</small></p>
          <button type="button" class="btn btn--primary" data-act="add" ${f.stock <= 0 ? "disabled" : ""}>${f.stock <= 0 ? "Sin stock" : "Añadir"}</button>
        </div>
      </div>
    </article>`;
  }

  function renderProducts() {
    const box = $("#products");
    if (!PRODUCTS.length) { box.innerHTML = `<p class="products__error">Por ahora no hay cafés publicados. Escríbenos por WhatsApp y te contamos qué hay detrás de la niebla.</p>`; return; }
    PRODUCTS.forEach((p) => {
      if (!selection.has(p.id)) { const i = firstAvailable(p); selection.set(p.id, { f: i, m: p.formatos[i].moliendas[0] }); }
    });
    box.innerHTML = PRODUCTS.map(cardHTML).join("");
    observeReveals(box);
  }

  function rerenderCard(id) {
    const p = productById(id);
    const old = $(`.product[data-id="${CSS.escape(id)}"]`);
    if (!p || !old) return;
    const tmp = document.createElement("div");
    tmp.innerHTML = cardHTML(p, PRODUCTS.indexOf(p));
    const card = tmp.firstElementChild;
    card.classList.add("is-in");
    old.replaceWith(card);
  }

  $("#products").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn || btn.tagName === "SELECT") return;
    const id = btn.closest(".product").dataset.id;
    const p = productById(id);
    const sel = selection.get(id);
    if (btn.dataset.act === "fmt") {
      sel.f = +btn.dataset.i;
      const mol = p.formatos[sel.f].moliendas;
      if (!mol.includes(sel.m)) sel.m = mol[0];
      rerenderCard(id);
      $(`.product[data-id="${CSS.escape(id)}"] [data-act="fmt"][data-i="${sel.f}"]`)?.focus();
    } else if (btn.dataset.act === "add") {
      const f = p.formatos[sel.f];
      addToCart(p, f, sel.m);
    }
  });
  $("#products").addEventListener("change", (e) => {
    if (e.target.dataset.act !== "mol") return;
    selection.get(e.target.closest(".product").dataset.id).m = e.target.value;
  });

  /* ---------- Carrito (localStorage) ---------- */
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem(CART_KEY)) || []; if (!Array.isArray(cart)) cart = []; } catch { cart = []; }
  cart = cart.filter((i) => i && typeof i.id === "string" && i.id && typeof i.key === "string")
    .map((i) => ({ ...i, qty: Math.min(99, Math.max(1, parseInt(i.qty, 10) || 1)), precio: Math.max(0, parseInt(i.precio, 10) || 0) }));
  const saveCart = () => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch { /* modo privado */ } };
  const keyOf = (id, formato, molienda) => `${id}|${formato}|${molienda}`;
  function stockFor(item) {
    const p = productById(item.id); if (!p) return Infinity;
    const f = p.formatos.find((x) => x.formato === item.formato); return f ? f.stock : 0;
  }
  const qtyOfFormat = (id, formato) => cart.filter((i) => i.id === id && i.formato === formato).reduce((s, i) => s + i.qty, 0);

  function addToCart(p, f, molienda) {
    if (f.stock <= 0) return;
    if (qtyOfFormat(p.id, f.formato) >= f.stock) { toast(`Máximo por pedido: ${p.nombre} ${f.formato}`); return; }
    const key = keyOf(p.id, f.formato, molienda);
    const it = cart.find((i) => i.key === key);
    if (it) { if (it.qty >= 99) return; it.qty++; }
    else cart.push({ key, id: p.id, nombre: p.nombre, formato: f.formato, molienda, precio: f.precio, qty: 1 });
    saveCart(); renderCart();
    toast(`Añadido: ${p.nombre} ${f.formato} (${molienda})`);
    const fab = $("#cart-open"); fab.classList.remove("bump"); void fab.offsetWidth; fab.classList.add("bump");
  }

  function reconcileCart() {
    // Actualiza precios/stock con el catálogo cargado
    cart = cart.filter((i) => {
      const p = productById(i.id); if (!p) return false;
      const f = p.formatos.find((x) => x.formato === i.formato); if (!f || f.stock <= 0) return false;
      i.precio = f.precio; i.nombre = p.nombre; return true;
    });
    for (const i of cart) {
      const max = stockFor(i); const used = qtyOfFormat(i.id, i.formato);
      if (used > max) i.qty = Math.max(1, i.qty - (used - max));
    }
    saveCart();
  }

  const cartTotal = () => cart.reduce((s, i) => s + i.precio * i.qty, 0);
  const DISCOUNT_KEY = "niebla-descuento-v1";
  const normalizeCode = (v) => String(v || "").replace(/\s+/g, "").toUpperCase();
  const cartDiscountRate = (code) => Object.prototype.hasOwnProperty.call(DESCUENTOS_CARRITO, code) ? DESCUENTOS_CARRITO[code] : 0;
  let discountCode = "";
  try { const savedCode = normalizeCode(sessionStorage.getItem(DISCOUNT_KEY)); if (cartDiscountRate(savedCode)) discountCode = savedCode; } catch { /* */ }
  function orderTotals() {
    const subtotal = cartTotal();
    const rate = cart.length ? cartDiscountRate(discountCode) : 0;
    const descuento = Math.round(subtotal * rate / 100);
    return { subtotal, rate, descuento, total: subtotal - descuento };
  }
  const cartCount = () => cart.reduce((s, i) => s + i.qty, 0);

  /* ---------- Checkout: datos del cliente ---------- */
  const FORM_KEY = "niebla-checkout-v1";
  const co = (id) => $("#co-" + id);
  const SHIP_FIELDS = ["rut", "phone", "email", "region", "city", "comuna", "street", "depto", "ref"];
  const touched = new Set();

  function cleanRut(v) { return String(v).toUpperCase().replace(/[^0-9K]/g, ""); }
  function formatRut(v) {
    const c = cleanRut(v).slice(0, 9); if (c.length < 2) return c;
    const body = c.slice(0, -1).replace(/K/g, ""), dv = c.slice(-1);
    return body.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "-" + dv;
  }
  function rutValid(v) {
    const c = cleanRut(v); if (!/^\d{7,8}[0-9K]$/.test(c)) return false;
    let sum = 0, m = 2;
    for (let i = c.length - 2; i >= 0; i--) { sum += +c[i] * m; m = m === 7 ? 2 : m + 1; }
    const r = 11 - (sum % 11), dv = r === 11 ? "0" : r === 10 ? "K" : String(r);
    return dv === c.slice(-1);
  }
  function phoneDigits(v) {
    let d = String(v).replace(/\D/g, "");
    if (d.startsWith("56")) d = d.slice(2);
    return d.slice(0, 9);
  }
  function formatPhone(v) {
    const d = phoneDigits(v); if (!d) return "";
    const p = [d.slice(0, 1), d.slice(1, 5), d.slice(5, 9)].filter(Boolean);
    return "+56 " + p.join(" ");
  }
  const phoneValid = (v) => /^9\d{8}$/.test(phoneDigits(v));
  const emailValid = (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

  const tipo = () => ($("input[name=tipo]:checked") || {}).value || "";
  const val = (id) => co(id).value.trim();

  const pago = () => (tipo() === "envio" ? "transferencia" : (($("input[name=pago]:checked") || {}).value || ""));
  function birthdayValue() {
    const d = co("birthday-day").value, m = co("birthday-month").value;
    if (!d || !m) return "";
    const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return +d <= days[+m - 1] ? d + "-" + m : "";
  }
  function errorsFor() {
    const e = baseErrors();
    if ((co("birthday-day").value || co("birthday-month").value) && !birthdayValue()) e.birthday = "Elige un día y un mes válidos, o deja ambos vacíos.";
    if (!Object.keys(e).length && !pago()) e.pago = "Elige cómo vas a pagar.";
    return e;
  }
  function baseErrors() {
    const e = {};
    const name = val("name");
    if (!name) e.name = "Escribe tu nombre y apellido.";
    else if (name.split(/\s+/).length < 2) e.name = "Agrega también tu apellido.";
    if (!tipo()) e.tipo = "Elige retiro en tienda o envío a domicilio.";
    if (tipo() === "envio") {
      if (!val("rut")) e.rut = "Ingresa tu RUT.";
      else if (!rutValid(val("rut"))) e.rut = "Ese RUT no es válido. Revisa el dígito verificador.";
      if (!val("phone")) e.phone = "Ingresa un teléfono de contacto.";
      else if (!phoneValid(val("phone"))) e.phone = "Usa un celular chileno: +56 9 y 8 dígitos.";
      if (!emailValid(val("email"))) e.email = "Ese correo no parece válido.";
      if (!val("city")) e.city = "Ingresa la ciudad.";
      if (!val("comuna")) e.comuna = "Ingresa la comuna.";
      if (!val("street")) e.street = "Ingresa calle y número.";
      else if (!/\d/.test(val("street"))) e.street = "Falta el número de la calle.";
    }
    return e;
  }
  function showErrors(all = false) {
    const e = errorsFor();
    for (const k of ["name", "tipo", "pago", "birthday", ...SHIP_FIELDS]) {
      const err = $("#co-" + k + "-err"); if (!err) continue;
      const show = (all || touched.has(k)) && e[k];
      err.textContent = show ? e[k] : "";
      if (k === "birthday") {
        co("birthday-day").setAttribute("aria-invalid", show ? "true" : "false");
        co("birthday-month").setAttribute("aria-invalid", show ? "true" : "false");
      } else {
        const inp = co(k);
        if (inp) inp.setAttribute("aria-invalid", show ? "true" : "false");
      }
    }
    return e;
  }

  // Solo el nombre se recuerda entre visitas; el resto (RUT, teléfono, dirección…) vive en sessionStorage y se borra al enviar.
  try { localStorage.removeItem(FORM_KEY); } catch { /* */ }
  function saveForm() {
    const d = { tipo: tipo(), pago: ($("input[name=pago]:checked") || {}).value || "" };
    for (const k of SHIP_FIELDS) d[k] = co(k).value;
    for (const k of ["birthday-day", "birthday-month"]) d[k] = co(k).value;
    try { localStorage.setItem(NAME_KEY, co("name").value); } catch { /* modo privado */ }
    try { sessionStorage.setItem(FORM_KEY, JSON.stringify(d)); } catch { /* modo privado */ }
  }
  function clearForm() { try { sessionStorage.removeItem(FORM_KEY); } catch { /* */ } }
  function loadForm() {
    let d = null;
    try { d = JSON.parse(sessionStorage.getItem(FORM_KEY)); } catch { /* */ }
    d = d || {};
    try { const n = localStorage.getItem(NAME_KEY); if (n) d.name = n; } catch { /* */ }
    if (d.name) co("name").value = d.name;
    for (const k of [...SHIP_FIELDS, "birthday-day", "birthday-month"]) if (d[k] != null && d[k] !== "") co(k).value = d[k];
    const r = d.tipo && $(`input[name=tipo][value="${CSS.escape(d.tipo)}"]`); if (r) r.checked = true;
    const pg = d.pago && $(`input[name=pago][value="${CSS.escape(d.pago)}"]`); if (pg) pg.checked = true;
  }

  function syncShip({ animate = true } = {}) {
    const ship = $("#ship"), open = tipo() === "envio";
    ship.setAttribute("aria-hidden", open ? "false" : "true");
    $$("input, select, textarea", ship).forEach((el) => { el.disabled = !open; });
    if (!animate || reduceMotion) ship.classList.add("no-anim");
    ship.classList.toggle("is-open", open);
    if (!animate || reduceMotion) { void ship.offsetWidth; ship.classList.remove("no-anim"); }
    syncPago();
    $("#cart-send").textContent = tipo() === "retiro" ? "Pedir y coordinar retiro por WhatsApp" : "Enviar pedido por WhatsApp";
  }

  function syncPago() {
    const sec = $("#pago"), envio = tipo() === "envio";
    const ready = !Object.keys(baseErrors()).length;
    if (ready && sec.hidden) { sec.hidden = false; if (!reduceMotion) { sec.classList.remove("pop"); void sec.offsetWidth; sec.classList.add("pop"); } }
    else if (!ready) sec.hidden = true;
    const ef = $("input[name=pago][value=efectivo]"), tr = $("input[name=pago][value=transferencia]");
    $("#pago-efectivo").hidden = envio; ef.disabled = envio;
    if (envio) tr.checked = true;
    $("#pago-opts").classList.toggle("tipo--single", envio);
    $("#pago-note").hidden = !envio;
    $("#bank").hidden = pago() !== "transferencia";
    $("#cash-note").hidden = pago() !== "efectivo";
  }

  const BANK = { titular: "Niebla Roasters SpA", rut: "78.108.362-3", banco: "Mercado Pago", tipo: "Cuenta Vista", cuenta: "1088227491", correo: "niebla.tostaduria@gmail.com" };
  const BANK_ALL = `${BANK.titular}\nRUT: ${BANK.rut}\nBanco: ${BANK.banco}\n${BANK.tipo}\nNúmero de cuenta: ${BANK.cuenta}\nCorreo: ${BANK.correo}`;
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch { /* fallback */ }
    const ta = document.createElement("textarea"); ta.value = t; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0;top:0;left:0";
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch { /* */ }
    ta.remove(); return ok;
  }
  $("#bank").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]"); if (!b) return;
    const k = b.dataset.copy, ok = await copyText(k === "all" ? BANK_ALL : BANK[k]);
    const label = b.textContent;
    b.textContent = ok ? "¡Copiado!" : "No se pudo copiar"; b.classList.add("is-done");
    $("#copy-status").textContent = ok ? (k === "all" ? "Datos de transferencia copiados" : "Copiado") : "No se pudo copiar";
    setTimeout(() => { b.textContent = label; b.classList.remove("is-done"); }, 1600);
  });

  function buildOrderMessage() {
    const L = ["Hola Niebla, quiero hacer este pedido:", ""];
    for (const i of cart) {
      L.push(`• ${i.nombre}`);
      L.push(`  Formato: ${i.formato} · Molienda: ${i.molienda}`);
      L.push(`  Cantidad: ${i.qty} · Subtotal: ${clp(i.precio * i.qty)}`);
    }
    const totals = orderTotals();
    if (totals.rate) {
      L.push("", `Subtotal: ${clp(totals.subtotal)}`, `Código de descuento: ${discountCode}`,
        `Descuento -${totals.rate} % (${discountCode}): -${clp(totals.descuento)}`,
        `*Total con descuento: ${clp(totals.total)}*`, "");
    } else L.push("", `*Total: ${clp(cartTotal())}*`, "");
    const t = tipo();
    L.push(`Tipo de pedido: ${t === "envio" ? "Envío a domicilio" : "Retiro en tienda"}`);
    L.push(`Nombre: ${val("name")}`);
    L.push(`Forma de pago: ${pago() === "efectivo" ? "Efectivo" : "Transferencia"}`);
    if (pago() === "transferencia") L.push("Enviaré el comprobante de transferencia.");
    if (t === "retiro") {
      L.push("", "Es para retiro en tienda, ¿coordinamos día y hora?");
    } else {
      L.push("", "*Datos de envío*");
      L.push(`RUT: ${formatRut(val("rut"))}`);
      L.push(`Teléfono: ${formatPhone(val("phone"))}`);
      if (val("email")) L.push(`Correo: ${val("email")}`);
      L.push(`Región: ${val("region")}`);
      L.push(`Ciudad: ${val("city")}`);
      L.push(`Comuna: ${val("comuna")}`);
      L.push(`Dirección: ${val("street")}${val("depto") ? ", " + val("depto") : ""}`);
      if (val("ref")) L.push(`Referencia: ${val("ref").replace(/\s+/g, " ")}`);
      L.push("", "Quedo atento al costo de despacho.");
    }
    return L.join("\n");
  }

  function renderCart() {
    const list = $("#cart-items");
    list.innerHTML = cart.map((i) => {
      const maxed = qtyOfFormat(i.id, i.formato) >= stockFor(i);
      return `<li class="cart-item" data-key="${esc(i.key)}">
        <div><p class="cart-item__name">${esc(i.nombre)}</p><p class="cart-item__opt">${esc(i.formato)} · ${esc(i.molienda)} · ${clp(i.precio)} c/u</p></div>
        <div class="cart-item__price">${clp(i.precio * i.qty)}</div>
        <div class="cart-item__row">
          <div class="qty"><button type="button" data-q="-1" aria-label="Quitar uno">−</button><output aria-live="polite">${esc(i.qty)}</output><button type="button" data-q="1" aria-label="Agregar uno" ${maxed ? "disabled" : ""}>+</button></div>
          <button type="button" class="cart-item__remove" data-remove>Eliminar</button>
        </div>
      </li>`;
    }).join("");
    const n = cartCount();
    $("#cart-empty").hidden = n > 0;
    $("#cart-foot").hidden = n === 0;
    $("#checkout").hidden = n === 0;
    const totals = orderTotals();
    $("#cart-total").textContent = clp(totals.total);
    $("#cart-total-label").textContent = totals.rate ? "Total a pagar" : "Total";
    $("#cart-breakdown").hidden = !totals.rate;
    $("#cart-subtotal").textContent = clp(totals.subtotal);
    $("#cart-discount-label").textContent = totals.rate ? `-${totals.rate} % (${discountCode})` : "";
    $("#cart-discount").textContent = totals.rate ? "-" + clp(totals.descuento) : "";
    $("#discount-form").hidden = !cart.length;
    const count = $("#cart-count"); count.hidden = n === 0; count.textContent = n;
    $("#cart-open").setAttribute("aria-label", n ? `Abrir carrito (${n} productos)` : "Abrir carrito");
    updateSendLink();
    if (PRODUCTS.length) renderCartRec();
  }
  function updateSendLink() {
    const a = $("#cart-send"), status = $("#cart-status");
    if (!cart.length) { a.href = waLink("Hola Niebla"); a.setAttribute("aria-disabled", "true"); return; }
    const e = errorsFor(), n = Object.keys(e).length;
    if (n) {
      a.setAttribute("aria-disabled", "true"); a.setAttribute("href", "#checkout");
      status.textContent = e.name && !val("name") ? "Completa tu nombre y elige el tipo de pedido para continuar."
        : e.tipo ? "Elige el tipo de pedido para continuar."
        : e.pago && n === 1 ? "Elige la forma de pago para continuar."
        : `Falta${n > 1 ? "n" : ""} ${n} dato${n > 1 ? "s" : ""} por completar.`;
    } else {
      a.removeAttribute("aria-disabled"); status.textContent = "";
      a.href = waLink(buildOrderMessage());
    }
  }

  $("#cart-items").addEventListener("click", (e) => {
    const li = e.target.closest(".cart-item"); if (!li) return;
    const it = cart.find((i) => i.key === li.dataset.key); if (!it) return;
    if (e.target.closest("[data-remove]")) cart = cart.filter((i) => i !== it);
    const q = e.target.closest("[data-q]");
    if (q) {
      const d = +q.dataset.q;
      if (d > 0 && (it.qty >= 99 || qtyOfFormat(it.id, it.formato) >= stockFor(it))) return;
      it.qty += d; if (it.qty <= 0) cart = cart.filter((i) => i !== it);
    }
    saveCart(); renderCart();
  });
  /* ---------- Código de descuento ---------- */
  const discountInput = $("#discount-code"), discountButton = $("#discount-button"), discountStatus = $("#discount-status");
  function showDiscountState(message = "", kind = "") {
    discountInput.readOnly = !!discountCode;
    discountButton.textContent = discountCode ? "Quitar" : "Aplicar";
    discountInput.setAttribute("aria-invalid", kind === "error" ? "true" : "false");
    discountStatus.textContent = message;
    discountStatus.dataset.kind = kind;
  }
  function storeDiscount() {
    try { if (discountCode) sessionStorage.setItem(DISCOUNT_KEY, discountCode); else sessionStorage.removeItem(DISCOUNT_KEY); } catch { /* */ }
  }
  function applyDiscount(value) {
    const code = normalizeCode(value);
    if (cartDiscountRate(code)) {
      discountCode = code;
      discountInput.value = code;
      showDiscountState(`Código aplicado: ${cartDiscountRate(code)} % de descuento en tu primera compra.`, "ok");
      storeDiscount();
      renderCart();
      return true;
    }
    if (code === "ATELIER10" || code === "ATELIER20") {
      showDiscountState("Este código aplica para reservar un Atelier de Filtrados o un Atelier de Espresso por WhatsApp, no para las bolsas del carrito.", "info");
    } else {
      showDiscountState(code ? "Ese código de descuento no es válido." : "Escribe un código de descuento.", "error");
    }
    return false;
  }
  $("#discount-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (discountCode) {
      discountCode = "";
      discountInput.value = "";
      showDiscountState("Código quitado.", "");
      storeDiscount(); renderCart();
      discountInput.focus({ preventScroll: true });
    } else applyDiscount(discountInput.value);
  });
  discountInput.addEventListener("input", () => {
    if (!discountCode) showDiscountState();
  });
  if (discountCode) {
    discountInput.value = discountCode;
    showDiscountState(`Código aplicado: ${cartDiscountRate(discountCode)} % de descuento en tu primera compra.`, "ok");
  }

  const form = $("#checkout");
  loadForm(); syncShip({ animate: false });
  form.addEventListener("submit", (e) => e.preventDefault());
  form.addEventListener("input", (e) => {
    const k = (e.target.id || "").replace(/^co-/, "");
    if (k === "rut") { e.target.value = formatRut(e.target.value); }
    if (k === "phone" && e.inputType !== "deleteContentBackward") e.target.value = formatPhone(e.target.value);
    if (e.target.name === "tipo") { touched.add("tipo"); syncShip(); }
    if (e.target.name === "pago") touched.add("pago");
    syncPago(); saveForm(); showErrors(); updateSendLink();
  });
  form.addEventListener("change", (e) => {
    if (e.target.name === "tipo") { touched.add("tipo"); syncShip(); }
    if (e.target.name === "pago") touched.add("pago");
    syncPago(); saveForm(); showErrors(); updateSendLink();
  });
  form.addEventListener("focusout", (e) => {
    let k = (e.target.id || "").replace(/^co-/, ""); if (!k) return;
    if (k === "birthday-day" || k === "birthday-month") k = "birthday";
    if (k === "phone" && e.target.value) e.target.value = formatPhone(e.target.value);
    touched.add(k); showErrors(); updateSendLink();
  });
  $("#cart-send").addEventListener("click", (e) => {
    if (!cart.length) { e.preventDefault(); return; }
    const errs = showErrors(true);
    const keys = Object.keys(errs);
    if (keys.length) {
      e.preventDefault(); updateSendLink();
      const first = keys[0] === "tipo" ? $("input[name=tipo]") : keys[0] === "pago" ? $("input[name=pago]:not(:disabled)") : keys[0] === "birthday" ? co("birthday-day") : co(keys[0]);
      if (first) { first.focus({ preventScroll: true }); first.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" }); }
      return;
    }
    e.currentTarget.href = waLink(buildOrderMessage());
    rememberOrder();
    clearForm();
  });

  // Abrir / cerrar
  const drawer = $("#cart"), backdrop = $("#cart-backdrop"), fab = $("#cart-open");
  let lastFocus = null;
  function openCart() {
    if (menuIsOpen()) closeMenu({ restoreFocus: false }); // solo un panel abierto a la vez
    lastFocus = document.activeElement;
    $("#toast").classList.remove("is-on");
    backdrop.hidden = false;
    requestAnimationFrame(() => { backdrop.classList.add("is-open"); drawer.classList.add("is-open"); });
    drawer.setAttribute("aria-hidden", "false"); fab.setAttribute("aria-expanded", "true");
    document.body.classList.add("cart-open");
    setTimeout(() => $("#cart-close").focus({ preventScroll: true }), 50);
  }
  function closeCart() {
    backdrop.classList.remove("is-open"); drawer.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true"); fab.setAttribute("aria-expanded", "false");
    document.body.classList.remove("cart-open");
    setTimeout(() => { if (!drawer.classList.contains("is-open")) backdrop.hidden = true; }, 450);
    lastFocus?.focus?.({ preventScroll: true });
  }
  fab.addEventListener("click", openCart);
  $("#cart-close").addEventListener("click", closeCart);
  backdrop.addEventListener("click", closeCart);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (drawer.classList.contains("is-open")) closeCart();
    else if (menuIsOpen()) closeMenu();
  });
  $$("[data-close-cart]").forEach((a) => a.addEventListener("click", closeCart));

  /* ---------- Menú de celular (panel lateral) ---------- */
  const menu = $("#menu"), menuToggle = $("#menu-toggle");
  const BG_SELECTORS = "main, .footer, .cart-fab, .witch-fab, .skip";
  let menuT;
  function menuIsOpen() { return menu.classList.contains("is-open"); }
  function setInert(on) { $$(BG_SELECTORS).forEach((el) => { if (on) el.setAttribute("inert", ""); else el.removeAttribute("inert"); }); }
  function openMenu() {
    if (drawer.classList.contains("is-open")) closeCart();
    clearTimeout(menuT);
    menu.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => menu.classList.add("is-open")));
    menuToggle.setAttribute("aria-expanded", "true");
    menuToggle.setAttribute("aria-label", "Cerrar menú");
    document.body.classList.add("menu-open");
    setInert(true);
    setTimeout(() => ($(".menu__list a.is-active", menu) || $(".menu__list a", menu))?.focus({ preventScroll: true }), reduceMotion ? 0 : 120);
  }
  function closeMenu({ restoreFocus = true } = {}) {
    menu.classList.remove("is-open");
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Abrir menú");
    document.body.classList.remove("menu-open");
    setInert(false);
    clearTimeout(menuT);
    menuT = setTimeout(() => { if (!menuIsOpen()) menu.hidden = true; }, reduceMotion ? 0 : 560);
    if (restoreFocus) menuToggle.focus({ preventScroll: true });
  }
  menuToggle.addEventListener("click", () => (menuIsOpen() ? closeMenu() : openMenu()));
  $$("[data-close-menu]", menu).forEach((el) => el.addEventListener("click", () => closeMenu()));
  $$(".menu__list a", menu).forEach((a) => a.addEventListener("click", (e) => {
    const target = document.querySelector(a.getAttribute("href"));
    if (!target) return;
    e.preventDefault();
    closeMenu({ restoreFocus: false }); // desbloquea el scroll antes de desplazarse
    requestAnimationFrame(() => {
      target.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      history.replaceState(null, "", a.getAttribute("href"));
      target.setAttribute("tabindex", "-1"); target.focus({ preventScroll: true });
    });
  }));
  // Si la pantalla pasa a escritorio con el menú abierto, se cierra (el panel se oculta en CSS)
  window.matchMedia("(min-width: 900px)").addEventListener("change", (mq) => { if (mq.matches && menuIsOpen()) closeMenu({ restoreFocus: false }); });

  /* ---------- Capítulos seleccionables (acordeón; varios pueden estar abiertos) ---------- */
  const chapters = $$(".chapter");
  function setChapter(ch, open, { animate = true } = {}) {
    if (!ch || open === ch.classList.contains("is-open")) return;
    const btn = $(".chapter__toggle", ch), body = $(".chapter__body", ch);
    btn.setAttribute("aria-expanded", String(open));
    if (open) body.removeAttribute("inert"); else body.setAttribute("inert", "");
    ch.classList.remove("is-opening", "is-closing");
    void ch.offsetWidth; // reinicia la animación de niebla
    ch.classList.toggle("is-open", open);
    if (animate && !reduceMotion) {
      ch.classList.add(open ? "is-opening" : "is-closing");
      clearTimeout(ch._mistT);
      ch._mistT = setTimeout(() => ch.classList.remove("is-opening", "is-closing"), 1200);
    }
  }
  chapters.forEach((ch) => {
    $(".chapter__body", ch).setAttribute("inert", ""); // cerrado: no se enfoca, pero sigue en el DOM (SEO)
    $(".chapter__toggle", ch).addEventListener("click", () => setChapter(ch, !ch.classList.contains("is-open")));
  });
  const chapterFor = (hash) => { const el = hash && hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null; return el?.closest(".chapter") || null; };
  // Cualquier enlace a un capítulo (menú, panel, portada) lo abre además de desplazarse
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#"]'); if (!a) return;
    const ch = chapterFor(a.getAttribute("href")); if (ch) setChapter(ch, true);
  });
  const openFromHash = () => { const ch = chapterFor(location.hash); if (ch) { setChapter(ch, true, { animate: false }); } };
  openFromHash();
  window.addEventListener("hashchange", () => { const ch = chapterFor(location.hash); if (ch) setChapter(ch, true); });

  /* ---------- Sección activa en la navegación (desktop + panel) ---------- */
  const NAV_IDS = ["nosotros", "aprende", "misiones", "cafe", "suscripciones", "contacto"]; // mismo orden que en la página
  const navLinks = $$("[data-nav]");
  let activeId = "";
  function setActive(id) {
    if (id === activeId) return;
    activeId = id;
    navLinks.forEach((a) => {
      const on = a.dataset.nav === id;
      a.classList.toggle("is-active", on);
      if (on) a.setAttribute("aria-current", "location"); else a.removeAttribute("aria-current");
    });
  }
  const LINE = 0.3; // línea de lectura: 30% desde arriba
  const inBand = new Set();
  const atBottom = () => innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
  function pickActive() {
    if (atBottom()) return setActive("contacto"); // Contacto es corta: al final de la página
    const id = NAV_IDS.filter((i) => inBand.has(i)).pop();
    if (id) return setActive(id);
    // Entre tarjetas se mantiene la anterior; sobre la portada no se marca nada
    const first = document.getElementById(NAV_IDS[0]);
    if (first && first.getBoundingClientRect().top > innerHeight * LINE) setActive("");
  }
  if ("IntersectionObserver" in window) {
    const navIO = new IntersectionObserver((entries) => {
      entries.forEach((en) => (en.isIntersecting ? inBand.add(en.target.id) : inBand.delete(en.target.id)));
      pickActive();
    }, { rootMargin: `-${LINE * 100}% 0px -${100 - LINE * 100 - 1}% 0px`, threshold: 0 });
    NAV_IDS.forEach((id) => { const el = document.getElementById(id); if (el) navIO.observe(el); });
    let raf = 0;
    window.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; pickActive(); }); }, { passive: true });
  }

  // Toast
  let toastT;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("is-on");
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("is-on"), 2400);
  }

  /* ---------- Enlaces de WhatsApp con texto precargado ---------- */
  $$(".js-wa").forEach((a) => { a.href = waLink(a.dataset.wa || "Hola Niebla"); });

  /* ---------- JSON-LD de productos (generado desde los datos cargados) ---------- */
  function injectProductLD(prods) {
    $("#ld-products")?.remove();
    const data = {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Niebla Orígenes · café disponible",
      itemListElement: prods.map((p, i) => ({
        "@type": "ListItem",
        position: i + 1,
        item: {
          "@type": "Product",
          sku: p.id,
          name: p.nombre,
          category: p.categoria || "Café de especialidad",
          description: [p.descripcion, p.origen && `Origen: ${p.origen}`, p.altura && `Altura: ${p.altura}`, p.variedad && `Variedad: ${p.variedad}`, p.proceso && `Proceso: ${p.proceso}`, p.tueste && `Tueste: ${p.tueste}`, p.notas.length && `Notas: ${p.notas.join(", ")}`].filter(Boolean).join(". "),
          ...(p.imagen ? { image: new URL(p.imagen, SITE_URL).href } : {}),
          brand: { "@type": "Brand", name: "Niebla" },
          offers: p.formatos.map((f) => ({
            "@type": "Offer",
            name: `${p.nombre} ${f.formato}`,
            price: String(f.precio),
            priceCurrency: "CLP",
            availability: f.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
            url: SITE_URL + "#cafe",
            seller: { "@id": SITE_URL + "#niebla" },
          })),
        },
      })),
    };
    const s = document.createElement("script");
    s.type = "application/ld+json"; s.id = "ld-products";
    s.textContent = JSON.stringify(data);
    document.head.appendChild(s);
  }

  /* ---------- Revelado al hacer scroll ---------- */
  const io = "IntersectionObserver" in window && !reduceMotion
    ? new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); } }), { rootMargin: "0px 0px -8% 0px", threshold: 0.08 })
    : null;
  function observeReveals(root = document) {
    $$(".reveal:not(.is-in)", root).forEach((el) => (io ? io.observe(el) : el.classList.add("is-in")));
  }
  // Desfase suave dentro de grupos
  $$(".story__pillars, .learn__grid, .missions__grid, .hero__inner").forEach((g) => $$(".reveal", g).forEach((el, i) => el.style.setProperty("--d", `${Math.min(i, 6) * 0.09}s`)));
  observeReveals();

  /* ---------- Nav al hacer scroll ---------- */
  const nav = $("#nav");
  const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 40);
  window.addEventListener("scroll", onScroll, { passive: true }); onScroll();
  // Los anclajes quedan justo bajo el encabezado fijo (que baja 28 px si se ve el aviso "Datos de ejemplo")
  const syncScrollPad = () => { document.documentElement.style.scrollPaddingTop = Math.round(nav.getBoundingClientRect().bottom + 14) + "px"; };
  syncScrollPad(); window.addEventListener("resize", syncScrollPad, { passive: true });

  /* ---------- Niebla animada (canvas liviano, baja resolución) ---------- */
  function fog() {
    const cv = $("#fog"); if (!cv) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    const SCALE = 0.25; // se dibuja a 1/4 y el navegador la suaviza al escalar
    let W = 0, H = 0, blobs = [], raf = 0, last = 0, running = true;
    function resize() {
      W = Math.max(1, Math.round(innerWidth * SCALE)); H = Math.max(1, Math.round(innerHeight * SCALE));
      cv.width = W; cv.height = H;
      const n = innerWidth < 700 ? 9 : 14;
      blobs = Array.from({ length: n }, (_, i) => ({
        x: Math.random() * W, y: H * (0.25 + Math.random() * 0.85),
        r: (0.35 + Math.random() * 0.45) * Math.max(W, H * 0.9),
        vx: (0.02 + Math.random() * 0.05) * (i % 2 ? 1 : -1) * W / 100,
        a: 0.02 + Math.random() * 0.025 /* niebla tenue: no aclara la página */, ph: Math.random() * Math.PI * 2,
        // notas de color de la marca: cobre, espresso, bosque, rojo profundo y algo de pergamino
        col: ["167,90,43", "120,64,40", "46,70,54", "130,36,28", "216,205,180"][i % 5],
      }));
    }
    function draw(t) {
      ctx.clearRect(0, 0, W, H);
      const sy = (window.scrollY * SCALE * 0.08) % H;
      for (const b of blobs) {
        const breathe = 0.75 + 0.25 * Math.sin(t / 5200 + b.ph);
        const y = ((b.y - sy) % (H * 1.3) + H * 1.3) % (H * 1.3) - H * 0.15;
        const g = ctx.createRadialGradient(b.x, y, 0, b.x, y, b.r);
        const col = b.col;
        g.addColorStop(0, `rgba(${col},${(b.a * breathe).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(${col},${(b.a * breathe * 0.4).toFixed(3)})`);
        g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(b.x - b.r, y - b.r, b.r * 2, b.r * 2);
      }
    }
    function loop(t) {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      if (t - last < 33) return; // ~30 fps
      const dt = Math.min(100, t - last); last = t;
      for (const b of blobs) {
        b.x += b.vx * dt / 16;
        if (b.x - b.r > W) b.x = -b.r; if (b.x + b.r < 0) b.x = W + b.r;
      }
      draw(t);
    }
    resize();
    window.addEventListener("resize", () => { resize(); if (reduceMotion) draw(0); }, { passive: true });
    if (reduceMotion) { draw(0); return; }
    raf = requestAnimationFrame(loop);
    document.addEventListener("visibilitychange", () => {
      running = !document.hidden;
      if (running) { last = performance.now(); raf = requestAnimationFrame(loop); } else cancelAnimationFrame(raf);
    });
  }
  fog();

  /* ---------- Quiz "Encuentra tu café" + memoria local ---------- */
  // URL del Web App de Google Apps Script (apps-script/clientes.gs). Vacía = no se envía nada.
  const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwUwqAv6bdfybDxXZRjusxx4nxU6Cafr1uYLlzWw4uTwEfYMRXlF5HAA-hxNj-DJxzR/exec";
  const QUIZ_KEY = "niebla-quiz-v1";
  const LAST_ORDER_KEY = "niebla-ultimo-pedido-v1";
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const readLS = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado */ } };
  function sendCliente(data) {
    if (!APPS_SCRIPT_URL || !data.whatsapp) return;
    try { fetch(APPS_SCRIPT_URL, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(data) }).catch(() => {}); } catch { /* */ }
  }
  // Molienda según método (solo moliendas que existen en la planilla)
  const QUIZ = [
    { k: "metodo", q: "¿Cómo lo preparas?", o: [
      ["espresso", "Espresso", "Molido espresso"], ["moka", "Moka / italiana", "Molido espresso"],
      ["filtro", "Filtrado (V60, Chemex, goteo)", "Molido filtro"], ["prensa", "Prensa francesa", "Molido prensa francesa"],
      ["grano", "Lo muelo en casa", "Grano"]] },
    { k: "sabor", q: "¿Qué sabores te gustan?", o: [
      ["chocolate", "Chocolate y frutos secos"], ["frutal", "Frutal y cítrico"], ["dulce", "Dulce y acaramelado"]] },
    { k: "proceso", q: "¿Qué perfil buscas?", o: [
      ["lavado", "Limpio y brillante (proceso lavado)"], ["natural", "Intenso y con cuerpo (proceso natural)"], ["igual", "Me da igual"]] },
    { k: "cafeina", q: "¿Con o sin cafeína?", o: [["con", "Con cafeína"], ["sin", "Descafeinado"]] },
  ];
  // Palabras de notas_sabor (de la planilla) que cuentan para cada sabor
  const SABOR_WORDS = {
    chocolate: ["cacao", "chocolate", "avellana", "frutos secos", "nuez", "almendra"],
    frutal: ["naranja", "mandarina", "pina", "damasco", "berries", "maracuya", "limon", "frutilla", "durazno", "manzana", "uva", "cereza"],
    dulce: ["caramelo", "panela", "miel", "dulce de leche", "toffee", "azucar", "chancaca"],
  };
  function recommend(r) {
    const metodo = QUIZ[0].o.find((x) => x[0] === r.metodo);
    const words = SABOR_WORDS[r.sabor] || [];
    let best = null;
    PRODUCTS.forEach((p, idx) => {
      const fi = p.formatos.findIndex((f) => f.stock > 0); if (fi < 0) return;
      const decaf = /descafeinado/.test(norm(p.categoria + " " + p.nombre));
      if ((r.cafeina === "sin") !== decaf) return;
      const notas = norm(p.notas.join(" "));
      let score = words.filter((w) => notas.includes(w)).length * 2;
      if (r.proceso !== "igual" && norm(p.proceso).includes(r.proceso)) score += 1;
      if (!best || score > best.score) best = { p, fi, score, idx };
    });
    if (!best) return null;
    const f = best.p.formatos[best.fi];
    const molienda = f.moliendas.includes(metodo?.[2]) ? metodo[2] : f.moliendas[0];
    return { id: best.p.id, molienda };
  }
  let quizStep = 0, quizAns = {};
  function quizResultHTML(saved) {
    const p = productById(saved.cafe_recomendado);
    const f = p && p.formatos[p.formatos.findIndex((x) => x.stock > 0)];
    const last = readLS(LAST_ORDER_KEY);
    const lastHTML = last && last.items && last.items.length ? `<p>Tu último pedido (${esc(last.fecha)}): ${last.items.map((i) => `${esc(i.nombre)} ${esc(i.formato)} · ${esc(i.molienda)}`).join("; ")}.</p>` : "";
    if (!p || !f) return `<p>Tu café recomendado anterior ya no tiene stock.</p>${lastHTML}<div class="quiz__actions"><button type="button" class="btn btn--primary" data-quiz="restart">Hacer el quiz</button></div>`;
    return `<p class="quiz__step">${saved.vuelta ? "Tu recomendación" : "Te recomendamos"}</p>
      <h3>${esc(p.nombre)}</h3>
      <p>${esc(p.origen || "")}${p.proceso ? ` · ${esc(p.proceso)}` : ""} · Molienda sugerida: <strong>${esc(saved.molienda)}</strong></p>
      ${p.notas.length ? `<ul class="notes" aria-label="Notas de sabor">${p.notas.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
      ${lastHTML}
      ${saved.whatsapp || saved.vuelta ? "" : `<label class="quiz__wa"><span class="opt-label">Tu WhatsApp (opcional)</span><input type="tel" id="quiz-wa" inputmode="tel" maxlength="16" placeholder="+56 9 1234 5678" autocomplete="tel"><small>Para recordar tus preferencias en Niebla.</small></label>`}
      <div class="quiz__actions">
        <button type="button" class="btn btn--primary" data-quiz="add">Agregar ${esc(f.formato)} al carrito · ${clp(f.precio)}</button>
        <button type="button" class="quiz__link" data-quiz="restart">Repetir el quiz</button>
      </div>`;
  }
  function renderQuiz() {
    const body = $("#quiz-body"); if (!body) return;
    const saved = readLS(QUIZ_KEY);
    if (quizStep === 0 && saved && saved.cafe_recomendado && !quizAns._fresh) { body.innerHTML = quizResultHTML({ ...saved, vuelta: true }); return; }
    if (quizStep >= QUIZ.length) { body.innerHTML = quizResultHTML(saved || {}); return; }
    const s = QUIZ[quizStep];
    body.innerHTML = `<p class="quiz__step">Pregunta ${quizStep + 1} de ${QUIZ.length}</p><p>${esc(s.q)}</p>
      <div class="seg" role="group">${s.o.map((o) => `<button type="button" data-quiz="ans" data-v="${esc(o[0])}" aria-pressed="${quizAns[s.k] === o[0]}">${esc(o[1])}</button>`).join("")}</div>`;
  }
  $("#quiz-body")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-quiz]"); if (!b) return;
    const act = b.dataset.quiz;
    if (act === "restart") { quizStep = 0; quizAns = { _fresh: true }; renderQuiz(); return; }
    if (act === "ans") {
      quizAns[QUIZ[quizStep].k] = b.dataset.v; quizStep++;
      if (quizStep >= QUIZ.length) {
        const { _fresh, ...resp } = quizAns;
        const rec = recommend(resp);
        if (!rec) { $("#quiz-body").innerHTML = `<p>Ahora no hay un café con stock para esa combinación. Escríbenos por WhatsApp y te ayudamos a elegir.</p><div class="quiz__actions"><button type="button" class="quiz__link" data-quiz="restart">Repetir el quiz</button></div>`; return; }
        writeLS(QUIZ_KEY, { respuestas: resp, cafe_recomendado: rec.id, molienda: rec.molienda, fecha: new Date().toISOString().slice(0, 10) });
        renderCartRec();
      }
      renderQuiz(); return;
    }
    if (act === "add") {
      const saved = readLS(QUIZ_KEY) || {};
      const wa = $("#quiz-wa");
      if (wa && wa.value.trim()) {
        if (!phoneValid(wa.value)) { toast("Revisa tu WhatsApp: +56 9 y 8 dígitos"); wa.focus(); return; }
        saved.whatsapp = "56" + phoneDigits(wa.value); writeLS(QUIZ_KEY, saved);
        const p0 = productById(saved.cafe_recomendado);
        sendCliente({ tipo: "quiz", nombre: localStorage.getItem(NAME_KEY) || "", whatsapp: saved.whatsapp, respuestas: saved.respuestas, cafe_recomendado: p0 ? p0.nombre : saved.cafe_recomendado, molienda: saved.molienda });
      }
      const p = productById(saved.cafe_recomendado); if (!p) return;
      const f = p.formatos[p.formatos.findIndex((x) => x.stock > 0)]; if (!f) return;
      addToCart(p, f, f.moliendas.includes(saved.molienda) ? saved.molienda : f.moliendas[0]);
      renderQuiz(); renderCartRec();
    }
  });
  // Grano dorado con alitas: vuela en la portada y abre el quiz
  const bean = $("#bean"), dlg = $("#quiz-dialog");
  if (bean && dlg && dlg.showModal) {
    bean.hidden = false;
    const docked = reduceMotion;
    if (docked) bean.classList.add("is-docked");
    const say = $("#bean-say"), sayTxt = $("#bean-say-txt");
    const LINES = ["Descubre los misterios de tu café...", "Solo debes atraparme"];
    const POST = ["¿Vas a dejar que tu café se pierda?", "Vamos... ve por tu café", "Te lo mereces...", "Para eso trabajas..."];
    const POST_S = 3; let postI = 0;
    const PROMO_L = ["Atento aprendiz…", "Tenemos una promoción para ti…"];
    const quizDone = () => !!(readLS(QUIZ_KEY) || {}).cafe_recomendado;
    const FLY_S = 8, LINE_S = 2.5, BW = 64, BH = 56, GAP = 16;
    const INTER = 'a,button,input,select,textarea,label,summary,[role="button"],[onclick],[tabindex]:not([tabindex="-1"]),.product,.price,.mission__price,.cart-item,.wa-float,.nav,.header,.menu';
    const seed = Math.random() * 1000;
    const heroEl = () => bean.closest(".hero") || $("#portada");
    let pinned = false;
    const size = () => {
      if (pinned) {
        const h = heroEl();
        return { W: (h && h.clientWidth) || innerWidth, H: (h && h.clientHeight) || innerHeight };
      }
      return { W: innerWidth, H: innerHeight };
    };
    let px = size().W * 0.3, py = size().H * 0.4, ang = Math.random() * 6.28, tilt = 0, last = performance.now();
    let stopPost = false, stopPromo = false, mode = "fly", flown = 0, retry = 0, tx = 0, ty = 0, stopT = 0, recheck = 0, sp = 60;
    const noise = (s) => Math.sin(s * 0.37) + 0.6 * Math.sin(s * 0.91 + 1.7) + 0.35 * Math.sin(s * 1.73 + 4.1);
    const zone = () => { const { W, H } = size(); return { x0: W * 0.03, x1: W * 0.97 - BW, y0: Math.max(70, H * 0.12), y1: H * 0.86 - BH }; };
    function clampToZone() {
      const z = zone();
      px = Math.min(z.x1, Math.max(z.x0, px));
      py = Math.min(z.y1, Math.max(z.y0, py));
      if (mode === "seek" && (tx < z.x0 || tx > z.x1 || ty < z.y0 || ty > z.y1)) { mode = "fly"; flown = 0; retry = 0; }
    }
    function applyPin() {
      const should = scrollY > 12;
      if (should === pinned) { if (pinned) clampToZone(); return; }
      const hr = heroEl().getBoundingClientRect();
      if (should) { px -= hr.left; py -= hr.top; bean.style.position = "absolute"; say.style.position = "absolute"; pinned = true; }
      else { px += hr.left; py += hr.top; bean.style.position = "fixed"; say.style.position = "fixed"; pinned = false; }
      clampToZone();
      if (mode === "stop") hideSay();
    }
    let sayW = 0, sayH = 0;
    function measure() {
      say.style.visibility = "hidden"; say.hidden = false; sayW = sayH = 0;
      for (const l of LINES.concat(POST, PROMO_L)) { sayTxt.textContent = l; const r = say.getBoundingClientRect(); sayW = Math.max(sayW, r.width); sayH = Math.max(sayH, r.height); }
      say.hidden = true; say.style.visibility = "";
    }
    function sayRect(x, y) {
      const { W, H } = size(), s = x + BW / 2 > W / 2 ? -1 : 1;
      let l = s > 0 ? x + BW - 4 : x - sayW + 4;
      l = Math.min(W - sayW - 8, Math.max(8, l));
      const t = Math.min(H - sayH - 8, Math.max(8, y - sayH + 14));
      return { l, t, r: l + sayW, b: t + sayH, s };
    }
    function blockers() {
      const out = [], { W, H } = size();
      const hr = pinned ? heroEl().getBoundingClientRect() : { left: 0, top: 0 };
      for (const el of document.querySelectorAll(INTER)) {
        if (el.closest("#bean, #bean-say, dialog")) continue;
        for (const r of el.getClientRects()) {
          const left = r.left - hr.left, top = r.top - hr.top, right = r.right - hr.left, bottom = r.bottom - hr.top;
          if (r.width && r.height && bottom > -GAP && top < H + GAP && right > -GAP && left < W + GAP) out.push({ left, top, right, bottom });
        }
      }
      return out;
    }
    const hit = (a, rs) => rs.some((r) => a.l < r.right + GAP && a.r > r.left - GAP && a.t < r.bottom + GAP && a.b > r.top - GAP);
    function safeAt(x, y, rs) {
      const c = sayRect(x, y);
      return !hit({ l: x, t: y - 6, r: x + BW, b: y + BH + 6 }, rs) && !hit(c, rs);
    }
    function findSafe() {
      const z = zone(), rs = blockers(); let best = null, bs = Infinity;
      for (let y = z.y0; y <= z.y1; y += 20) for (let x = z.x0; x <= z.x1; x += 20) {
        if (!safeAt(x, y, rs)) continue;
        const dx = x - px, dy = y - py, d = Math.hypot(dx, dy);
        const ahead = d ? (dx * Math.cos(ang) + dy * Math.sin(ang)) / d : 1;
        const score = d * (1.4 - 0.4 * ahead);
        if (score < bs) { bs = score; best = [x, y]; }
      }
      return best;
    }
    function showLine(i) {
      const c = sayRect(px, py);
      sayTxt.textContent = i;
      say.classList.toggle("is-left", c.s < 0);
      say.style.transform = `translate(${c.l.toFixed(1)}px, ${c.t.toFixed(1)}px)`;
      say.hidden = false; say.dataset.line = i;
      requestAnimationFrame(() => say.classList.add("is-on"));
    }
    function hideSay() { say.classList.remove("is-on"); say.hidden = true; delete say.dataset.line; }
    (function fly(t) {
      if (docked || bean.hidden) return;
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      if (!document.hidden && !dlg.open && getComputedStyle(bean).display !== "none") {
        const s = t / 1000 + seed, z = zone();
        let turn = 0;
        if (mode === "stop") {
          stopT += dt; recheck -= dt;
          if (recheck <= 0) { recheck = 0.25; if (!safeAt(px, py, blockers())) stopT = 99; }
          const pre = stopPromo ? PROMO_L : [], seq = pre.concat(stopPost ? [POST[postI % POST.length]] : LINES);
          const durs = pre.map(() => LINE_S).concat(stopPost ? [POST_S] : LINES.map(() => LINE_S));
          let acc = 0, want = null; for (let i = 0; i < seq.length; i++) { acc += durs[i]; if (stopT < acc) { want = seq[i]; break; } }
          if (!want) { hideSay(); mode = "fly"; flown = 0; sp = 0; if (stopPost) postI++; }
          else if (want !== say.dataset.line) showLine(want);
          tilt += (0 - tilt) * Math.min(1, dt * 4);
        } else {
          if (mode === "fly") {
            flown += dt; retry -= dt;
            if (flown >= FLY_S && retry <= 0) {
              if (!sayW) measure();
              const p = findSafe();
              if (p) { [tx, ty] = p; mode = "seek"; recheck = 0.3; } else retry = 1.5;
            }
          }
          let speed = 150 + 65 * Math.sin(s * 0.53 + 2) + 25 * Math.sin(s * 1.3);
          if (mode === "seek") {
            recheck -= dt;
            if (recheck <= 0) { recheck = 0.3; if (!safeAt(tx, ty, blockers())) { const p = findSafe(); if (p) [tx, ty] = p; else { mode = "fly"; retry = 1.5; } } }
            const dx = tx - px, dy = ty - py, d = Math.hypot(dx, dy);
            let a = Math.atan2(dy, dx) - ang; a = Math.atan2(Math.sin(a), Math.cos(a));
            turn = a * 5 + noise(s) * 0.3 * Math.min(1, d / 120);
            speed = Math.min(Math.max(speed, 90), 18 + d * 1.2);
            if (d < 3) { px = tx; py = ty; mode = "stop"; stopT = 0; recheck = 0.25; stopPost = quizDone(); stopPromo = promoOn(); }
          } else {
            turn = noise(s) * 1.4;
            const m = 90, out = Math.max(z.x0 + m - px, px - (z.x1 - m), z.y0 + m - py, py - (z.y1 - m), 0);
            if (out > 0) {
              let d = Math.atan2((z.y0 + z.y1) / 2 - py, (z.x0 + z.x1) / 2 - px) - ang;
              d = Math.atan2(Math.sin(d), Math.cos(d));
              turn += d * Math.min(3, out / 25);
            }
          }
          if (mode !== "stop") {
            sp += (speed - sp) * Math.min(1, dt * 3);
            ang += turn * dt;
            if (mode === "seek") {
              const dx = tx - px, dy = ty - py, d = Math.hypot(dx, dy);
              if (d < 60) { const k = Math.min(1, (sp * dt) / (d || 1)); px += dx * k; py += dy * k; if (d - sp * dt < 3) { px = tx; py = ty; mode = "stop"; stopT = 0; recheck = 0.25; stopPost = quizDone(); stopPromo = promoOn(); } }
              else { px += Math.cos(ang) * sp * dt; py += Math.sin(ang) * sp * dt; }
            }
            else { px = Math.min(z.x1, Math.max(z.x0, px + Math.cos(ang) * sp * dt)); py = Math.min(z.y1, Math.max(z.y0, py + Math.sin(ang) * sp * dt)); }
            const target = Math.cos(ang) * 12 + Math.max(-1.5, Math.min(1.5, turn)) * 10;
            tilt += (target - tilt) * Math.min(1, dt * 3);
          }
        }
        const witchFab = $("#witch-open");
        if (witchFab && getComputedStyle(witchFab).display !== "none") {
          const wr = witchFab.getBoundingClientRect();
          const hr = pinned ? heroEl().getBoundingClientRect() : { left: 0, top: 0 };
          const left = wr.left - hr.left - GAP, top = wr.top - hr.top - GAP;
          const right = wr.right - hr.left + GAP, bottom = wr.bottom - hr.top + GAP;
          if (px < right && px + BW > left && py + 4 < bottom && py + BH + 4 > top) {
            py = Math.max(z.y0, top - BH - 5);
            ang = -Math.PI / 3;
          }
        }
        const bob = mode === "stop" ? Math.sin(s * 2.4) * 3 : Math.sin(s * 2.4) * 4 + Math.sin(s * 5.1) * 1.2;
        bean.style.transform = `translate(${px.toFixed(1)}px, ${(py + bob).toFixed(1)}px) rotate(${tilt.toFixed(1)}deg)`;
      } else if (mode === "stop") { hideSay(); mode = "fly"; flown = 0; }
      requestAnimationFrame(fly);
    })(last);
    say.addEventListener("click", () => $("#bean-open").click());
    addEventListener("resize", () => { sayW = 0; applyPin(); });
    addEventListener("scroll", applyPin, { passive: true });
    $("#bean-open").addEventListener("click", () => {
      const rec = (readLS(QUIZ_KEY) || {}).cafe_recomendado, p = rec && productById(rec);
      const f = p && p.formatos.filter((x) => x.stock > 0).sort((a, b) => Math.abs(grams(a.formato) - 250) - Math.abs(grams(b.formato) - 250) || grams(a.formato) - grams(b.formato))[0];
      if (f && f.stock > 0) {
        if (!cart.some((i) => i.id === p.id && i.formato === f.formato)) addToCart(p, f, f.moliendas[0]);
        openCart(); return;
      }
      quizStep = 0; quizAns = {}; renderQuiz(); dlg.showModal();
    });
    $("#quiz-close").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", () => $("#bean-open").focus({ preventScroll: true }));
    $("#quiz-body").addEventListener("click", (e) => { if (e.target.closest('[data-quiz="add"]') && cart.length) setTimeout(() => dlg.close(), 0); });
  }
      // Línea "Tu café" en el carrito, desde la recomendación guardada
  function recItem() {
    const saved = readLS(QUIZ_KEY) || {};
    const p = saved.cafe_recomendado && productById(saved.cafe_recomendado); if (!p) return null;
    const f = p.formatos.find((x) => x.stock > 0);
    return { p, f, mol: f && f.moliendas.includes(saved.molienda) ? saved.molienda : (f ? f.moliendas[0] : saved.molienda) };
  }
  function renderCartRec() {
    const el = $("#cart-rec"); if (!el) return;
    const r = recItem(); el.hidden = !r;
    const rq = $("#cart-requiz"); if (rq) rq.hidden = !(readLS(QUIZ_KEY) || {}).cafe_recomendado;
    if (!r) return;
    el.disabled = !r.f;
    el.innerHTML = `Tu café: <strong>${esc(r.p.nombre)}</strong> · ${esc(r.mol)}${r.f ? ` · <span>+ Agregar ${esc(r.f.formato)} (${clp(r.f.precio)})</span>` : " · Sin stock"}`;
  }
  $("#cart-rec")?.addEventListener("click", () => { const r = recItem(); if (r && r.f) addToCart(r.p, r.f, r.mol); });
  // Rehacer el quiz desde el carrito: la recomendación guardada se reemplaza solo al terminar el nuevo
  $("#cart-requiz")?.addEventListener("click", () => {
    const d = $("#quiz-dialog"); if (!d || !d.showModal) return;
    closeCart(); quizStep = 0; quizAns = { _fresh: true }; renderQuiz(); d.showModal();
  });
  function rememberOrder() {
    writeLS(LAST_ORDER_KEY, { fecha: new Date().toISOString().slice(0, 10), items: cart.map((i) => ({ nombre: i.nombre, formato: i.formato, molienda: i.molienda })) });
    const saved = readLS(QUIZ_KEY) || {};
    const wa = tipo() === "envio" && phoneValid(val("phone")) ? "56" + phoneDigits(val("phone")) : (saved.whatsapp || "");
    const rec = saved.cafe_recomendado ? productById(saved.cafe_recomendado) : null;
    sendCliente({ tipo: "pedido", nombre: val("name"), whatsapp: wa, respuestas: saved.respuestas || "", cafe_recomendado: rec ? rec.nombre : "",
      correo: tipo() === "envio" ? val("email") : "", cumpleanos: birthdayValue(),
      ...(orderTotals().rate ? { codigo_descuento: discountCode } : {}),
      cafe: cart.map((i) => `${i.nombre} ${i.formato} x${i.qty}`).join("; "), molienda: [...new Set(cart.map((i) => i.molienda))].join("; ") });
  }

  /* ---------- Baraja de descuentos ---------- */
  (function () {
    const box = $("#deck-cards"), formDeck = $("#deck-form"), result = $("#deck-result");
    if (!box || !formDeck) return;
    const KEY = "niebla-baraja-v1";
    const input = $("#deck-email");
    let selected = -1, won = null, timer = null;
    const mystic = $("#deck-dialog"), scene = $("#deck-scene"), game = $("#deck-game");
    const retryPanel = $("#deck-retry"), secondStatus = $("#deck-second");
    const openers = $$("[data-deck-open]"), witch = $("#witch-open");
    const RETRY = BARAJA_PREMIOS.length;
    let retryEmail = "", secondRound = false, retryPending = false, retryReady = false;
    let retryTimers = [], introTimer = null, opener = null, outsideDown = false;

    const deck = BARAJA_PREMIOS.map((p, i) => i).concat(RETRY);
    function shuffleDeck() {
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
    }
    shuffleDeck();
    function savedDeck() {
      const d = readLS(KEY);
      return d && Number.isInteger(d.carta) && d.carta >= 0 && d.carta < RETRY + 1 && typeof d.premio === "string" && typeof d.codigo === "string" ? d : null;
    }
    const shuffleRow = $("#deck-shuffle-row");
    let deals = [];
    function stopDealing() {
      deals.forEach((a) => a.cancel());
      deals = [];
      box.classList.remove("is-dealing");
    }
    function resetTilt(c) {
      c.classList.remove("is-hovered");
      c.style.removeProperty("--tilt-x");
      c.style.removeProperty("--tilt-y");
    }
    function deal() {
      stopDealing();
      if (reduceMotion || !Element.prototype.animate) return;
      const cards = $$(".deck-card", box);
      const rect = box.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      box.classList.add("is-dealing");
      deals = cards.map((c, i) => {
        const r = c.getBoundingClientRect();
        const dx = centerX - (r.left + r.width / 2);
        const final = getComputedStyle(c).transform;
        const end = final === "none" ? "translate(0, 0) rotate(0deg)" : final;
        const side = i % 2 ? 1 : -1;
        return c.animate([
          { transform: `translate(${dx}px, 28px) rotate(0deg) scale(.92)`, opacity: 0 },
          { transform: `translate(${dx + side * 38}px, 8px) rotate(${side * 12}deg) scale(.96)`, opacity: 1, offset: .28 },
          { transform: `translate(${dx - side * 22}px, -4px) rotate(${-side * 8}deg) scale(.98)`, opacity: 1, offset: .48 },
          { transform: end, opacity: 1 }
        ], { duration: 1050, delay: i * 110, easing: "cubic-bezier(.22, .8, .24, 1)", fill: "backwards" });
      });
      const current = deals;
      Promise.all(current.map((a) => a.finished)).then(() => {
        if (deals === current) { deals = []; box.classList.remove("is-dealing"); }
      }).catch(() => {});
    }
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    function renderCards() {
      box.textContent = "";
      box.classList.remove("has-selection");
      box.classList.toggle("is-first", deck.length === 5);
      deck.forEach((_, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "deck-card";
      b.setAttribute("aria-label", "Elegir carta " + (i + 1));
      b.setAttribute("aria-pressed", "false");
      b.innerHTML = '<span class="deck-card__inner"><span class="deck-card__face deck-card__back" aria-hidden="true"><span class="deck-card__corner">✦</span><span class="deck-card__seal"><img src="assets/niebla-emblema-solido.webp" alt="" width="112" height="112" draggable="false"></span><span class="deck-card__name">Niebla</span><span class="deck-card__corner deck-card__corner--end">✦</span></span><span class="deck-card__face deck-card__front" aria-hidden="true"></span></span>';
      b.addEventListener("click", () => {
        if (retryPending || mystic.classList.contains("is-entering")) return;
        const previous = won || savedDeck();
        if (previous) { if (!won) showDeck(previous, false); return; }
        stopDealing();
        selected = i;
        witchLoop.cancelRaven();
        witchLoop.react("throw");
        box.classList.add("has-selection");
        shuffleRow.hidden = true;
        resetTilt(b);
        $$(".deck-card", box).forEach((c, n) => { c.classList.toggle("is-selected", n === i); c.setAttribute("aria-pressed", n === i ? "true" : "false"); });
        if (secondRound && retryEmail) {
          secondStatus.hidden = true;
          award(retryEmail);
        } else {
          formDeck.hidden = false;
        }
      });
      if (canHover && !reduceMotion) {
        b.addEventListener("pointermove", (e) => {
          if (b.disabled || e.pointerType === "touch") return;
          const r = b.getBoundingClientRect();
          const x = Math.max(-1, Math.min(1, (e.clientX - r.left) / r.width * 2 - 1));
          const y = Math.max(-1, Math.min(1, (e.clientY - r.top) / r.height * 2 - 1));
          b.style.setProperty("--tilt-x", (-y * 7).toFixed(2) + "deg");
          b.style.setProperty("--tilt-y", (x * 9).toFixed(2) + "deg");
          b.classList.add("is-hovered");
        });
        b.addEventListener("pointerleave", () => resetTilt(b));
      }
      box.appendChild(b);
      });
    }


    function updateWitch() {
      const saved = !!won;
      witch.classList.toggle("has-prize", saved);
      $("#witch-label").textContent = saved ? "Tu código" : "El jinete te espera";
      witch.setAttribute("aria-label", saved ? "Ver y copiar tu código de descuento" : "El jinete te espera: elegir una carta");
      $("#deck-invite").textContent = saved ? "Ver mi código" : "Ver las cartas";
      mystic.classList.toggle("has-prize", saved);
    }

    function clearRetryAnimation() {
      retryTimers.forEach(clearTimeout);
      retryTimers = [];
      mystic.classList.remove("is-retrying");
      retryPending = false;
      retryReady = false;
    }

    function ensureSavedCards(d) {
      const count = d.carta === RETRY ? 5 : (d.cartas === 5 ? 5 : 4);
      const current = $$(".deck-card", box).length;
      if (current === count) return;
      const rest = BARAJA_PREMIOS.map((p, i) => i);
      deck.splice(0, deck.length, ...rest, ...(count === 5 ? [RETRY] : []));
      renderCards();
    }

    function revealResult() {
      clearTimeout(timer);
      if (!won) return;
      result.hidden = false;
      $("#deck-prize").textContent = won.premio;
      $("#deck-code").textContent = won.codigo;
      const forCart = !!cartDiscountRate(won.codigo);
      $("#deck-use").hidden = !forCart;
      $("#deck-redeem").textContent = forCart
        ? "Pega este código en «Código de descuento» de tu carrito o úsalo con el botón de abajo. Válido para tu primera compra."
        : "Este código aplica para reservar un Atelier de Filtrados o un Atelier de Espresso por WhatsApp. Carlos te confirmará el descuento.";
      $("#deck-wa").classList.toggle("btn--primary", !forCart);
      $("#deck-wa").classList.toggle("btn--ghost", forCart);
      $("#deck-wa").href = waLink("Hola Niebla, quiero canjear mi premio de la baraja: " + won.premio + ". Mi código es " + won.codigo + ".");
    }
    function showDeck(d, animate) {
      won = d;
      clearTimeout(timer);
      clearRetryAnimation();
      if (!animate) ensureSavedCards(d);
      retryPanel.hidden = true;
      secondStatus.hidden = true;
      box.classList.remove("is-waiting");
      $$(".deck-card__retry").forEach(el => el.remove());
      mystic.classList.add("is-compact");
      updateWitch();
      stopDealing();
      shuffleRow.hidden = true;
      box.classList.add("has-selection");
      $$(".deck-card", box).forEach(resetTilt);
      formDeck.hidden = true;
      $$(".deck-card", box).forEach((c, i) => {
        c.disabled = true;
        c.classList.toggle("is-selected", i === d.carta);
        c.classList.toggle("is-unused", i !== d.carta);
        c.setAttribute("aria-pressed", i === d.carta ? "true" : "false");
        if (i !== d.carta) { c.setAttribute("aria-label", "Carta " + (i + 1) + " no disponible"); return; }
        const p = BARAJA_PREMIOS.find((x) => x.codigo === d.codigo);
        const front = $(".deck-card__front", c);
        front.textContent = "";
        for (const [cls, text] of [["deck-card__name", "Descuento"], ["deck-card__percent", p ? p.corto : "✦"], ["deck-card__detail", p ? p.detalle : d.premio], ["deck-card__code", d.codigo]]) {
          const s = document.createElement("span"); s.className = cls; s.textContent = text; front.appendChild(s);
        }
        c.setAttribute("aria-label", d.premio + ". Código " + d.codigo);
        if (animate && !reduceMotion) {
          void c.offsetWidth;
          c.classList.add("is-flipped");
        } else {
          c.classList.add("no-anim", "is-flipped");
        }
      });
      if (animate && !reduceMotion) timer = setTimeout(revealResult, 1000);
      else revealResult();
    }

    formDeck.addEventListener("submit", (e) => {
      e.preventDefault();
      const previous = won || savedDeck();
      if (previous) { if (!won) showDeck(previous, false); return; }
      if (selected < 0) return;
      const correo = input.value.trim().toLowerCase();
      if (!correo || correo.length > 120 || !/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)*\.[A-Z]{2,}$/i.test(correo)) {
        $("#deck-email-err").textContent = "Escribe un correo válido.";
        input.setAttribute("aria-invalid", "true"); input.focus(); return;
      }
      $("#deck-email-err").textContent = ""; input.setAttribute("aria-invalid", "false");
      if (!secondRound && deck[selected] === RETRY) {
        retryEmail = correo;
        retryPending = true;
        witchLoop.react();
        stopDealing();
        formDeck.hidden = true;
        shuffleRow.hidden = true;
        box.classList.add("is-waiting");
        mystic.classList.add("is-compact");
        $$(".deck-card", box).forEach((c, i) => {
          c.disabled = true;
          resetTilt(c);
          if (i !== selected) return;
          const front = $(".deck-card__front", c);
          front.textContent = "";
          const label = document.createElement("span");
          label.className = "deck-card__retry";
          label.textContent = "↻";
          const text = document.createElement("span");
          text.className = "deck-card__detail deck-card__retry";
          text.textContent = "Vuelve a intentar";
          front.append(label, text);
          c.setAttribute("aria-label", "Vuelve a intentar");
          void c.offsetWidth;
          c.classList.add("is-flipped");
          if (reduceMotion) c.classList.add("no-anim");
        });
        const showRetry = () => {
          retryReady = true;
          retryPanel.hidden = false;
          if (mystic.open) $("#deck-retry-button").focus({ preventScroll: true });
        };
        if (reduceMotion) showRetry();
        else retryTimers.push(setTimeout(showRetry, 1000));
        return;
      }
      award(correo);
    });

    function award(correo) {
      if (won || selected < 0) return;
      const previous = savedDeck();
      if (previous) { showDeck(previous, false); return; }
      const p = BARAJA_PREMIOS[deck[selected]];
      if (!p) return;
      const d = { carta: selected, premio: p.premio, codigo: p.codigo, cartas: deck.length };
      writeLS(KEY, d);
      try {
        if (APPS_SCRIPT_URL) fetch(APPS_SCRIPT_URL, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ tipo: "baraja", correo, premio: p.premio, codigo: p.codigo }) }).catch(() => {});
      } catch { /* */ }
      mystic.classList.add("is-compact");
      retryEmail = "";
      showDeck(d, true);
    }
    input.addEventListener("input", () => { $("#deck-email-err").textContent = ""; input.setAttribute("aria-invalid", "false"); });
    $("#deck-copy").addEventListener("click", async () => {
      if (!won) return;
      const button = $("#deck-copy"), ok = await copyText(won.codigo);
      button.textContent = ok ? "¡Copiado!" : "No se pudo copiar";
      $("#deck-copy-status").textContent = ok ? "Código copiado" : "No se pudo copiar el código";
      setTimeout(() => { button.textContent = "Copiar código"; }, 1800);
    });
    $("#deck-use").addEventListener("click", () => {
      if (!won || !cartDiscountRate(won.codigo)) return;
      applyDiscount(won.codigo);
      closeDeck();
      openCart();
    });
    addEventListener("storage", (e) => { if (e.key === KEY) { const d = savedDeck(); if (d && !won) showDeck(d, false); } });
    renderCards();
    const initial = savedDeck(); if (initial) showDeck(initial, false);

    const shuffleButton = $("#deck-shuffle");
    shuffleButton.addEventListener("click", () => {
      if (won || selected >= 0 || retryPending || mystic.classList.contains("is-entering")) return;
      const previous = savedDeck();
      if (previous) { showDeck(previous, false); return; }
      const old = deck.join(",");
      for (let tries = 0; tries < 8; tries++) {
        shuffleDeck();
        if (deck.join(",") !== old) break;
      }
      deal();
    });
    function finishRetry() {
      if (!retryPending) return;
      clearRetryAnimation();
      stopDealing();
      secondRound = true;
      selected = -1;
      deck.splice(0, deck.length, ...BARAJA_PREMIOS.map((p, i) => i));
      shuffleDeck();
      renderCards();
      mystic.classList.remove("is-compact");
      $(".mystic__sub", mystic).textContent = "La niebla se abre: elige una de estas cuatro cartas. Todas guardan un premio.";
      secondStatus.textContent = "Elige otra carta. Usaremos el mismo correo.";
      secondStatus.hidden = false;
      shuffleRow.hidden = false;
      deal();
      if (mystic.open) {
        const first = $(".deck-card", box);
        first?.focus({ preventScroll: true });
      }
    }

    $("#deck-retry-button").addEventListener("click", () => {
      if (!retryPending || !retryReady) return;
      const previous = savedDeck();
      if (previous) { showDeck(previous, false); return; }
      retryReady = false;
      retryPanel.hidden = true;
      witchLoop.react();
      if (reduceMotion || !Element.prototype.animate) { finishRetry(); return; }
      mystic.classList.add("is-retrying");
      retryTimers.push(setTimeout(() => {
        stopDealing();
        const rect = box.getBoundingClientRect();
        const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
        box.classList.add("is-dealing");
        deals = $$(".deck-card", box).map((c, i) => {
          const r = c.getBoundingClientRect();
          const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
          const from = getComputedStyle(c).transform;
          const side = i % 2 ? 1 : -1;
          return c.animate([
            { transform: from === "none" ? "translate(0, 0)" : from, opacity: 1 },
            { transform: `translate(${dx * .45 + side * 45}px, ${dy * .4 - 35}px) rotate(${side * 150}deg) scale(.9)`, opacity: 1, offset: .45 },
            { transform: `translate(${dx}px, ${dy}px) rotate(${side * 360}deg) scale(.55)`, opacity: 0 }
          ], { duration: 850, delay: i * 55, easing: "cubic-bezier(.45,.05,.3,1)", fill: "forwards" });
        });
      }, 350));
      retryTimers.push(setTimeout(finishRetry, 1500));
    });

    let previousPadding = "";
    function openDeck(trigger) {
      if (mystic.open) return;
      opener = trigger;
      const previous = savedDeck();
      if (previous && !won) showDeck(previous, false);
      previousPadding = document.body.style.paddingRight;
      const scrollbar = window.innerWidth - document.documentElement.clientWidth;
      if (scrollbar > 0) document.body.style.paddingRight = (parseFloat(getComputedStyle(document.body).paddingRight) || 0) + scrollbar + "px";
      document.documentElement.classList.add("deck-open");
      document.body.classList.add("deck-open");
      scene.scrollTop = 0;
      stopDealing();
      box.classList.toggle("is-waiting", !reduceMotion && !won && selected < 0);
      mystic.classList.toggle("is-entering", !reduceMotion);
      game.inert = !reduceMotion;
      mystic.showModal();
      witchLoop.start();
      openers.forEach(o => o.setAttribute("aria-expanded", "true"));
      $("#deck-close").focus({ preventScroll: true });
      if (!reduceMotion) {
        const waitForRaven = !won && selected < 0 && !retryPending;
        mystic.classList.toggle("is-raven-intro", waitForRaven);
        mystic.classList.remove("is-deck-arriving");
        if (waitForRaven) {
          // Respaldo por si el video no puede reproducirse.
          introTimer = setTimeout(() => {
            mystic.classList.remove("is-entering");
            mystic.classList.remove("is-raven-intro");
            game.inert = false;
            box.classList.remove("is-waiting");
            if (!won && selected < 0 && !retryPending) deal();
          }, 16000);
        } else {
          introTimer = setTimeout(() => {
            mystic.classList.remove("is-entering");
            game.inert = false;
            box.classList.remove("is-waiting");
          }, 3200);
        }
      } else {
        box.classList.remove("is-waiting");
        if (retryPending && !retryReady) {
          clearTimeout(retryTimers[0]);
          retryReady = true;
          retryPanel.hidden = false;
        }
      }
    }

    function closeDeck() {
      if (!mystic.open) return;
      witchLoop.stop();
      clearTimeout(introTimer);
      mystic.classList.remove("is-entering", "is-raven-intro", "is-deck-arriving");
      game.inert = false;
      if (mystic.classList.contains("is-retrying")) finishRetry();
      stopDealing();
      if (!retryPending) box.classList.remove("is-waiting");
      mystic.close();
      document.documentElement.classList.remove("deck-open");
      document.body.classList.remove("deck-open");
      document.body.style.paddingRight = previousPadding;
      openers.forEach(o => o.setAttribute("aria-expanded", "false"));
      if (won) revealResultIfDone();
      opener?.focus({ preventScroll: true });
    }
    function revealResultIfDone() {
      if (won && result.hidden) revealResult();
    }

    /* Loop permanente del jinete y el cuervo: el siguiente movimiento empieza
       antes de que termine el actual y ambos se funden mientras siguen en movimiento. */
    const witchLoop = (() => {
      const CLIPS = ["assets/jinete-entrada.mp4?v=20261231d", "assets/jinete-espera.mp4?v=20261231d"];
      const INTRO = 0, IDLE = 1, LOOP = 1, GESTURE = 0, THROW = 0;
      // El cruce del loop cae cerca del final, cuando ambos clips vuelven a la pose base.
      const LEAD = .5, LOOP_FADE = 360, GESTURE_FADE = 600, RETURN_FADE = 700;
      const vids = $$(".mystic__video", mystic);
      const mist = $(".mystic__mist--2", mystic);
      const veil = $(".mystic__seamfog", mystic);
      const noop = { start() {}, stop() {}, react() {}, cancelRaven() {} };
      if (vids.length !== 2 || reduceMotion) return noop;
      let active = 0, current = 0, next = 1, running = false, gesture = null;
      let transition = null, raf = 0, session = 0, shown = false, mistWave = null;
      let dip = null, dipTimer = 0, warmed = false;
      vids.forEach(v => { v.muted = true; v.defaultMuted = true; v.playsInline = true; });

      const rewind = v => {
        if (v.currentTime !== 0) { try { v.currentTime = 0; } catch { /* */ } }
      };
      const load = (v, clip) => {
        if (v.dataset.clip === String(clip)) return;
        v.dataset.clip = String(clip);
        v.preload = "auto";
        v.src = CLIPS[clip];
        v.load();
      };
      const warmThrow = () => {
        if (warmed) return;
        warmed = true;
        const v = document.createElement("video");
        v.muted = true;
        v.preload = "auto";
        v.src = CLIPS[THROW];
        v.load();
      };
      const wave = duration => {
        if (!mist || !mist.animate) return;
        mistWave?.cancel();
        mistWave = mist.animate(
          [{ opacity: 0 }, { opacity: .08, offset: .5 }, { opacity: 0 }],
          { duration, easing: "ease-in-out", composite: "add" }
        );
      };
      const setVeil = (opacity, ms) => {
        if (!veil) return;
        veil.style.transition = "opacity " + ms + "ms ease-in-out";
        veil.style.opacity = String(opacity);
      };
      const clearDip = () => {
        clearTimeout(dipTimer);
        dipTimer = 0;
        dip = null;
        if (veil) { veil.style.transition = "none"; veil.style.opacity = "0"; }
      };
      const resetVideos = () => {
        cancelAnimationFrame(raf);
        raf = 0;
        transition = null;
        mistWave?.cancel();
        mistWave = null;
        clearDip();
        vids.forEach(v => {
          v.pause();
          v.style.transition = "none";
          v.classList.remove("is-visible", "is-front", "is-back");
        });
      };
      const finish = () => {
        const tr = transition;
        if (!tr || !running) return;
        const old = tr.prev;
        old.style.transition = "none";
        old.classList.remove("is-visible", "is-front", "is-back");
        old.pause();
        rewind(old);
        void old.offsetWidth;
        old.style.transition = "";
        transition = null;
        if (dip === "hold") {
          dip = null;
          setVeil(0, 520);
        }
        load(old, gesture === "throw" ? THROW : gesture === "rear" ? GESTURE : next);
      };
      const begin = (clip, duration = LOOP_FADE) => {
        if (!running || transition) return;
        if (clip === INTRO) {
          hideRaven();
          flightPending = nextFlight;
        }
        const prev = vids[active], inc = vids[1 - active];
        load(inc, clip);
        rewind(inc);
        const tr = { prev, inc, clip, duration, phase: "waiting", playing: false, base: inc.currentTime, started: 0 };
        transition = tr;
        current = clip;
        next = IDLE;
        const mine = session;
        inc.play().then(() => {
          if (running && mine === session && transition === tr) tr.playing = true;
        }).catch(() => {
          if (!running || mine !== session || transition !== tr) return;
          inc.pause();
          transition = null;
          current = Number(prev.dataset.clip);
          next = IDLE;
          if (dip === "hold") { dip = null; setVeil(0, 400); }
        });
      };
      const gestureClip = () => gesture === "throw" ? THROW : GESTURE;
      const startGesture = () => {
        const clip = gestureClip();
        nextFlight = gesture === "rear";
        hideRaven();
        gesture = null;
        // Si la pose actual no coincide con la base, se cruza bajo un velo de niebla.
        const v = vids[active];
        const nearBase = current !== INTRO && Number.isFinite(v.duration) && v.currentTime >= v.duration - LEAD - .15;
        if (!nearBase && veil) {
          dip = "in";
          setVeil(.94, 280);
          const mine = session;
          dipTimer = setTimeout(() => {
            if (!running || mine !== session || dip !== "in") return;
            dip = "hold";
            begin(clip, 240);
          }, 300);
          return;
        }
        begin(clip, GESTURE_FADE);
      };
      const tick = () => {
        if (!running) return;
        const front = vids[active];
        if (!shown) {
          if (!front.paused && front.readyState >= 3 && front.currentTime > 0) {
            shown = true;
            front.style.setProperty("--witch-fade", "700ms");
            front.classList.add("is-visible", "is-front");
            load(vids[1 - active], next);
            warmThrow();
          }
        } else if (transition) {
          const tr = transition, inc = tr.inc;
          if (tr.phase === "waiting" && tr.playing && !inc.paused && inc.readyState >= 3 && inc.currentTime > tr.base) {
            tr.phase = "fading";
            tr.started = performance.now();
            tr.prev.classList.remove("is-front");
            tr.prev.classList.add("is-back");
            inc.style.transition = "";
            inc.style.setProperty("--witch-fade", tr.duration + "ms");
            inc.classList.remove("is-back");
            inc.classList.add("is-front", "is-visible");
            active = vids.indexOf(inc);
            wave(tr.duration);
          } else if (tr.phase === "fading" && performance.now() - tr.started >= tr.duration + 20) {
            finish();
          }
        }
        if (shown && !transition && dip !== "in") {
          const v = vids[active];
          if (gesture) {
            startGesture();
          } else if (current === INTRO && Number.isFinite(v.duration) && v.duration > 0 && v.currentTime >= v.duration - .42) {
            begin(IDLE, RETURN_FADE);
          } else if (current !== INTRO && Number.isFinite(v.duration) && v.duration > 0 && v.currentTime >= v.duration - LEAD) {
            begin(next, LOOP_FADE);
          } else if (current === INTRO && v.ended) {
            begin(IDLE, RETURN_FADE);
          }
        }
      };
      const loop = () => {
        if (!running) return;
        tick();
        paintRaven();
        raf = requestAnimationFrame(loop);
      };

      vids.forEach(v => {
        v.addEventListener("playing", () => {
          if (running && transition && transition.inc === v) transition.playing = true;
        });
        v.addEventListener("timeupdate", tick);
        // Solo como respaldo si el navegador retrasó el cambio anticipado.
        v.addEventListener("ended", () => {
          if (running && shown && v === vids[active] && !transition && dip !== "in") {
            if (current === INTRO) { begin(IDLE, RETURN_FADE); }
            else begin(gesture ? gestureClip() : next, LOOP_FADE);
          }
        });
        v.addEventListener("error", () => {
          if (running && v === vids[active]) v.classList.remove("is-visible");
        });
      });

      /* Cuervo superpuesto: se recorta del cuadro actual para que la salida y
         el regreso coincidan exactamente con el cuervo del video. */
      const ravenPatch = $(".mystic__raven-patch", mystic);
      const raven = $(".mystic__raven", mystic);
      const ravenSprite = $(".mystic__raven-sprite", mystic);
      const ravenArt = $(".mystic__art-camera", mystic);
      const RW = 190, RH = 231, RX = 782, RY = 58;
      let flightPending = false, flightStart = 0, nextFlight = false;
      let heldVideo = null, departure = null, landing = null, patchPixels = null;
      const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
      const lerp = (a, b, t) => a + (b - a) * t;
      const makeCanvas = () => { const c = document.createElement("canvas"); c.width = RW; c.height = RH; return c; };
      const ravenCtx = raven ? raven.getContext("2d") : null;
      const sourceCanvas = makeCanvas();
      const sourceCtx = sourceCanvas.getContext("2d", { willReadFrequently: true });

      const releaseVideo = (resume = true) => {
        const held = heldVideo;
        heldVideo = null;
        if (held && resume && running) held.play().catch(() => {});
      };
      const holdVideo = v => {
        if (heldVideo === v) return;
        releaseVideo();
        heldVideo = v;
        v.pause();
      };
      const hideRaven = (resume = true) => {
        flightPending = false;
        flightStart = 0;
        departure = null;
        landing = null;
        if (raven) raven.style.opacity = "0";
        if (ravenPatch) ravenPatch.style.opacity = "0";
        releaseVideo(resume);
      };
      const finishEntrance = () => {
        if (!mystic.open || !mystic.classList.contains("is-entering")) return;
        clearTimeout(introTimer);
        mystic.classList.remove("is-entering");
        if (mystic.classList.contains("is-raven-intro")) {
          mystic.classList.remove("is-raven-intro");
          mystic.classList.add("is-deck-arriving");
        }
        game.inert = false;
        box.classList.remove("is-waiting");
        if (!won && selected < 0 && !retryPending) deal();
      };
      const captureRaven = v => {
        try {
          sourceCtx.clearRect(0, 0, RW, RH);
          if (!patchPixels) {
            if (!ravenPatch.complete || !ravenPatch.naturalWidth) return null;
            sourceCtx.drawImage(ravenPatch, 0, 0, RW, RH);
            patchPixels = sourceCtx.getImageData(0, 0, RW, RH).data;
            sourceCtx.clearRect(0, 0, RW, RH);
          }
          sourceCtx.drawImage(v, RX, RY, RW, RH, 0, 0, RW, RH);
          const image = sourceCtx.getImageData(0, 0, RW, RH), d = image.data;
          const count = RW * RH, alpha = new Float32Array(count);
          for (let k = 0; k < count; k++) {
            const q = k * 4;
            const lc = (d[q] + d[q + 1] + d[q + 2]) / 3;
            const lb = (patchPixels[q] + patchPixels[q + 1] + patchPixels[q + 2]) / 3;
            alpha[k] = Math.max(0, Math.min(1, ((lb - lc) / Math.max(1, lb - 14) - .12) / .76)) * patchPixels[q + 3] / 255;
          }
          const labels = new Int32Array(count), queue = new Int32Array(count);
          let label = 0, best = 0, bestSize = 0;
          for (let k = 0; k < count; k++) {
            if (labels[k] || alpha[k] <= .45) continue;
            label++;
            let head = 0, tail = 0;
            queue[tail++] = k; labels[k] = label;
            while (head < tail) {
              const p = queue[head++], x = p % RW, y = (p / RW) | 0;
              for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                const xx = x + dx, yy = y + dy;
                if (xx < 0 || xx >= RW || yy < 0 || yy >= RH) continue;
                const n = yy * RW + xx;
                if (!labels[n] && alpha[n] > .45) { labels[n] = label; queue[tail++] = n; }
              }
            }
            if (tail > bestSize) { bestSize = tail; best = label; }
          }
          if (!best) return null;
          const keep = new Uint8Array(count);
          for (let k = 0; k < count; k++) {
            if (labels[k] !== best) continue;
            const x = k % RW, y = (k / RW) | 0;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
              const xx = x + dx, yy = y + dy;
              if (xx >= 0 && xx < RW && yy >= 0 && yy < RH) keep[yy * RW + xx] = 1;
            }
          }
          for (let k = 0; k < count; k++) {
            const q = k * 4;
            d[q] = 16; d[q + 1] = 13; d[q + 2] = 14;
            d[q + 3] = keep[k] ? Math.round(alpha[k] * 255) : 0;
          }
          const out = makeCanvas();
          out.getContext("2d").putImageData(image, 0, 0);
          return out;
        } catch { return null; }
      };

      // Curva cúbica que conserva la velocidad al entrar y salir de las vueltas.
      const curve = (a, b, va, vb, u, duration) => {
        const u2 = u * u, u3 = u2 * u;
        return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * duration * va
          + (-2 * u3 + 3 * u2) * b + (u3 - u2) * duration * vb;
      };

      const paintRaven = () => {
        const v = vids[active];
        vids.forEach(video => {
          const rate = flightPending && video.dataset.clip === "0" && video.currentTime >= 3.5 ? 1.65 : 1;
          if (video.playbackRate !== rate) video.playbackRate = rate;
        });
        if (!raven || !ravenPatch || !flightPending) return;
        if (!flightStart) {
          if (current !== IDLE || transition || !shown || v.dataset.clip !== "1") return;
          holdVideo(v);
          departure = captureRaven(v);
          if (!departure) { hideRaven(); finishEntrance(); return; }
          flightStart = performance.now();
        }
        const t = (performance.now() - flightStart) / 1000;
        const TAKE = .2, LOOP_A = 1.15, LOOP_B = 3.55, LAND = 4.4;

        // Salida: el recorte cubre primero al cuervo original. El parche entra después.
        // Llegada: se retira primero el parche y, unos cuadros después, el recorte.
        if (t >= 4.62) {
          hideRaven();
          finishEntrance();
          return;
        }
        if (t >= TAKE && t < 3.95 && heldVideo) releaseVideo();
        if (!landing && t >= 3.95) {
          holdVideo(v);
          landing = captureRaven(v);
          if (!landing) { hideRaven(); finishEntrance(); return; }
        }
        raven.style.opacity = "1";
        ravenPatch.style.opacity = t >= .12 && t < 4.52 ? "1" : "0";

        const art = ravenArt.getBoundingClientRect();
        const patch = ravenPatch.getBoundingClientRect();
        const base = patch.width / RW;
        const px = 95, py = 125;
        const home = {
          x: patch.left + px * base,
          y: patch.top + py * patch.height / RH,
          s: base, r: 0, vx: 0, vy: 0
        };
        const vw = window.innerWidth, vh = window.innerHeight;
        const mobile = vw <= 600;
        const near = (mobile ? Math.min(vw * .44, vh * .24) : Math.min(285, vw * .21, vh * .32)) / 155;
        const rx = mobile ? vw * .18 : Math.min(vw * .16, 235);
        const ry = mobile ? 20 : Math.min(vh * .04, 36);
        const cx = vw * .5;
        // Las vueltas pasan por la parte alta e iluminada de la luna.
        const cy = art.top + art.height * (mobile ? .235 : .215);
        const omega = Math.PI * 4 / (LOOP_B - LOOP_A);
        // Dos vueltas: desde el lado derecho sube y avanza hacia la izquierda.
        const circle = th => ({
          x: cx + rx * Math.cos(th),
          y: cy - ry * Math.sin(th),
          s: near * (.9 + .1 * (1 - Math.cos(th)) / 2),
          r: Math.sin(th) * 8,
          vx: -rx * Math.sin(th) * omega,
          vy: -ry * Math.cos(th) * omega
        });
        const connect = (from, to, u, duration) => ({
          x: curve(from.x, to.x, from.vx, to.vx, u, duration),
          y: curve(from.y, to.y, from.vy, to.vy, u, duration),
          s: lerp(from.s, to.s, ease(u)),
          r: lerp(from.r, to.r, ease(u))
        });
        let p;
        if (t < TAKE) p = home;
        else if (t < LOOP_A) p = connect(home, circle(0), (t - TAKE) / (LOOP_A - TAKE), LOOP_A - TAKE);
        else if (t < LOOP_B) p = circle((t - LOOP_A) * omega);
        else if (t < LAND) p = connect(circle(Math.PI * 4), home, (t - LOOP_B) / (LAND - LOOP_B), LAND - LOOP_B);
        else p = home;

        const c = ravenCtx;
        c.clearRect(0, 0, RW, RH);
        // Una sola silueta nítida por cuadro, sin mezclar dos poses.
        const sequence = [0, 1, 2, 1];
        const spriteReady = ravenSprite && ravenSprite.complete && ravenSprite.naturalWidth;
        if (t < TAKE + .1) c.drawImage(departure, 0, 0);
        else if (t >= LAND - .15) c.drawImage(landing, 0, 0);
        else if (spriteReady) {
          const step = Math.floor((t - TAKE - .1) * 8);
          c.drawImage(ravenSprite, sequence[step % 4] * RW, 0, RW, RH, 0, 0, RW, RH);
        } else c.drawImage(departure, 0, 0);
        // Borde muy sutil durante el vuelo para separar el cuervo del jinete negro.
        const separation = t < TAKE || t >= LAND ? 0 : Math.min(ease((t - TAKE) / .35), ease((LAND - t) / .35));
        raven.style.filter = separation > 0
          ? "drop-shadow(0 0 0.6px rgba(220,215,205," + (.75 * separation).toFixed(3) + ")) drop-shadow(0 0 0.6px rgba(220,215,205," + (.55 * separation).toFixed(3) + "))"
          : "none";
        raven.style.transform = "translate(" + p.x.toFixed(2) + "px," + p.y.toFixed(2) + "px) rotate(" + p.r.toFixed(2)
          + "deg) scale(" + p.s.toFixed(5) + ") translate(" + (-px) + "px," + (-py) + "px)";
      };

      return {
        start() {
          session++;
          resetVideos();
          hideRaven();
          flightPending = true;
          running = true; gesture = null; shown = false;
          active = 0; current = 0; next = 1;
          const front = vids[0];
          load(front, 0);
          rewind(front);
          void front.offsetWidth;
          vids.forEach(v => { v.style.transition = ""; });
          front.play().catch(() => {});
          raf = requestAnimationFrame(loop);
        },
        cancelRaven() { hideRaven(); },
        stop() {
          session++;
          running = false;
          hideRaven(false);
          resetVideos();
        },
        react(kind = "rear") {
          if (!running) return;
          const v = vids[active];
          const want = kind === "throw" ? THROW : GESTURE;
          // Si ese gesto acaba de empezar o ya viene en camino, no se reinicia.
          if (transition && transition.clip === want) return;
          if (dip === "in") return;
          if (!transition && shown && current === want && v.currentTime < 1.2) return;
          if (current === INTRO && v.currentTime < v.duration - .5) return;
          gesture = kind === "throw" ? "throw" : "rear";
          tick();
        }
      };
    })();

    const illustration = $(".mystic__illustration", mystic);
    const parallax = $(".mystic__parallax", mystic);
    openers.forEach(o => {
      const preload = () => {
        if (illustration && illustration.loading !== "eager") illustration.loading = "eager";
      };
      ["pointerenter", "pointerdown", "focus"].forEach(type => o.addEventListener(type, preload, { once: true, passive: true }));
      o.addEventListener("click", preload);
    });
    if (canHover && !reduceMotion && parallax) {
      mystic.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "mouse" || !mystic.open) return;
        const x = (e.clientX / window.innerWidth - .5) * -10;
        const y = (e.clientY / window.innerHeight - .5) * 6;
        parallax.style.setProperty("--mystic-x", x.toFixed(2) + "px");
        parallax.style.setProperty("--mystic-y", y.toFixed(2) + "px");
      }, { passive: true });
      mystic.addEventListener("pointerleave", () => {
        parallax.style.setProperty("--mystic-x", "0px");
        parallax.style.setProperty("--mystic-y", "0px");
      });
    }

    openers.forEach(o => o.addEventListener("click", () => openDeck(o)));
    $("#deck-close").addEventListener("click", closeDeck);
    mystic.addEventListener("cancel", e => { e.preventDefault(); closeDeck(); });
    mystic.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeDeck(); }
    });
    mystic.addEventListener("pointerdown", e => { outsideDown = e.target === mystic; });
    mystic.addEventListener("click", e => {
      if (outsideDown && e.target === mystic) closeDeck();
      outsideDown = false;
    });
  })();

  /* ---------- Inicio ---------- */
  renderCart();
  loadCatalog()
    .then(({ prods, demo }) => {
      PRODUCTS = prods;
      $("#dev-banner").hidden = !demo;
      syncScrollPad();
      renderProducts();
      reconcileCart(); renderCart();
      renderQuiz();
      injectProductLD(prods);
    })
    .catch((err) => {
      console.error("[Niebla] No se pudo cargar el catálogo", err);
      $("#products").innerHTML = `<p class="products__error">No pudimos invocar el catálogo${location.protocol === "file:" ? " (abre el sitio con un servidor local, no como archivo)" : ""}. Escríbenos por WhatsApp y te contamos qué hay disponible.</p>`;
    });

  // Exponer utilidades para pruebas en consola
  window.Niebla = { parseCSV, buildOrderMessage, waLink, clp };
})();
