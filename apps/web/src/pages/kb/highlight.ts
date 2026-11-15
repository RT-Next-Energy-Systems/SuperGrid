// 程式碼區塊的語法高亮（KB-41）：lowlight 只註冊 CODE_LANGUAGES 的子集，不用 `common`／`all`（體積）。
// 這個模組屬於知識庫編輯器的 chunk，不在首頁的 JS 裡。
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import css from "highlight.js/lib/languages/css";
import go from "highlight.js/lib/languages/go";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import verilog from "highlight.js/lib/languages/verilog";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { createLowlight } from "lowlight";

export const lowlight = createLowlight();
lowlight.register({ bash, c, cpp, css, go, java, javascript, json, markdown, python, rust, sql, typescript, verilog, xml, yaml });
// 別名：html 與 xml 同一份文法，與 CODE_LANGUAGES 的名稱一致。
lowlight.registerAlias({ xml: ["html"], bash: ["sh", "shell"], javascript: ["js"], typescript: ["ts"], python: ["py"], cpp: ["c++"], yaml: ["yml"] });

/** 編輯器用：沒有指定語言（純文字）或語言不在清單時不自動猜語言，也不上色。 */
export const editorLowlight = { ...lowlight, highlightAuto: () => ({ type: "root" as const, children: [] }) } as typeof lowlight;
