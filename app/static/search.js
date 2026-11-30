// Search boxes: title suggestions as you type, keyboard navigation, ⌘K / "/" to focus.
(() => {
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  document.querySelectorAll(".search").forEach((form) => {
    const input = form.querySelector('input[name="q"]');
    const list = form.querySelector(".suggest");
    if (!input || !list) return;
    let items = [], active = -1, timer, ctrl;

    const go = (it) => { location.href = "/wiki/" + encodeURIComponent(it.path); };
    function render() {
      const q = input.value.trim().toLowerCase();
      list.innerHTML = "";
      items.forEach((it, i) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        const t = it.title, k = t.toLowerCase().indexOf(q);
        li.innerHTML = k >= 0 && q
          ? esc(t.slice(0, k)) + "<b>" + esc(t.slice(k, k + q.length)) + "</b>" + esc(t.slice(k + q.length))
          : esc(t);
        if (i === active) li.className = "active";
        li.onmousedown = (e) => { e.preventDefault(); go(it); };
        list.appendChild(li);
      });
      list.classList.toggle("show", items.length > 0 && document.activeElement === input);
    }
    input.addEventListener("input", () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (!q) { items = []; render(); return; }
      timer = setTimeout(async () => {
        if (ctrl) ctrl.abort();           // a newer keystroke cancels the older lookup
        ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 4000);
        form.classList.add("busy");
        try {
          const r = await fetch("/api/suggest?q=" + encodeURIComponent(q), { signal: ctrl.signal });
          items = (await r.json()).results; active = -1; render();
        } catch (e) { /* aborted or offline server: keep the last list */ }
        finally { clearTimeout(t); form.classList.remove("busy"); }
      }, 110);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { items = []; render(); input.blur(); return; }
      if (!items.length) return;
      if (e.key === "ArrowDown") { active = (active + 1) % items.length; render(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { active = (active - 1 + items.length) % items.length; render(); e.preventDefault(); }
      else if (e.key === "Enter" && active >= 0) { e.preventDefault(); go(items[active]); }
    });
    input.addEventListener("focus", render);
    input.addEventListener("blur", () => setTimeout(() => list.classList.remove("show"), 120));
    form.addEventListener("submit", (e) => { if (!input.value.trim()) e.preventDefault(); });
  });

  // ⌘K or "/" jumps to the search box from anywhere
  addEventListener("keydown", (e) => {
    const typing = /input|textarea/i.test(document.activeElement?.tagName || "");
    if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
      const input = document.querySelector('.search input[name="q"]');
      if (input) { e.preventDefault(); input.focus(); input.select(); }
    }
  });
})();
