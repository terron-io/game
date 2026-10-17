// terron 07.10: страна аккаунта Google Play в Android-апке — только в памяти.
// Документация Google велит не кэшировать её между запусками (игрок может
// сменить страну Play), поэтому ни localStorage, ни sessionStorage.
// Модуль без зависимостей: его читает PayGate (заголовок X-Terron-Play-Country),
// а пишет AndroidApp — так нет круга импортов PayGate ↔ Api.
let country: string | null = null;

export function playCountry(): string | null {
  return country;
}

export function setPlayCountry(c: string | null): void {
  const v = (c ?? "").trim().toUpperCase();
  country = /^[A-Z]{2}$/.test(v) ? v : null;
}
