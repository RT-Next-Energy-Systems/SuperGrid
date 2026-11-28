// 登入的裝置的所在地（AUTH-8）。來源是 Cloudflare 加在請求上的標頭：
// CF-IPCountry（預設就有）與 CF-IPCity（要在 Cloudflare 開「Add visitor location headers」管理式轉換）。
// 不使用第三方 IP 查詢服務：不把成員的 IP 送出去，也不需要 GeoIP 資料庫。
export interface Geo {
  country: string | null;
  city: string | null;
}

/** 讀取請求標頭裡的所在地；沒有（不是經過 Cloudflare、或標頭沒開）回傳 null。 */
export function readGeo(headers: Headers): Geo | null {
  const raw = headers.get("cf-ipcountry")?.trim().toUpperCase() ?? "";
  // XX = 未知、T1 = Tor。
  const country = /^[A-Z]{2}$/.test(raw) && raw !== "XX" && raw !== "T1" ? raw : null;
  const rawCity = headers.get("cf-ipcity")?.trim() || null;
  let city: string | null = rawCity;
  if (rawCity) {
    try {
      city = decodeURIComponent(rawCity);
    } catch {
      city = rawCity;
    }
  }
  return country || city ? { country, city } : null;
}

export function parseGeo(json: string | null): Geo | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Geo;
    return v && (v.country || v.city) ? { country: v.country ?? null, city: v.city ?? null } : null;
  } catch {
    return null;
  }
}

const CITY_ZH: Record<string, string> = {
  taipei: "台北",
  "new taipei": "新北",
  "new taipei city": "新北",
  taoyuan: "桃園",
  "taoyuan city": "桃園",
  taichung: "台中",
  tainan: "台南",
  kaohsiung: "高雄",
  hsinchu: "新竹",
  keelung: "基隆",
  chiayi: "嘉義",
  changhua: "彰化",
  hualien: "花蓮",
  taitung: "台東",
  yilan: "宜蘭",
  pingtung: "屏東",
  miaoli: "苗栗",
  nantou: "南投",
  yunlin: "雲林",
  tokyo: "東京",
  osaka: "大阪",
  seoul: "首爾",
  "hong kong": "香港",
  singapore: "新加坡",
  "los angeles": "洛杉磯",
  "san francisco": "舊金山",
  "new york": "紐約",
  london: "倫敦",
  sydney: "雪梨",
  beijing: "北京",
  shanghai: "上海",
};

let names: Intl.DisplayNames | null = null;
function countryName(code: string) {
  if (code === "TW") return "臺灣";
  try {
    names ??= new Intl.DisplayNames(["zh-TW"], { type: "region" });
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** 內網或本機位址：不可能查出所在地。 */
export function isPrivateIp(ip: string | null | undefined): boolean {
  if (!ip) return false;
  const v = ip.trim().toLowerCase();
  if (v === "::1" || v.startsWith("fe80:") || v.startsWith("fc") || v.startsWith("fd")) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(v);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}

/** 顯示用的所在地，例如「臺灣 台北」。內網顯示「內網」；查不到所在地回傳 null（由介面退回顯示 IP）。 */
export function describeLocation(geo: Geo | null, ip: string | null): string | null {
  if (geo) {
    const country = geo.country ? countryName(geo.country) : null;
    const city = geo.city ? (CITY_ZH[geo.city.toLowerCase()] ?? geo.city) : null;
    return [country, city].filter(Boolean).join(" ") || null;
  }
  return isPrivateIp(ip) ? "內網" : null;
}
