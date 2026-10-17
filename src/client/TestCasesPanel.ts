import { getApiBase } from "./Api";
import { getAuthHeader } from "./Auth";
import { getCurrentLang, translateText } from "./Utils";

/**
 * terron 15.10: ТЕСТ-ЗАДАНИЯ ДЛЯ ТЕСТЕРОВ (только dev.terron.io).
 *
 * Кнопка слева внизу главной + панель со списком активных кейсов. Галочку
 * «пройдено» ставит СЕРВЕР по архиву онлайн-матча (platform-api
 * src/testCases.ts) — игрок ничего не присылает. Награда — ПТС за каждый кейс
 * и ачивка «Проф. тестировщик» по числу пройденных.
 *
 * Обычный DOM, а не Lit: панель маленькая, живёт вне матча (в матче скрыта
 * по body.in-game) и не должна тянуть рендер-зависимости в стартовый чанк.
 */

interface TestCase {
  id: number;
  kind: string;
  title: { ru: string; en: string };
  desc: { ru: string; en: string };
  rewardPts: number;
  expiresAt: number;
  passedBy: number;
  passed: boolean;
}

interface TestCasesResponse {
  signedIn: boolean;
  passedTotal: number;
  cases: TestCase[];
}

const STYLE_ID = "terron-test-cases-style";

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = `
  .tc-btn{position:fixed;left:8px;bottom:58px;z-index:900;display:flex;gap:6px;
    align-items:center;padding:6px 10px;border:1px solid var(--t-ink,#2b2a24);
    background:var(--t-sheet,#fff);color:var(--t-ink,#2b2a24);font:600 12px/1 system-ui,sans-serif;
    cursor:pointer;box-shadow:2px 2px 0 var(--t-ink,#2b2a24)}
  .tc-btn b{background:#c0392b;color:#fff;padding:2px 5px;font-size:11px}
  body.in-game .tc-btn, body.in-game .tc-panel{display:none!important}
  .tc-panel{position:fixed;left:8px;bottom:96px;z-index:901;width:min(380px,calc(100vw - 16px));
    max-height:min(70vh,560px);overflow:auto;background:var(--t-sheet,#fff);color:var(--t-ink,#2b2a24);
    border:1px solid var(--t-ink,#2b2a24);box-shadow:3px 3px 0 var(--t-ink,#2b2a24);
    padding:12px;font:13px/1.4 system-ui,sans-serif}
  .tc-panel h3{margin:0 0 6px;font:700 15px/1.2 system-ui,sans-serif}
  .tc-panel .tc-intro{margin:0 0 10px;color:#444}
  .tc-card{border:1px solid #d6d0bd;padding:8px;margin-bottom:8px;background:#fbf8ef}
  .tc-card.ok{border-color:#2e7d32;background:#eef7ee}
  .tc-card .tc-h{display:flex;justify-content:space-between;gap:8px;font-weight:700}
  .tc-card .tc-m{display:flex;justify-content:space-between;gap:8px;margin-top:6px;font-size:12px;color:#555}
  .tc-card .tc-st{font-weight:700}
  .tc-card.ok .tc-st{color:#2e7d32}
  .tc-note{margin-top:6px;font-size:12px;color:#7a4b00}
  .tc-x{float:right;border:0;background:none;font-size:16px;cursor:pointer;color:inherit}
  `;
  document.head.appendChild(st);
}

async function fetchCases(): Promise<TestCasesResponse | null> {
  try {
    const r = await fetch(getApiBase() + "/test-cases", {
      headers: { Authorization: await getAuthHeader() },
    });
    if (!r.ok) return null;
    return (await r.json()) as TestCasesResponse;
  } catch {
    return null;
  }
}

function esc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
}

/** Текст кейса на языке интерфейса: ru — русский, остальные — английский. */
export function caseText(t: { ru: string; en: string }, lang: string): string {
  return lang === "ru" ? t.ru : t.en;
}

/** Чистая разметка панели — её крутит тест. */
export function renderTestCases(
  data: TestCasesResponse,
  lang: string,
  now: number,
  tr: (k: string, p?: Record<string, string | number>) => string,
): string {
  const pts = data.cases[0]?.rewardPts ?? 0;
  const cards = data.cases
    .map((c) => {
      const hours = Math.max(0, Math.ceil((c.expiresAt - now) / 3_600_000));
      return `<div class="tc-card${c.passed ? " ok" : ""}">
        <div class="tc-h"><span>${esc(caseText(c.title, lang))}</span><span>+${c.rewardPts} 💎</span></div>
        <div>${esc(caseText(c.desc, lang))}</div>
        <div class="tc-m"><span class="tc-st">${esc(
          c.passed ? "✓ " + tr("test_cases.passed") : tr("test_cases.todo"),
        )}</span><span>${esc(tr("test_cases.left", { h: hours }))} · ${esc(
          tr("test_cases.passed_by", { n: c.passedBy }),
        )}</span></div>
      </div>`;
    })
    .join("");
  return `<button class="tc-x" data-tc-close aria-label="close">✕</button>
    <h3>🧪 ${esc(tr("test_cases.title"))}</h3>
    ${
      data.cases.length === 0
        ? `<p class="tc-intro">${esc(tr("test_cases.empty"))}</p>`
        : `<p class="tc-intro">${esc(tr("test_cases.intro", { pts }))}</p>${cards}`
    }
    ${
      data.signedIn
        ? `<div class="tc-m">${esc(tr("test_cases.total", { n: data.passedTotal }))}</div>`
        : `<div class="tc-note">${esc(tr("test_cases.signin"))}</div>`
    }`;
}

export function mountTestCasesPanel(): void {
  if (document.querySelector(".tc-btn")) return;
  ensureStyles();
  const btn = document.createElement("button");
  btn.className = "tc-btn";
  btn.type = "button";
  const panel = document.createElement("div");
  panel.className = "tc-panel";
  panel.style.display = "none";
  document.body.append(btn, panel);

  let data: TestCasesResponse | null = null;
  const paintButton = () => {
    const open = data?.cases.filter((c) => !c.passed).length ?? 0;
    btn.innerHTML = `🧪 ${esc(translateText("test_cases.button"))}${
      open > 0 ? ` <b>${open}</b>` : ""
    }`;
    // Нет активных кейсов — кнопку не показываем вовсе.
    btn.style.display = data && data.cases.length > 0 ? "" : "none";
  };
  const paintPanel = () => {
    if (!data) return;
    panel.innerHTML = renderTestCases(
      data,
      getCurrentLang(),
      Date.now(),
      (k, p) => translateText(k, p),
    );
  };
  const refresh = async () => {
    const d = await fetchCases();
    if (!d) return;
    data = d;
    paintButton();
    if (panel.style.display !== "none") paintPanel();
  };

  btn.addEventListener("click", () => {
    const open = panel.style.display === "none";
    panel.style.display = open ? "" : "none";
    if (open) {
      paintPanel();
      void refresh();
    }
  });
  panel.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("[data-tc-close]")) {
      panel.style.display = "none";
    }
  });
  // Матч закончился → вернулись на главную: галочки могли появиться.
  new MutationObserver(() => {
    if (!document.body.classList.contains("in-game")) void refresh();
  }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("terron-lang-loaded", () => {
    paintButton();
    paintPanel();
  });
  window.setInterval(() => void refresh(), 120_000);
  void refresh();
}
