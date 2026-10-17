/**
 * terron 15.10: СИМУЛЯТОР ЧАТА для лаборатории /ui.
 *
 * В одиночке чата нет, а схемы управления надо щупать «как в бою»: лента
 * растёт, строки чата наезжают на панель, рука тянется к полю ввода. Сюда
 * пишут вымышленные реплики от имён игроков и наций ЭТОГО матча, раз в 6–15 с.
 * Строки идут тем же путём, что настоящий чат (EventsDisplay.addChatLine),
 * но без аккаунта автора — модерации слать нечего.
 *
 * Обычный модуль без зависимостей рендера: EventsDisplay импортирует только
 * имя события.
 */

export const SIM_CHAT_EVENT = "terron-sim-chat";

const LINES_RU = [
  "кто на севере, давайте союз",
  "не трогайте меня, я мирный",
  "гг",
  "бункеры ставь, у тебя дыра на берегу",
  "у кого ПВО, прикройте",
  "кто кинул ядерку?? 😡",
  "давайте вместе на лидера",
  "я афк минуту",
  "спасибо за войска",
  "нация справа жирная, ешьте её",
  "го союз против синего",
  "у меня 40% карты, сдавайтесь",
  "лодки идут к тебе",
  "фабрики решают",
  "разорвал союз, извини",
];

const LINES_EN = [
  "anyone north want an alliance?",
  "pls dont attack me",
  "gg",
  "who nuked me??",
  "lets team up on the leader",
  "afk 1 min",
  "thx for troops",
  "boats incoming",
  "build SAMs guys",
  "nice try",
];

let timer: number | null = null;

/**
 * Запустить поток. Автора выбирает лента (EventsDisplay) из живых игроков и
 * наций матча — у неё есть игра, у этого модуля нет.
 */
export function startSimChat(
  lang: () => string,
  minMs = 6000,
  maxMs = 15000,
): void {
  stopSimChat();
  let i = 0;
  const next = () => {
    const lines = lang() === "ru" ? LINES_RU : LINES_EN;
    const text = lines[(i * 5 + 1) % lines.length];
    i++;
    window.dispatchEvent(new CustomEvent(SIM_CHAT_EVENT, { detail: { text } }));
    timer = window.setTimeout(
      next,
      minMs + (((i * 2654435761) >>> 0) % Math.max(1, maxMs - minMs)),
    );
  };
  timer = window.setTimeout(next, 2500);
}

export function stopSimChat(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
}

export function simChatRunning(): boolean {
  return timer !== null;
}
