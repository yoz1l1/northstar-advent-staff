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
      body button,body [role="tab"],body nav a,body [role="navigation"] a{color:#f7f3e8!important}
      body button[aria-selected="true"],body [role="tab"][aria-selected="true"]{color:#fff8df!important}
      #wsx-history-panel{filter:none!important;box-shadow:0 12px 40px #0009!important}
    `;
    document.head.append(style);

    // Remove only legacy snowfall layers; do not strip the app's own gradients or decorations.
    const purgeEffects = () => {
      document.querySelectorAll(
        '#wsx-atmosphere,[id*="snow" i],[class*="snow" i],[id*="flake" i],[class*="flake" i],[id*="falling" i],[class*="falling" i],canvas'
      ).forEach(node => {
        if (!node.closest("#wsx-controls,#wsx-history-panel")) node.remove();
      });
    };
    purgeEffects();
    if (!window.__wsxEffectPurgeObserver && document.body) {
      window.__wsxEffectPurgeObserver = new MutationObserver(purgeEffects);
      window.__wsxEffectPurgeObserver.observe(document.body,{childList:true,subtree:true});
    }

    // Re-trigger the prize entrance whenever the modal changes from hidden to visible.
    const modal=document.getElementById("prize-modal");
    const prizeCard=modal && (modal.querySelector(".prize-modal") || modal);
    if(modal && prizeCard && !modal.dataset.wsxRevealBound){
      modal.dataset.wsxRevealBound="1";
      let wasVisible=modal.classList.contains("show");
      const observer=new MutationObserver(()=>{
        const visible=modal.classList.contains("show");
        if(visible && !wasVisible){
          wasVisible=true;
          prizeCard.classList.remove("wsx-prize-reveal");
          void prizeCard.offsetWidth;
          prizeCard.classList.add("wsx-prize-reveal");
        }else if(!visible && wasVisible){
          wasVisible=false;
          prizeCard.classList.remove("wsx-prize-reveal");
        }
      });
      observer.observe(modal,{attributes:true,attributeFilter:["class"]});
    }

    if(!document.getElementById("wsx-prize-polish")){
      const polish=el("style",{id:"wsx-prize-polish"});
      polish.textContent=`
        /* Softer, consistent forest-green and warm-gold surfaces. */
        .nav,.admin-tabs{border-color:rgba(225,213,181,.22)!important;background-color:rgba(7,25,24,.38)!important}
        .nav a,.nav button,.admin-tabs button{color:rgba(247,240,226,.86)!important}
        /* Keep the selected login role dark on its light gold background. */
        body .role-switch button.active,body .role-switch button[aria-selected="true"]{color:#1d261d!important;background:linear-gradient(135deg,#ead8ac,#c7a86c)!important;border-color:rgba(255,244,216,.55)!important;text-shadow:none!important;box-shadow:0 4px 15px rgba(203,167,102,.2)!important}
        body .role-switch button:not(.active){color:#c6d0c2!important;background:transparent!important;text-shadow:none!important}
        body .role-switch button:not(.active):hover{color:#f2d89e!important;background:rgba(228,202,145,.09)!important}
        .nav a:hover,.nav button:hover,.admin-tabs button:hover{color:#f2d89e!important}
        .admin-tabs button.active{color:#f2d89e!important;background:rgba(215,184,122,.13)!important}
        .calendar-frame{border-color:rgba(224,202,154,.30)!important;background:linear-gradient(145deg,rgba(26,54,49,.92),rgba(10,29,27,.95))!important;box-shadow:0 18px 48px rgba(0,0,0,.2),inset 0 1px rgba(255,255,255,.045)!important}
        .day{border-color:rgba(229,211,169,.25)!important;background:linear-gradient(150deg,rgba(57,83,70,.90),rgba(22,48,42,.98))!important;box-shadow:inset 0 1px rgba(255,255,255,.07),0 8px 19px rgba(0,0,0,.14)!important;transition:transform .42s cubic-bezier(.2,.8,.2,1),border-color .35s,box-shadow .35s,background .35s!important}
        .day.available{border-color:rgba(222,194,132,.56)!important;background:linear-gradient(150deg,rgba(78,101,74,.96),rgba(29,58,47,.99))!important}
        .day.available:hover{border-color:rgba(247,220,164,.9)!important;box-shadow:0 15px 30px rgba(0,0,0,.22),inset 0 1px rgba(255,255,255,.11),0 0 24px rgba(219,184,111,.11)!important}
        .day.claimed{border-color:rgba(226,190,123,.62)!important;background:linear-gradient(150deg,rgba(100,77,55,.91),rgba(52,43,34,.98))!important}
        .story-panel,.login-card,.progress-card,.stat,.admin-panel{border-color:rgba(225,207,164,.24)!important;box-shadow:0 12px 34px rgba(0,0,0,.16),inset 0 1px rgba(255,255,255,.035)!important}
        input,select,textarea{border-color:rgba(225,207,164,.25)!important;background-color:rgba(7,25,23,.55)!important;color:#f7f0e2!important;transition:border-color .25s,box-shadow .25s,background-color .25s!important}
        input:focus,select:focus,textarea:focus{border-color:rgba(230,199,135,.72)!important;box-shadow:0 0 0 3px rgba(215,184,122,.12)!important;outline:none!important}
        .btn{box-shadow:0 7px 22px rgba(190,151,82,.16),inset 0 1px rgba(255,255,255,.22)!important}
        .btn:not(.btn-outline):not(.btn-danger):not(.btn-success):not(.btn-secondary):not(.danger):not(.success){color:#201b12!important;background:linear-gradient(135deg,#ead8ac,#c7a86c)!important;border-color:rgba(255,244,216,.58)!important;text-shadow:none!important}
        .btn.btn-outline,button[id*="logout"],a[id*="logout"]{color:#f7f0e2!important;background:rgba(255,255,255,.055)!important;border-color:rgba(229,211,169,.48)!important;text-shadow:0 1px 2px rgba(0,0,0,.35)!important}
        .btn.btn-outline:hover,button[id*="logout"]:hover,a[id*="logout"]:hover{color:#f2d89e!important;background:rgba(215,184,122,.13)!important;border-color:rgba(242,216,158,.72)!important}
        .btn:hover{filter:brightness(1.055)}
        .modal-backdrop.show{animation:wsx-backdrop-in .42s ease-out both!important}
        .prize-modal.wsx-prize-reveal{transform-origin:50% 65%;animation:wsx-prize-rise .82s cubic-bezier(.16,1,.3,1) both!important;will-change:transform,opacity,filter}
        .prize-modal.wsx-prize-reveal>*{animation:wsx-prize-content .55s cubic-bezier(.2,.8,.2,1) both}
        .prize-modal.wsx-prize-reveal>*:nth-child(1){animation-delay:.04s}
        .prize-modal.wsx-prize-reveal>*:nth-child(2){animation-delay:.10s}
        .prize-modal.wsx-prize-reveal>*:nth-child(3){animation-delay:.16s}
        .prize-modal.wsx-prize-reveal>*:nth-child(4){animation-delay:.22s}
        .prize-modal.wsx-prize-reveal>*:nth-child(5){animation-delay:.28s}
        .prize-modal.wsx-prize-reveal .prize-star{animation:wsx-star-intro .72s .08s cubic-bezier(.16,1,.3,1) both,starPulse 2.5s .9s ease-in-out infinite}
        @keyframes wsx-backdrop-in{from{opacity:0}to{opacity:1}}
        @keyframes wsx-prize-rise{0%{opacity:0;transform:translate3d(0,24px,0) scale(.955);filter:blur(7px)}62%{opacity:1;transform:translate3d(0,-3px,0) scale(1.008);filter:blur(0)}100%{opacity:1;transform:translate3d(0,0,0) scale(1);filter:blur(0)}}
        @keyframes wsx-prize-content{from{opacity:0;transform:translate3d(0,10px,0)}to{opacity:1;transform:translate3d(0,0,0)}}
        @keyframes wsx-star-intro{0%{opacity:0;transform:scale(.55) rotate(-14deg)}68%{opacity:1;transform:scale(1.13) rotate(4deg)}100%{opacity:1;transform:scale(1) rotate(0)}}
        @media(prefers-reduced-motion:reduce){.modal-backdrop.show,.prize-modal.wsx-prize-reveal,.prize-modal.wsx-prize-reveal>*,.prize-modal.wsx-prize-reveal .prize-star{animation:none!important;filter:none!important;transform:none!important}}
      `;
      document.head.append(polish);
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