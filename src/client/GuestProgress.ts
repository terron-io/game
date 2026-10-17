// terron 08.10: СКОЛЬКО ГОСТЬ НАИГРАЛ В ЭТОМ БРАУЗЕРЕ.
//
// Повод: 791 гость за неделю сыграл 5+ матчей, 200 — 20+, а аккаунт завели 25 %
// игроков. Гость не знает, что его матчи живут только в этом браузере и что
// при входе они переедут в аккаунт (с ачивками и наградами за них —
// platform-api/src/guestProgress.ts). Числа отсюда рисуют подпись под «войти»
// в шапке и блок «Прогресс не сохранён» на экране итогов.
//
// На площадках подсказки нет вовсе: там вход автоматический или по их окну,
// а уговаривать «зарегистрируйся» внутри чужого каталога незачем.
import { getGuestProgress } from "./Api";
import { getAnonPersistentIDs, isLoggedIn } from "./Auth";
import { Host } from "./PlatformHost";

export interface GuestProgress {
  games: number;
  wins: number;
}

export const GUEST_PROGRESS_EVENT = "terron-guest-progress";
/** С какого числа матчей уговариваем завести аккаунт. */
export const GUEST_NUDGE_MIN_GAMES = 3;

let cached: GuestProgress | null = null;
let inflight: Promise<GuestProgress | null> | null = null;

/** Последнее известное (без похода в сеть). */
export function guestProgressNow(): GuestProgress | null {
  return cached;
}

/** Пора ли уговаривать: гость наиграл достаточно. Чистая — под тест. */
export function shouldNudgeGuest(p: GuestProgress | null): boolean {
  return p !== null && p.games >= GUEST_NUDGE_MIN_GAMES;
}

/**
 * Спросить сервер. `force` — после матча (счётчик вырос); иначе раз за загрузку.
 * Вошедшему и на площадке — null без запроса.
 */
export async function loadGuestProgress(
  force = false,
): Promise<GuestProgress | null> {
  if (Host.isPlatform()) return null;
  if (!force && cached) return cached;
  if (inflight) return inflight;
  inflight = (async () => {
    if (await isLoggedIn().catch(() => true)) {
      cached = null;
      return null;
    }
    const p = await getGuestProgress(getAnonPersistentIDs());
    if (p) {
      cached = p;
      window.dispatchEvent(new CustomEvent(GUEST_PROGRESS_EVENT));
    }
    return p;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}
