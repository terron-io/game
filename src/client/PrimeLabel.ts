// terron 08.10: подпись «+ Prime на N недель/месяцев» — общая для витрины и
// окна «не хватает алмазов» (TopupOffer.ts). Вынесена из ShopPage.ts: окно
// брало её из витрины динамическим импортом, сборщик унёс витрину в отдельный
// чанк, и замкнутый цикл импортов ронял его на старте («Class extends value
// undefined», дев 08.10).
import { L } from "./Utils";

/**
 * terron 25.08: ПОДАРОЧНЫЙ PRIME В ВИТРИНЕ. Любой донат включает TERRON Prime
 * (лестница по пакетам — platform-api/src/orders.ts), и покупатель обязан это
 * видеть ДО оплаты, а не узнавать постфактум.
 *
 * ⚠️ Подпись собирается здесь, а не берётся из серверного `primeLabel`: тот
 * только по-русски, а витрина двуязычна. Числительные — руками: translateText
 * умеет лишь простую подстановку, ICU-плюралей у нас нет (память
 * icu-plurals-not-supported), а тут винительный падеж («на неделю», «на 2
 * недели», «на 5 недель»).
 */
function ruPlural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function primeGiftLabel(days: number): string {
  if (days <= 0) return "";
  // Ровные месяцы (60/120 дней) показываем месяцами — «на 4 месяца» читается
  // лучше, чем «на 17 недель». Остальное — недели.
  if (days % 30 === 0) {
    const m = days / 30;
    return L(
      `+ Prime на ${m} ${ruPlural(m, "месяц", "месяца", "месяцев")}`,
      `+ Prime for ${m} month${m === 1 ? "" : "s"}`,
    );
  }
  const w = Math.max(1, Math.round(days / 7));
  return L(
    `+ Prime на ${w === 1 ? "" : w + " "}${ruPlural(w, "неделю", "недели", "недель")}`,
    `+ Prime for ${w === 1 ? "a week" : `${w} weeks`}`,
  );
}
