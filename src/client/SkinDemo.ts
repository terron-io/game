// terron 06.10: ДЕМО СКИНА — «примерить» скин в живом матче ДО покупки.
//
// Просьба владельца: «нажимаю кнопку — стартует карта, где можно поиграть с этим
// ником и этим скином; строго одиночка и никакой сети, чтобы юзер ничего не
// обрёл, но убедился, что скин нравится и сконвертировался по максимуму».
//
// Как устроено:
//   • скин едет В САМУ косметику игрока (gameStartInfo.players[0].cosmetics.
//     customSkin) — рендер надевает его ТЕМ ЖЕ путём, что купленный named-скин
//     (WebGLFrameBuilder → SkinAtlasArray → territory.frag), поэтому в демо видно
//     ровно то, что увидят все в онлайне. Картинка — локальная запечка редактора
//     (те же 512/1024, фильтры, поворот), на сервер ничего не уходит;
//   • матч локальный (LocalServer), source "skin-demo": Main не ходит за
//     named-скином/косметикой, не считает «нажал играть» и сыгранные партии;
//     LocalServer НЕ архивирует партию (архив = статистика/ачивки/квесты/награды)
//     и не пишет её в F5-резюм; WinModal не ставит «реальную победу»;
//   • ручной dev-скин из localStorage на демо не действует — иначе он перебил бы
//     примеряемый скин (WebGLFrameBuilder.getDevSkin);
//   • бесконечные войска/золото и мгновенная стройка — чтобы за минуту
//     разрастись и посмотреть скин на большой территории, а не выживать;
//   • выход из матча (любой: «На главную», экран победы, F5) возвращает в
//     редактор /skins, где черновик уже восстановлен (SkinDraftStore).

import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
} from "../core/game/Game";
import { CustomSkinRef, UsernameSchema } from "../core/Schemas";
import { generateID } from "../core/Util";
import type { JoinLobbyEvent } from "./Main";
import {
  markSkinDemoReturn,
  setSkinDemoActive,
  SKIN_DEMO_BANNER_ID,
} from "./SkinDemoState";
import { L } from "./Utils";

/** Параметры демо в одном месте — правь тут. */
export const SKIN_DEMO_CONFIG = {
  // компактная карта (быстро грузится) с берегом и соседями — как у полигона
  gameMap: GameMapType.Britannia,
  difficulty: Difficulty.Easy,
  bots: 30,
  infiniteGold: true,
  infiniteTroops: true,
  instantBuild: true,
  spawnImmunityTicks: 30 * 10, // 30 секунд — успеть осмотреться
} as const;

function validNick(...cands: (string | null | undefined)[]): string {
  for (const c of cands) {
    const n = (c ?? "").trim();
    if (n && UsernameSchema.safeParse(n).success) return n;
  }
  return L("Игрок", "Player");
}

const BANNER_ID = SKIN_DEMO_BANNER_ID;

// Плашка «это демо» поверх матча: напоминание, что ничего не засчитывается, и
// короткий путь обратно к скину. Видна только в игре (body.in-game).
function mountBanner(nick: string): void {
  document.getElementById(BANNER_ID)?.remove();
  const el = document.createElement("div");
  el.id = BANNER_ID;
  el.innerHTML = `<style>
      #${BANNER_ID}{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);
        z-index:9000;display:none;align-items:center;gap:10px;padding:6px 8px 6px 12px;
        background:rgba(20,20,18,.82);color:#f3ecd6;font:600 12px/1.2 system-ui,sans-serif;
        border:1px solid rgba(255,255,255,.18);max-width:calc(100vw - 32px);
        pointer-events:auto}
      body.in-game #${BANNER_ID}{display:flex}
      #${BANNER_ID} b{color:#f7c948;letter-spacing:.04em}
      #${BANNER_ID} span{opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      #${BANNER_ID} button{flex:0 0 auto;cursor:pointer;border:0;padding:6px 10px;
        background:#f3ecd6;color:#2b2a24;font:700 12px/1 system-ui,sans-serif}
    </style>
    <b>${L("ДЕМО СКИНА", "SKIN DEMO")}</b>
    <span></span>
    <button type="button">${L("← К скину", "← Back to skin")}</button>`;
  // ник — текстом, не разметкой
  (el.querySelector("span") as HTMLElement).textContent = L(
    `«${nick}» · ничего не засчитывается`,
    `“${nick}” · nothing counts`,
  );
  el.querySelector("button")?.addEventListener("click", () => {
    void import("./SoftNavigate").then(({ softHome }) => softHome("/"));
  });
  document.body.appendChild(el);
}

/** Собирает и диспатчит join-lobby локального демо-матча с примеряемым скином. */
export function launchSkinDemo(
  opts: { nick: string; clanTag?: string | null; skin: CustomSkinRef },
  target: EventTarget = document.body,
): void {
  setSkinDemoActive(true);
  markSkinDemoReturn();
  let stored: string | null = null;
  try {
    stored = localStorage.getItem("username");
  } catch {
    /* приватный режим */
  }
  const nick = validNick(opts.nick, stored);
  mountBanner(nick);

  const gameID = generateID();
  const detail: JoinLobbyEvent = {
    gameID,
    gameStartInfo: {
      gameID,
      players: [
        {
          clientID: generateID(),
          username: nick,
          clanTag: opts.clanTag ?? null,
          // ТОЛЬКО примеряемый скин: без сетевой косметики (флаг/паттерн
          // магазина), чтобы старт не ждал API и ничего лишнего не надевалось.
          cosmetics: { customSkin: opts.skin },
        },
      ],
      config: {
        gameMap: SKIN_DEMO_CONFIG.gameMap,
        gameMapSize: GameMapSize.Normal,
        gameType: GameType.Singleplayer,
        gameMode: GameMode.FFA,
        difficulty: SKIN_DEMO_CONFIG.difficulty,
        bots: SKIN_DEMO_CONFIG.bots,
        nations: "default",
        infiniteGold: SKIN_DEMO_CONFIG.infiniteGold,
        infiniteTroops: SKIN_DEMO_CONFIG.infiniteTroops,
        instantBuild: SKIN_DEMO_CONFIG.instantBuild,
        spawnImmunityDuration: SKIN_DEMO_CONFIG.spawnImmunityTicks,
        randomSpawn: false,
        donateGold: false,
        donateTroops: false,
        disabledUnits: [],
        maxTimerValue: undefined,
      },
      lobbyCreatedAt: Date.now(),
    },
    source: "skin-demo",
  };

  target.dispatchEvent(
    new CustomEvent("join-lobby", { detail, bubbles: true, composed: true }),
  );
}
