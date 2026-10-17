import { html, TemplateResult } from "lit";

/**
 * terron 16.10: общий вид окон настроек матча (основные и графика) — как на
 * нашей главной (владелец: «дизайн как у нашей главной, а то помесь»): лист
 * --t-sheet, чернила --t-ink, жёсткая тень --t-shadow, квадратные рамки,
 * Oswald в заголовках и IBM Plex Mono в подписях. Токены темы объявлены на
 * :root — в матче они тоже есть. Таблетки вместо «включено/выключено».
 * Корневой элемент окна — `.tsm-overlay.tsm-root`.
 */
export const TSM_STYLE = html`<style>
  .tsm-overlay.tsm-root {
    position: fixed;
    inset: 0;
    z-index: 2000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgba(43, 42, 36, 0.35);
    font-family: var(--t-body);
  }
  .tsm-root .tsm-panel {
    width: 100%;
    max-width: 440px;
    max-height: 84vh;
    display: flex;
    flex-direction: column;
    background: var(--t-sheet);
    border: 1px solid var(--t-ink);
    box-shadow: var(--t-shadow);
    color: var(--t-ink);
  }
  .tsm-root .tsm-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px 8px;
  }
  .tsm-root .tsm-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font: 600 17px/1 var(--t-display);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--t-ink);
  }
  /* иконки игры белые — на листе их инвертируем в чернила */
  .tsm-root .tsm-title img,
  .tsm-root .tsm-ic,
  .tsm-root .tsm-mute img,
  .tsm-root .tsm-exit img {
    filter: invert(1) brightness(0.25);
  }
  .tsm-root .tsm-back {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-right: 6px;
    padding: 5px 9px;
    font: 500 12px/1 var(--t-display);
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--t-ink);
    border: 1px solid var(--t-ink);
    background: var(--t-parchment);
    box-shadow: var(--t-shadow-sm);
  }
  .tsm-root .tsm-close {
    width: 32px;
    height: 32px;
    font-size: 24px;
    line-height: 1;
    color: var(--t-ink-soft);
  }
  .tsm-root .tsm-close:hover {
    color: var(--t-ink);
  }
  .tsm-root .tsm-tabs {
    display: flex;
    border-bottom: 1px solid var(--t-line);
    padding: 0 10px;
  }
  .tsm-root .tsm-tab {
    flex: 1 1 0;
    padding: 9px 4px;
    font: 500 13px/1 var(--t-display);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--t-ink-soft);
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
  }
  .tsm-root .tsm-tab.tsm-tab-on {
    color: var(--t-ink);
    border-bottom-color: var(--t-ink);
  }
  .tsm-root .tsm-body {
    overflow-y: auto;
    padding: 6px 8px 8px;
    display: flex;
    flex-direction: column;
  }
  .tsm-root .tsm-sec {
    margin: 12px 8px 4px;
    font: 500 11px/1 var(--t-mono);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--t-ink-soft);
  }
  .tsm-root .tsm-row {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    text-align: left;
    padding: 9px 8px;
    color: var(--t-ink);
  }
  .tsm-root button.tsm-row:hover {
    background: rgba(43, 42, 36, 0.05);
  }
  .tsm-root .tsm-ic {
    flex: 0 0 auto;
  }
  .tsm-root .tsm-ic.tsm-ic-svg {
    filter: none;
    display: inline-flex;
    width: 20px;
    color: var(--t-ink);
  }
  .tsm-root .tsm-txt {
    flex: 1 1 auto;
    min-width: 0;
  }
  .tsm-root .tsm-lbl {
    font: 500 14px/1.25 var(--t-body);
  }
  .tsm-root .tsm-desc {
    font: 400 12px/1.3 var(--t-body);
    color: var(--t-ink-soft);
    margin-top: 2px;
  }
  .tsm-root .tsm-pill {
    flex: 0 0 auto;
    position: relative;
    width: 36px;
    height: 20px;
    border-radius: 10px;
    background: rgba(43, 42, 36, 0.12);
    border: 1px solid var(--t-ink-soft);
    transition: background 0.15s;
  }
  .tsm-root .tsm-pill .tsm-knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--t-parchment);
    border: 1px solid var(--t-ink-soft);
    box-sizing: border-box;
    transition: transform 0.15s;
  }
  .tsm-root .tsm-pill.tsm-on {
    background: var(--t-ink);
    border-color: var(--t-ink);
  }
  .tsm-root .tsm-pill.tsm-on .tsm-knob {
    transform: translateX(16px);
    border-color: var(--t-parchment);
  }
  .tsm-root .tsm-mute {
    position: relative;
    flex: 0 0 auto;
    color: var(--t-ink);
  }
  .tsm-root .tsm-strike {
    position: absolute;
    left: -2px;
    top: 9px;
    width: 24px;
    height: 2px;
    background: var(--t-red);
    transform: rotate(-45deg);
  }
  .tsm-root .tsm-range {
    width: 100%;
    margin-top: 6px;
    accent-color: var(--t-ink);
  }
  .tsm-root .tsm-val {
    flex: 0 0 auto;
    width: 44px;
    text-align: right;
    font: 500 12px/1 var(--t-mono);
    color: var(--t-ink-soft);
  }
  .tsm-root .tsm-seg {
    display: flex;
    margin: 2px 8px 0;
    border: 1px solid var(--t-ink);
    box-shadow: var(--t-shadow-sm);
  }
  .tsm-root .tsm-seg-btn {
    flex: 1 1 0;
    padding: 9px 6px;
    font: 500 13px/1 var(--t-display);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--t-ink);
    background: var(--t-parchment);
  }
  .tsm-root .tsm-seg-btn + .tsm-seg-btn {
    border-left: 1px solid var(--t-ink);
  }
  .tsm-root .tsm-seg-btn.tsm-seg-on {
    color: var(--t-parchment);
    background: var(--t-ink);
  }
  .tsm-root .tsm-note {
    margin: 8px 8px 4px;
    font: 400 12px/1.35 var(--t-body);
    color: var(--t-ink-soft);
  }
  .tsm-root .tsm-go {
    flex: 0 0 auto;
    font-size: 20px;
    color: var(--t-ink-soft);
  }
  .tsm-root .tsm-exit {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin: 4px 10px 10px;
    padding: 10px;
    font: 500 13px/1 var(--t-display);
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--t-red);
    border: 1px solid var(--t-red);
    background: var(--t-parchment);
    box-shadow: var(--t-shadow-sm);
  }
  .tsm-root .tsm-exit:hover {
    color: #fff;
    background: var(--t-red);
  }
  .tsm-root .tsm-exit:hover img {
    filter: invert(1);
  }
  .tsm-root .tsm-exit.tsm-reset {
    color: var(--t-ink);
    border-color: var(--t-ink);
  }
  .tsm-root .tsm-exit.tsm-reset:hover {
    color: var(--t-parchment);
    background: var(--t-ink);
  }
</style>`;

/** Значок строки: картинка игры (белая → инвертируем) или SVG (uiIcon). */
export function tsmIcon(icon: string | TemplateResult | null) {
  if (icon === null || icon === "") return "";
  if (typeof icon === "string")
    return html`<img class="tsm-ic" src=${icon} alt="" width="20" height="20" />`;
  return html`<span class="tsm-ic tsm-ic-svg">${icon}</span>`;
}

/** Строка с таблеткой-переключателем. */
export function tsmToggleRow(
  icon: string | TemplateResult | null,
  label: string,
  desc: string,
  on: boolean,
  onClick: () => void,
) {
  return html`<button class="tsm-row" @click=${onClick}>
    ${tsmIcon(icon)}
    <div class="tsm-txt">
      <div class="tsm-lbl">${label}</div>
      ${desc ? html`<div class="tsm-desc">${desc}</div>` : ""}
    </div>
    <span
      class="tsm-pill ${on ? "tsm-on" : ""}"
      role="switch"
      aria-checked=${on ? "true" : "false"}
      ><span class="tsm-knob"></span
    ></span>
  </button>`;
}

/** Строка с ползунком и значением справа. */
export function tsmSliderRow(
  label: string,
  desc: string,
  min: number,
  max: number,
  step: number,
  value: number,
  shown: string,
  onInput: (e: Event) => void,
) {
  return html`<div class="tsm-row tsm-static">
    <div class="tsm-txt">
      <div class="tsm-lbl">${label}</div>
      ${desc ? html`<div class="tsm-desc">${desc}</div>` : ""}
      <input
        class="tsm-range"
        type="range"
        min=${min}
        max=${max}
        step=${step}
        .value=${String(value)}
        @input=${onInput}
      />
    </div>
    <div class="tsm-val">${shown}</div>
  </div>`;
}
