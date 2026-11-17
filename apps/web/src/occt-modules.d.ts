// occt-import-js 沒有型別宣告；Model3D.tsx 在使用處轉成需要的型別。wasm 以 ?url 取得打包後的網址。
declare module "occt-import-js";
declare module "occt-import-js/dist/occt-import-js.wasm?url" {
  const url: string;
  export default url;
}
