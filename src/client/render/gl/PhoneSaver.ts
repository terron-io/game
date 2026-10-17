/**
 * terron 07.10: ЭКСПЕРИМЕНТ «ОБЛЕГЧЁННАЯ ГРАФИКА НА ТЕЛЕФОНЕ» — только там, где
 * телефоны реально умирают (решение владельца: «только на больших картах и/или
 * на очень слабых видяхах»; срок теста — 2 дня, итог — в «тз карты»).
 *
 * Отбор по client_health за 7 дней (смерти вкладки в матче на долю сыгранных):
 *  • размер карты: <1.5 Мпикс 20 %, 1.5–3 — 26 %, 3–6 — 29 %, 6+ — 33 %;
 *    у iOS большие карты 36.5 % против 27.8 % на малых, у Android разницы нет;
 *  • видеокарты: Mali-G76 61 %, Adreno 618 47 %, Mali-G52 29 %, Mali-G57 26 %
 *    (для сравнения Adreno 840 — 13 %).
 *
 * Что включает: без освещения и блума (те же капы, что «Лёгкая графика») и
 * бэкбуфер тач-устройства не выше 1.5 DPR (вместо 2). Только тач — десктоп
 * эксперимент не трогает. Плечо («big» / «gpu» / «both») едет в телеметрию:
 * perf_summary.ps и надгробие tab_died (r_ps).
 */

/** Порог «большой карты», миллионы пикселей (ширина × высота). */
export const PHONE_SAVER_BIG_MAP_MPX = 3;

/** Видеокарты с самой высокой смертностью вкладки в матче. */
export const PHONE_SAVER_WEAK_GPU_RE = /mali-g(52|57|76)\b|adreno[^0-9]*618\b/i;

/** Бэкбуфер тача в эксперименте (обычный потолок — 2). */
export const PHONE_SAVER_DPR_CAP = 1.5;

/**
 * terron 14.10: iOS-АПКА — ОТДЕЛЬНОЕ ПЛЕЧО. За 5 дней на одну доигранную партию
 * в iOS-апке приходилось 0.52 смерти страницы на малых картах и 0.82 на больших
 * (и это при облегчённой графике на больших): WKWebView выгружает страницу по
 * памяти посреди матча, 93 % — перезапуск в течение минуты. У Android-апки при
 * том же числе партий смертей вдвое меньше. Поэтому в iOS-апке облегчение
 * включено ВСЕГДА, а на больших картах бэкбуфер режется до 1.0.
 */
export const PHONE_SAVER_IOS_BIG_DPR_CAP = 1.0;

export type PhoneSaverArm = "big" | "gpu" | "both" | "ios" | "ios-big";

/** Потолок DPR бэкбуфера для плеча (обычный тач без плеча — 2). */
export function phoneSaverDprCap(arm: PhoneSaverArm): number {
  return arm === "ios-big" ? PHONE_SAVER_IOS_BIG_DPR_CAP : PHONE_SAVER_DPR_CAP;
}

export function phoneSaverArm(input: {
  coarse: boolean;
  mapWidth: number;
  mapHeight: number;
  gpu: string;
  /** Страница открыта внутри нашей iOS-апки (Capacitor). */
  iosApp?: boolean;
}): PhoneSaverArm | null {
  if (!input.coarse) return null;
  const mpx = (input.mapWidth * input.mapHeight) / 1_000_000;
  const big = mpx >= PHONE_SAVER_BIG_MAP_MPX;
  if (input.iosApp) return big ? "ios-big" : "ios";
  const weak = PHONE_SAVER_WEAK_GPU_RE.test(input.gpu);
  if (big && weak) return "both";
  if (big) return "big";
  if (weak) return "gpu";
  return null;
}
