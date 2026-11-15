// 字數統計（KB-46）：中日韓文字一字算一個，英文與數字以單字計。
const CJK = /[぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]/g;
const WORD = /[A-Za-z0-9À-ɏ]+(?:['’-][A-Za-z0-9À-ɏ]+)*/g;

export function countWords(text: string): number {
  const cjk = text.match(CJK)?.length ?? 0;
  // 小數點在數字之間（3.3V）不拆開。
  const latin = text.replace(CJK, " ").replace(/(\d)\.(\d)/g, "$1$2").match(WORD)?.length ?? 0;
  return cjk + latin;
}
