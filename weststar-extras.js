(() => {
  "use strict";
  const API_HISTORY_EVENT = "weststar:my-prizes";
  const originalFetch = window.fetch.bind(window);
  let latestPrizes = [];
  let panel, historyButton;

  window.fetch = async (...args) => {
    const response = await originalFetch(...args);
    try {
      const copy = response.clone();
      const data = await copy.json();
      if (data && data.ok && data.prize && Number.isInteger(Number(data.prize.day_number))) {
        const prize = data.prize;
        latestPrizes = latestPrizes.filter(item => Number(item.day) !== Number(prize.day_number));
        latestPrizes.push({ day: prize.day_number, ...prize });
        window.dispatchEvent(new CustomEvent(API_HISTORY_EVENT));
      } else if (data && data.ok && Array.isArray(data.days) && data.days.some(day => day && (day.claimed || day.prize))) {
        latestPrizes = data.days.filter(day => day && day.prize).map(day => ({
          day: day.day_number, date: day.calendar_date, ...day.prize
        }));
        window.dispatchEvent(new CustomEvent(API_HISTORY_EVENT));
      }
    } catch (_) {}
    return response;
  };

  function el(tag, attrs = {}, text = "") {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
    if (text) node.textContent = text;
    return node;
  }

  function renderHistory() {
    if (!panel) return;
    panel.replaceChildren();
    const header = el("div", { class: "wsx-head" });
    header.append(el("strong", {}, "Мои призы"));
    const close = el("button", { type: "button", "aria-label": "Закрыть" }, "×");
    close.addEventListener("click", () => panel.hidden = true);
    header.append(close);
    panel.append(header);
    if (!latestPrizes.length) {
      panel.append(el("p", { class: "wsx-empty" }, "Пока нет полученных призов. Открой доступное окошко календаря."));
      return;
    }
    const list = el("div", { class: "wsx-list" });
    latestPrizes.slice().sort((a,b) => Number(a.day)-Number(b.day)).forEach(prize => {
      const card = el("section", { class: "wsx-prize" });
      card.append(el("div", { class: "wsx-day" }, "Окошко " + prize.day + (prize.date ? " · " + prize.date : "")));
      card.append(el("strong", {}, prize.title || "Ваш приз"));
      if (prize.text) card.append(el("p", {}, prize.text));
      const codeRow = el("div", { class: "wsx-code-row" });
      codeRow.append(el("code", {}, prize.code || "Код не указан"));
      const copy = el("button", { type: "button" }, "Копировать");
      copy.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(String(prize.code || ""));
          copy.textContent = "Скопировано";
          setTimeout(() => copy.textContent = "Копировать", 1400);
        } catch (_) {
          copy.textContent = "Не удалось";
        }
      });
      codeRow.append(copy);
      card.append(codeRow);
      list.append(card);
    });
    panel.append(list);
  }

  function applyWinterScene() {
    if (!document.head || document.getElementById("wsx-winter-style")) return;
    const style = el("style", { id: "wsx-winter-style" });
    style.textContent = `
      html,body{min-height:100%;background:#0b211b!important;background-image:none!important}
      body{min-height:100vh;isolation:isolate;position:relative}
      body:before,body:after{display:none!important;content:none!important;background:none!important}
      *{background-image:none!important}
      body button,body [role="tab"],body nav a,body [role="navigation"] a{color:#f7f3e8!important;text-shadow:0 1px 2px #071a14!important}
      body button[aria-selected="true"],body [role="tab"][aria-selected="true"]{color:#fff8df!important}
      #wsx-atmosphere{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:20;contain:strict}
      #wsx-atmosphere:before{content:"";position:absolute;inset:-15%;background:
        radial-gradient(ellipse at 18% 22%,rgba(139,190,255,.13),transparent 42%),
        radial-gradient(ellipse at 82% 68%,rgba(155,190,255,.10),transparent 44%),
        radial-gradient(ellipse at 52% 105%,rgba(225,237,255,.08),transparent 38%);
        animation:wsx-glow 12s ease-in-out infinite alternate}
      .wsx-flake{position:absolute;top:-12px;left:var(--x);width:var(--size);height:var(--size);
        border-radius:50%;background:rgba(245,250,255,var(--alpha));box-shadow:0 0 7px rgba(205,228,255,.65);
        opacity:0;animation:wsx-fall var(--duration) linear var(--delay) infinite}
      @keyframes wsx-fall{0%{transform:translate3d(0,-3vh,0);opacity:0}
        8%{opacity:var(--alpha)}90%{opacity:var(--alpha)}100%{transform:translate3d(var(--drift),108vh,0);opacity:0}}
      @keyframes wsx-glow{from{opacity:.55;transform:scale(1)}to{opacity:1;transform:scale(1.08)}}
      @media(prefers-reduced-motion:reduce){.wsx-flake,#wsx-atmosphere:before{animation:none!important}.wsx-flake{display:none}}
    `;
    document.head.append(style);

    // Remove the old large village artwork and any stale snow/trail overlays.
    const removeOldSnow = () => {
      document.querySelectorAll("img,picture,svg,canvas").forEach(node => {
        if (node.closest("#wsx-controls,#wsx-history-panel,#wsx-atmosphere")) return;
        const rect=node.getBoundingClientRect();
        if (rect.width > Math.max(260,innerWidth*.22) && rect.height > Math.max(100,innerHeight*.16)) node.remove();
      });
      document.querySelectorAll("body *").forEach(node => {
        if (node.closest("#wsx-controls,#wsx-history-panel,#wsx-atmosphere")) return;
        const rect=node.getBoundingClientRect();
        if (rect.width < innerWidth*.42 || rect.height < innerHeight*.22) return;
        const cs=getComputedStyle(node);
        if (cs.backgroundImage && cs.backgroundImage !== "none") node.style.setProperty("background-image","none","important");
      });
      document.querySelectorAll(
        '[id*="snow" i],[class*="snow" i],[id*="flake" i],[class*="flake" i],[id*="falling" i],[class*="falling" i]'
      ).forEach(node => {
        if (node.id !== "wsx-atmosphere" && !node.closest("#wsx-controls,#wsx-history-panel")) node.remove();
      });
      document.querySelectorAll("canvas").forEach(node => {
        const rect=node.getBoundingClientRect();
        const cs=getComputedStyle(node);
        if(rect.width>=innerWidth*.7 && rect.height>=innerHeight*.5 &&
           ["fixed","absolute"].includes(cs.position)) node.remove();
      });
    };
    removeOldSnow();
    if (!window.__wsxOldSnowObserver && document.body) {
      window.__wsxOldSnowObserver = new MutationObserver(removeOldSnow);
      window.__wsxOldSnowObserver.observe(document.body,{childList:true,subtree:true});
    }

    if (!document.getElementById("wsx-atmosphere")) {
      const atmosphere=el("div",{id:"wsx-atmosphere","aria-hidden":"true"});
      for(let i=0;i<58;i++){
        const flake=el("i",{class:"wsx-flake"});
        flake.style.setProperty("--x",(Math.random()*100)+"%");
        flake.style.setProperty("--size",(1.5+Math.random()*3.2)+"px");
        flake.style.setProperty("--alpha",(0.32+Math.random()*.48).toFixed(2));
        flake.style.setProperty("--duration",(9+Math.random()*15)+"s");
        flake.style.setProperty("--delay",(-Math.random()*24)+"s");
        flake.style.setProperty("--drift",(-55+Math.random()*110)+"px");
        atmosphere.append(flake);
      }
      document.body.append(atmosphere);
    }
  }

  function ensureControls() {
    if (!document.body || document.getElementById("wsx-history-button")) return;
    applyWinterScene();
    const style = el("style");
    style.textContent = `
      #wsx-controls{position:fixed;right:16px;bottom:16px;z-index:2147483000;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 32px);font:14px system-ui,sans-serif}
      #wsx-controls button,#wsx-history-panel button{border:1px solid rgba(231,210,165,.55);border-radius:999px;background:#18345b;color:#f5f0e5;padding:10px 14px;font:inherit;cursor:pointer;box-shadow:0 4px 18px #0005}
      #wsx-controls button:hover,#wsx-history-panel button:hover{background:#244a78}
      #wsx-history-panel{position:fixed;right:16px;bottom:72px;z-index:2147483000;width:min(390px,calc(100vw - 32px));max-height:min(65vh,560px);overflow:auto;padding:16px;border:1px solid #8da9d1;border-radius:18px;background:#102541;color:#f4f6fb;box-shadow:0 12px 40px #0009;font:14px/1.45 system-ui,sans-serif}
      #wsx-history-panel[hidden]{display:none}
      .wsx-head{display:flex;align-items:center;justify-content:space-between;font-size:17px;margin-bottom:12px}
      .wsx-head button{font-size:20px;padding:2px 10px}
      .wsx-list{display:grid;gap:10px}
      .wsx-prize{padding:12px;border:1px solid #ffffff24;border-radius:12px;background:#ffffff0b}
      .wsx-prize strong{display:block;margin:4px 0}
      .wsx-prize p{margin:6px 0;color:#e3ddcf}
      .wsx-day,.wsx-empty{color:#b8cce8;font-size:12px}
      .wsx-code-row{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:10px}
      .wsx-code-row code{overflow-wrap:anywhere;color:#d9e7ff;font-size:13px}
      .wsx-code-row button{padding:6px 10px;white-space:nowrap;font-size:12px}
      @media(max-width:480px){#wsx-controls{right:10px;bottom:10px}#wsx-history-panel{right:10px;bottom:66px}}
    `;
    document.head.append(style);
    const controls = el("div", { id: "wsx-controls" });
    historyButton = el("button", { id: "wsx-history-button", type: "button" }, "🎁 Мои призы");
    historyButton.hidden = true;
    historyButton.addEventListener("click", () => { renderHistory(); panel.hidden = !panel.hidden; });
    controls.append(historyButton);
    panel = el("aside", { id: "wsx-history-panel", "aria-label": "Мои призы" });
    panel.hidden = true;
    document.body.append(controls, panel);
  }

  window.addEventListener(API_HISTORY_EVENT, () => {
    ensureControls();
    historyButton.hidden = false;
    renderHistory();
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ensureControls, { once: true });
  else ensureControls();
})();