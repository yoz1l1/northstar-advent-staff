(() => {
  "use strict";
  const API_HISTORY_EVENT = "weststar:my-prizes";
  const originalFetch = window.fetch.bind(window);
  let latestPrizes = [];
  let panel, historyButton, musicButton;
  let audioContext = null, musicTimer = null, musicStep = 0;
  const melody = [659.25, 783.99, 880, 783.99, 659.25, 587.33, 523.25, 587.33, 659.25, 783.99, 987.77, 880, 783.99, 659.25, 587.33, 523.25];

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

  function ensureControls() {
    if (!document.body || document.getElementById("wsx-history-button")) return;
    const style = el("style");
    style.textContent = `
      #wsx-controls{position:fixed;right:16px;bottom:16px;z-index:2147483000;display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 32px);font:14px system-ui,sans-serif}
      #wsx-controls button,#wsx-history-panel button{border:1px solid rgba(231,210,165,.55);border-radius:999px;background:#173b34;color:#fff4dc;padding:10px 14px;font:inherit;cursor:pointer;box-shadow:0 4px 18px #0005}
      #wsx-controls button:hover,#wsx-history-panel button:hover{background:#245448}
      #wsx-history-panel{position:fixed;right:16px;bottom:72px;z-index:2147483000;width:min(390px,calc(100vw - 32px));max-height:min(65vh,560px);overflow:auto;padding:16px;border:1px solid #c9aa70;border-radius:18px;background:#102c28;color:#fff4df;box-shadow:0 12px 40px #0009;font:14px/1.45 system-ui,sans-serif}
      #wsx-history-panel[hidden]{display:none}
      .wsx-head{display:flex;align-items:center;justify-content:space-between;font-size:17px;margin-bottom:12px}
      .wsx-head button{font-size:20px;padding:2px 10px}
      .wsx-list{display:grid;gap:10px}
      .wsx-prize{padding:12px;border:1px solid #ffffff24;border-radius:12px;background:#ffffff0b}
      .wsx-prize strong{display:block;margin:4px 0}
      .wsx-prize p{margin:6px 0;color:#e3ddcf}
      .wsx-day,.wsx-empty{color:#d7bd8c;font-size:12px}
      .wsx-code-row{display:flex;gap:8px;align-items:center;justify-content:space-between;margin-top:10px}
      .wsx-code-row code{overflow-wrap:anywhere;color:#f2d89e;font-size:13px}
      .wsx-code-row button{padding:6px 10px;white-space:nowrap;font-size:12px}
      @media(max-width:480px){#wsx-controls{right:10px;bottom:10px}#wsx-history-panel{right:10px;bottom:66px}}
    `;
    document.head.append(style);
    const controls = el("div", { id: "wsx-controls" });
    historyButton = el("button", { id: "wsx-history-button", type: "button" }, "🎁 Мои призы");
    historyButton.hidden = true;
    historyButton.addEventListener("click", () => { renderHistory(); panel.hidden = !panel.hidden; });
    musicButton = el("button", { id: "wsx-music-button", type: "button", "aria-pressed": "false" }, "♫ Включить музыку");
    musicButton.addEventListener("click", toggleMusic);
    controls.append(historyButton, musicButton);
    panel = el("aside", { id: "wsx-history-panel", "aria-label": "Мои призы" });
    panel.hidden = true;
    document.body.append(controls, panel);
  }

  function playNote(frequency, start, duration, type = "sine", volume = 0.045) {
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(audioContext.destination);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  function scheduleMusic() {
    if (!audioContext || audioContext.state !== "running") return;
    const now = audioContext.currentTime + 0.03;
    const freq = melody[musicStep % melody.length];
    playNote(freq, now, 0.32, "sine", 0.035);
    playNote(freq * 2, now, 0.2, "triangle", 0.012);
    if (musicStep % 4 === 0) {
      const chord = [261.63, 329.63, 392.00];
      chord.forEach((f, i) => playNote(f, now, 1.35, "sine", 0.009));
    }
    musicStep++;
  }

  async function toggleMusic() {
    if (musicTimer) {
      clearInterval(musicTimer);
      musicTimer = null;
      if (audioContext) await audioContext.suspend();
      musicButton.textContent = "♫ Включить музыку";
      musicButton.setAttribute("aria-pressed", "false");
      return;
    }
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error("Audio unavailable");
      if (!audioContext) audioContext = new AudioCtx();
      await audioContext.resume();
      musicStep = 0;
      scheduleMusic();
      musicTimer = setInterval(scheduleMusic, 430);
      musicButton.textContent = "♫ Выключить музыку";
      musicButton.setAttribute("aria-pressed", "true");
    } catch (_) {
      musicButton.textContent = "Звук недоступен";
    }
  }

  window.addEventListener(API_HISTORY_EVENT, () => {
    ensureControls();
    historyButton.hidden = false;
    renderHistory();
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ensureControls, { once: true });
  else ensureControls();
})();