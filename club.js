(() => {
  "use strict";
  const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwUwqAv6bdfybDxXZRjusxx4nxU6Cafr1uYLlzWw4uTwEfYMRXlF5HAA-hxNj-DJxzR/exec";
  const $ = (s) => document.querySelector(s);
  const form = $("#club-form"), button = $("#club-submit");
  let sending = false;

  function error(id, msg) {
    $("#" + id + "-err").textContent = msg;
    if (id === "club-birthday") {
      $("#club-birthday-day").setAttribute("aria-invalid", msg ? "true" : "false");
      $("#club-birthday-month").setAttribute("aria-invalid", msg ? "true" : "false");
    } else $("#" + id).setAttribute("aria-invalid", msg ? "true" : "false");
  }

  form.addEventListener("input", (e) => {
    const id = e.target.id || "";
    const key = id.startsWith("club-birthday") ? "club-birthday" : id;
    if ($("#" + key + "-err")) error(key, "");
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (sending) return;
    const nombre = $("#club-name").value.trim();
    const phone = $("#club-phone").value.trim();
    let digits = phone.replace(/\D/g, "");
    if (digits.length === 11 && digits.startsWith("56")) digits = digits.slice(2);
    const whatsapp = /^9\d{8}$/.test(digits) && /^[+\d\s()-]+$/.test(phone) ? "56" + digits : "";
    const correo = $("#club-email").value.trim().toLowerCase();
    const day = $("#club-birthday-day").value, month = $("#club-birthday-month").value;
    const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const cumpleanos = day && month && +day <= days[+month - 1] ? day + "-" + month : "";

    const errors = {
      "club-name": nombre ? "" : "Escribe tu nombre.",
      "club-phone": whatsapp ? "" : "Usa un celular chileno: +56 9 y 8 dígitos.",
      "club-email": /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)*\.[A-Z]{2,}$/i.test(correo) ? "" : "Escribe un correo válido.",
      "club-birthday": cumpleanos ? "" : "Elige un día y un mes válidos."
    };
    let first = null;
    for (const [id, msg] of Object.entries(errors)) {
      error(id, msg);
      if (msg && !first) first = id === "club-birthday" ? $("#club-birthday-day") : $("#" + id);
    }
    $("#club-status").textContent = "";
    if (first) { first.focus(); return; }

    sending = true; button.disabled = true; button.textContent = "Guardando…";
    try {
      await fetch(APPS_SCRIPT_URL, {
        method: "POST", mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ tipo: "club", nombre, whatsapp, correo, cumpleanos })
      });
      form.hidden = true;
      $("#club-done").hidden = false;
      $("#club-done-text").textContent = "Enviamos tus datos a Niebla, " + nombre + ". Nos vemos en tu próxima taza de café.";
      $("#club-done").focus({ preventScroll: true });
      form.reset();
    } catch {
      $("#club-status").textContent = "No pudimos enviar tus datos. Revisa tu conexión e inténtalo de nuevo.";
    } finally {
      sending = false; button.disabled = false; button.textContent = "Guardar mis datos";
    }
  });
})();
