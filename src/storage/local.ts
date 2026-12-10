const prefix = "atoms-studio:v1:";
const localChange = "atoms:storage-change";

export function readLocal<T>(key: string): T | undefined {
  let value: string | null;
  try {
    value = localStorage.getItem(prefix + key);
  } catch {
    throw new Error("无法读取浏览器存储，请检查站点存储权限。");
  }
  if (value === null) return;
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new Error("浏览器中的项目数据无法读取。");
  }
}

export function writeLocal<T>(key: string, value: T | undefined) {
  try {
    if (value === undefined) localStorage.removeItem(prefix + key);
    else localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch (error) {
    throw new Error(
      error instanceof DOMException && error.name === "QuotaExceededError"
        ? "浏览器存储空间不足，请删除不再使用的项目后重试。"
        : "无法写入浏览器存储，请检查站点存储权限。",
    );
  }
  window.dispatchEvent(new CustomEvent(localChange, { detail: key }));
}

export function localKeys(start: string) {
  const keys: string[] = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (key?.startsWith(prefix + start)) keys.push(key.slice(prefix.length));
  }
  return keys;
}

export function updateLocal<T, R>(key: string, update: (value: T | undefined) => { value: T | undefined; result: R }): Promise<R> {
  const write = () => {
    const { value, result } = update(readLocal<T>(key));
    writeLocal(key, value);
    return result;
  };
  return navigator.locks ? navigator.locks.request(prefix + key, write) : Promise.resolve().then(write);
}

export function watchLocal(start: string, change: (key: string) => void) {
  function onExternal(event: StorageEvent) {
    if (event.storageArea !== localStorage) return;
    if (event.key === null) change(start);
    else if (event.key.startsWith(prefix + start)) change(event.key.slice(prefix.length));
  }
  function onLocal(event: Event) {
    const key = (event as CustomEvent<string>).detail;
    if (key.startsWith(start)) change(key);
  }
  window.addEventListener("storage", onExternal);
  window.addEventListener(localChange, onLocal);
  return () => {
    window.removeEventListener("storage", onExternal);
    window.removeEventListener(localChange, onLocal);
  };
}

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}
