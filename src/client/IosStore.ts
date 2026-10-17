// terron 14.10: ПОКУПКИ APP STORE в iOS-апке (по образцу Google Play в AndroidApp).
//
// Нативная часть — TerronStorePlugin в ios/App/App/MainViewController.swift
// (StoreKit 2). Апка показывает окно Apple и отдаёт подписанную транзакцию; деньги
// зачисляет СЕРВЕР (POST /ios/purchase/claim проверяет подпись Apple и метку
// аккаунта), после ответа транзакция завершается (finish). Не дошёл ответ —
// транзакция остаётся незавершённой и добирается при следующем открытии витрины.
import { getApiBase } from "./Api";
import { getAuthHeader } from "./Auth";
import { payHostHeaders } from "./PayGate";
import { platformAuthHeaders } from "./PlatformContext";

export interface StoreProduct {
  id: string;
  price: string;
  amount: number;
  currency: string;
}

interface TerronStore {
  products(o: { ids: string[] }): Promise<{ products: StoreProduct[] }>;
  purchase(o: { id: string; accountToken: string }): Promise<{
    status: "ok" | "canceled" | "pending" | "error";
    jws?: string;
    transactionId?: string;
    error?: string;
  }>;
  finish(o: { transactionId: string }): Promise<{ finished: boolean }>;
  unfinished(): Promise<{ items: { jws: string; transactionId: string; productId: string }[] }>;
  storefront(): Promise<{ country?: string }>;
}

function plugin(): TerronStore | null {
  try {
    return (
      (window as unknown as { Capacitor?: { Plugins?: { TerronStore?: TerronStore } } })
        .Capacitor?.Plugins?.TerronStore ?? null
    );
  } catch {
    return null;
  }
}

/** Есть ли в апке покупки App Store (iOS-сборка с плагином). */
export function iosStoreAvailable(): boolean {
  return plugin() !== null;
}

export async function storeProducts(ids: string[]): Promise<StoreProduct[]> {
  const p = plugin();
  if (!p) return [];
  try {
    return (await p.products({ ids })).products ?? [];
  } catch {
    return [];
  }
}

export interface StoreClaim {
  credited: boolean;
  pts: number;
  sku: string;
  refused?: string;
  /** Песочница/TestFlight: сервер проверил покупку, но алмазы не начисляет. */
  test?: boolean;
}

async function claim(
  jws: string,
): Promise<{ ok: boolean; credited: boolean; refused?: string; test?: boolean }> {
  try {
    const r = await fetch(getApiBase() + "/ios/purchase/claim", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: await getAuthHeader(),
        ...payHostHeaders(),
        ...platformAuthHeaders(),
      },
      credentials: "include",
      body: JSON.stringify({ jws }),
    });
    const j = (await r.json().catch(() => ({}))) as {
      credited?: boolean;
      error?: string;
      test?: boolean;
    };
    // Сервер ответил по существу (в т.ч. «уже зачислено») — транзакцию можно завершать.
    return { ok: r.ok, credited: !!j.credited, refused: r.ok ? undefined : j.error, test: !!j.test };
  } catch {
    return { ok: false, credited: false, refused: "network" };
  }
}

async function claimAndFinish(
  p: TerronStore,
  jws: string,
  transactionId: string,
  sku: string,
  pts: number,
): Promise<StoreClaim> {
  const c = await claim(jws);
  // Завершаем только когда сервер ответил 2xx: иначе транзакция доберётся позже.
  if (c.ok) await p.finish({ transactionId }).catch(() => undefined);
  return { credited: c.credited, pts, sku, refused: c.refused, test: c.test };
}

export type StoreBuyResult =
  | { status: "done"; claims: StoreClaim[] }
  | { status: "canceled" | "pending" | "error"; error?: string };

/** Окно Apple → сервер проверяет и начисляет → завершение транзакции. */
export async function storeBuy(
  sku: string,
  pts: number,
  accountToken: string,
): Promise<StoreBuyResult> {
  const p = plugin();
  if (!p) return { status: "error", error: "no plugin" };
  const r = await p.purchase({ id: sku, accountToken }).catch((e) => ({
    status: "error" as const,
    error: String(e),
  }));
  if (r.status !== "ok" || !("jws" in r) || !r.jws || !r.transactionId) {
    return { status: r.status === "ok" ? "error" : r.status, error: "error" in r ? r.error : undefined };
  }
  return { status: "done", claims: [await claimAndFinish(p, r.jws, r.transactionId, sku, pts)] };
}

/** Добор: оплаченные, но не завершённые транзакции (оборвалась связь и т. п.). */
export async function recoverStorePurchases(
  ptsOf: (sku: string) => number,
): Promise<StoreClaim[]> {
  const p = plugin();
  if (!p) return [];
  try {
    const { items } = await p.unfinished();
    const out: StoreClaim[] = [];
    for (const it of items ?? []) {
      out.push(await claimAndFinish(p, it.jws, it.transactionId, it.productId, ptsOf(it.productId)));
    }
    return out;
  } catch {
    return [];
  }
}
