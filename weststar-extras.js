(() => {
  "use strict";
  const API_HISTORY_EVENT = "weststar:my-prizes";
  const originalFetch = window.fetch.bind(window);
  let latestPrizes = [];
  let panel, historyButton, musicButton;
  const playlist = [
    { title: "Jingle Bells · инструментальная версия", url: "https://commons.wikimedia.org/wiki/Special:Redirect/file/Anonimo_-_Jingle_Bells_%28sintetizzatore%29.ogg" }
  ];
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
      html{min-height:100%;background:#081326!important}
      body{min-height:100vh;background:transparent!important;isolation:isolate}
      body>*{position:relative;z-index:1}
      body:before,body:after{content:"";position:fixed;inset:0;pointer-events:none;z-index:0}
      body:before{
        background:
          radial-gradient(ellipse at 14% 18%,rgba(67,117,174,.32),transparent 34%),
          radial-gradient(ellipse at 83% 24%,rgba(126,91,177,.22),transparent 31%),
          radial-gradient(ellipse at 68% 88%,rgba(27,139,145,.20),transparent 36%),
          linear-gradient(135deg,#071326 0%,#102744 48%,#101b38 100%);
      }
      body:after{
        opacity:.75;
        background:
          radial-gradient(circle at 18% 28%,rgba(188,216,255,.72) 0 2px,transparent 3px),
          radial-gradient(circle at 76% 18%,rgba(227,197,143,.8) 0 2px,transparent 3px),
          radial-gradient(circle at 88% 72%,rgba(188,216,255,.65) 0 1.5px,transparent 3px),
          radial-gradient(circle at 34% 82%,rgba(227,197,143,.7) 0 1.5px,transparent 3px),
          repeating-linear-gradient(135deg,transparent 0 74px,rgba(174,204,245,.045) 75px 76px,transparent 77px 148px);
        -webkit-mask-image:linear-gradient(to bottom,transparent 0%,#000 18%,#000 85%,transparent 100%);
        mask-image:linear-gradient(to bottom,transparent 0%,#000 18%,#000 85%,transparent 100%);
      }
      body{background-image:
        radial-gradient(ellipse 180px 180px at 8% 65%,transparent 58%,rgba(117,160,211,.13) 59% 60%,transparent 61%),
        radial-gradient(ellipse 260px 260px at 92% 42%,transparent 62%,rgba(205,174,126,.13) 63% 64%,transparent 65%),
        radial-gradient(ellipse 110px 110px at 72% 12%,transparent 58%,rgba(117,160,211,.11) 59% 61%,transparent 62%)!important;
      }
      @media(prefers-reduced-motion:no-preference){
        body:after{animation:wsx-drift 32s linear infinite}
        @keyframes wsx-drift{from{transform:translate3d(0,0,0)}to{transform:translate3d(18px,-12px,0)}}
      }
    `;
    document.head.append(style);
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
    musicButton = el("button", { id: "wsx-music-button", type: "button", "aria-pressed": "false" }, "♫ Включить музыку");
    musicButton.addEventListener("click", toggleMusic);
    controls.append(historyButton, musicButton);
    panel = el("aside", { id: "wsx-history-panel", "aria-label": "Мои призы" });
    panel.hidden = true;
    document.body.append(controls, panel);
  }

  function setTrack(index) {
    trackIndex = (index + playlist.length) % playlist.length;
    if (!audio) {
      audio = new Audio();
      audio.preload = "none";
      audio.volume = 0.32;
      audio.addEventListener("ended", () => setTrack(trackIndex + 1));
      audio.addEventListener("error", () => { if (musicOn) setTrack(trackIndex + 1); });
    }
    audio.src = playlist[trackIndex].url;
    if (musicOn) audio.play().catch(() => {
      musicOn = false;
      musicButton.textContent = "♫ Включить музыку";
      musicButton.setAttribute("aria-pressed", "false");
    });
    if (musicButton) musicButton.textContent = musicOn
      ? "♫ " + playlist[trackIndex].title + " · Выключить"
      : "♫ Включить музыку";
  }

  function toggleMusic() {
    if (musicOn) {
      musicOn = false;
      if (audio) audio.pause();
      musicButton.textContent = "♫ Включить музыку";
      musicButton.setAttribute("aria-pressed", "false");
      return;
    }
    musicOn = true;
    if (!audio) setTrack(trackIndex);
    else audio.play().catch(() => {
      musicOn = false;
      musicButton.textContent = "♫ Включить музыку";
      musicButton.setAttribute("aria-pressed", "false");
    });
    musicButton.textContent = "♫ " + playlist[trackIndex].title + " · Выключить";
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