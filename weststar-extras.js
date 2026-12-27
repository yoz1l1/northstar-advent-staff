(() => {
  "use strict";
  const API_HISTORY_EVENT = "weststar:my-prizes";
  const originalFetch = window.fetch.bind(window);
  let latestPrizes = [];
  let panel, historyButton, musicButton;
  const rhythmTitle = "Новогодний ритм · колокольчики";
  let audio = null, trackIndex = 0, musicOn = false;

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
      html,body{min-height:100%;background:#101827!important;background-image:none!important}
      body{min-height:100vh;isolation:isolate}
      body:before,body:after{display:none!important;content:none!important;background:none!important}
      *{background-image:none!important}
    `;
    document.head.append(style);

    // Remove only oversized decorative artwork (such as the old village illustration),
    // while leaving small interface icons untouched.
    const stripDecorativeArtwork = () => {
      document.querySelectorAll("svg,canvas,[style]").forEach(node => {
        if (node.closest("#wsx-controls,#wsx-history-panel")) return;
        const rect = node.getBoundingClientRect();
        const large = rect.width > Math.max(320, innerWidth * 0.45) &&
                      rect.height > Math.max(180, innerHeight * 0.30);
        const positioned = ["fixed","absolute"].includes(getComputedStyle(node).position);
        if (large && (node.tagName.toLowerCase() === "svg" || positioned)) {
          node.style.setProperty("display","none","important");
        }
      });
    };
    stripDecorativeArtwork();
    if (!window.__wsxPlainBgObserver && document.body) {
      window.__wsxPlainBgObserver = new MutationObserver(stripDecorativeArtwork);
      window.__wsxPlainBgObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["style","class"]});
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
    musicButton = el("button", { id: "wsx-music-button", type: "button", "aria-pressed": "false" }, "♫ Включить ритм");
    musicButton.addEventListener("click", toggleMusic);
    controls.append(historyButton, musicButton);
    panel = el("aside", { id: "wsx-history-panel", "aria-label": "Мои призы" });
    panel.hidden = true;
    document.body.append(controls, panel);
  }

  let audioContext = null, rhythmTimer = null, rhythmStep = 0;
  function playRhythmStep() {
    if (!audioContext || !musicOn) return;
    const t = audioContext.currentTime;
    const step = rhythmStep % 8;
    // Original synthesized festive percussion: soft kick, woodblock and bright sleigh-bell ticks.
    if (step === 0 || step === 4) {
      const kick = audioContext.createOscillator(), gain = audioContext.createGain();
      kick.type = "sine"; kick.frequency.setValueAtTime(105,t); kick.frequency.exponentialRampToValueAtTime(48,t+0.12);
      gain.gain.setValueAtTime(0.24,t); gain.gain.exponentialRampToValueAtTime(0.001,t+0.16);
      kick.connect(gain); gain.connect(audioContext.destination); kick.start(t); kick.stop(t+0.17);
    }
    if (step === 2 || step === 6) {
      const wood = audioContext.createOscillator(), gain = audioContext.createGain();
      wood.type = "triangle"; wood.frequency.setValueAtTime(780,t);
      gain.gain.setValueAtTime(0.075,t); gain.gain.exponentialRampToValueAtTime(0.001,t+0.045);
      wood.connect(gain); gain.connect(audioContext.destination); wood.start(t); wood.stop(t+0.05);
    }
    if (step % 2 === 0 || step === 7) {
      [2150,2780,3460].forEach((freq,i) => {
        const bell=audioContext.createOscillator(), gain=audioContext.createGain();
        bell.type="sine"; bell.frequency.value=freq*(step===7?1.08:1);
        gain.gain.setValueAtTime(i===0?0.035:0.018,t);
        gain.gain.exponentialRampToValueAtTime(0.001,t+0.22);
        bell.connect(gain); gain.connect(audioContext.destination); bell.start(t); bell.stop(t+0.23);
      });
    }
    rhythmStep++;
  }
  function startRhythm() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioContext) audioContext = new AudioCtx();
    audioContext.resume();
    rhythmStep=0;
    playRhythmStep();
    rhythmTimer=window.setInterval(playRhythmStep,250);
    if (musicButton) musicButton.textContent = "♫ " + rhythmTitle + " · Выключить";
  }
  function stopRhythm() {
    if (rhythmTimer) window.clearInterval(rhythmTimer);
    rhythmTimer=null;
    if (audioContext) audioContext.suspend();
    if (musicButton) musicButton.textContent = "♫ Включить ритм";
  }

  function toggleMusic() {
    if (musicOn) {
      musicOn = false;
      stopRhythm();
      musicButton.setAttribute("aria-pressed", "false");
      return;
    }
    musicOn = true;
    startRhythm();
    musicButton.setAttribute("aria-pressed", "true");
  }

  window.addEventListener(API_HISTORY_EVENT, () => {
    ensureControls();
    historyButton.hidden = false;
    renderHistory();
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ensureControls, { once: true });
  else ensureControls();
})();