// terron 06.10: ЧЕРНОВИК редактора скинов (/skins) переживает закрытие окна,
// F5 и демо-матч. Просьба владельца: «делал скин и бросил — данные должны
// сохраниться, чтобы потом открыть и либо купить одной кнопкой, либо сбросить».
//
// Храним в IndexedDB, а не в localStorage: мастер картинки — webp до 4K в виде
// data-URL, это мегабайты, а у localStorage потолок ~5 МБ на весь сайт (там же
// живут dev-skin, настройки и прочее). Своя база, чтобы не трогать версию
// общей «terron» (LocalGameStore).
//
// Черновик один — редактор тоже один. Пишется по каждой правке (с дебаунсом в
// SkinsPage), стирается при «Сбросить», «✕ убрать картинку» и после успешной
// покупки/сохранения.

export interface SkinDraft {
  v: 1;
  raw: string; // чистый мастер (≤4K webp data-URL) — из него редактор всё перепечёт
  skinName: string;
  hd: boolean;
  tilingS: number;
  dimPct: number;
  fB: number;
  fC: number;
  fS: number;
  rot: number;
  flip: boolean;
  editingId: string; // "" — новый скин; иначе правка своего
  imageReplaced: boolean; // для правки: картинку заменили (слать новый мастер)
  // для цены правки (SkinsPage.editPrice, где он есть): скин каталожный / был HD
  editFromCatalog?: boolean;
  editWasHd?: boolean;
  origW: number; // размер исходника до ужатия в мастер (подсказка качества)
  origH: number;
  savedAt: number;
}

const DB_NAME = "terron-skin-draft";
const STORE = "draft";
const KEY = "current";

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (!globalThis.indexedDB) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) {
          req.result.createObjectStore(STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      // приватный режим / заблокированное хранилище — живём без черновика
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function run<T>(
  mode: IDBTransactionMode,
  op: (s: IDBObjectStore) => IDBRequest,
): Promise<T | null> {
  return openDb().then(
    (db) =>
      new Promise<T | null>((resolve) => {
        if (!db) return resolve(null);
        try {
          const req = op(db.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve((req.result as T) ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

export async function loadSkinDraft(): Promise<SkinDraft | null> {
  const d = await run<SkinDraft>("readonly", (s) => s.get(KEY));
  if (!d || d.v !== 1 || typeof d.raw !== "string" || d.raw === "") return null;
  return d;
}

export async function saveSkinDraft(d: SkinDraft): Promise<void> {
  await run("readwrite", (s) => s.put(d, KEY));
}

export async function clearSkinDraft(): Promise<void> {
  await run("readwrite", (s) => s.delete(KEY));
}
