// MCP Prompts（讓所有支援 MCP 的客戶端都能直接使用 SuperGrid 工作流）。

export interface PromptDef {
  name: string;
  title: string;
  description: string;
  arguments: { name: string; description: string; required?: boolean }[];
  render(args: Record<string, string>): { description: string; messages: { role: "user"; content: { type: "text"; text: string } }[] };
}

export const PROMPTS: PromptDef[] = [
  {
    name: "today",
    title: "今日待辦與簡報",
    description: "整理今天的待辦任務、逾期與即將到期項目、今明日程、收件匣未讀通知與待核准項目（唯讀）。",
    arguments: [],
    render: () => ({
      description: "今日待辦與簡報",
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              "請幫我整理今天在 SuperGrid 的工作簡報（只讀，不要修改任何資料）：",
              "1. 呼叫 `my_agenda` 取得我的待辦任務、即將到期任務與今明日程。",
              "2. 呼叫 `list_notifications`（filter: \"unread\"）查看收件匣未讀通知。",
              "3. 依「逾期／今日到期／進行中／日程／未讀與待核准」分類整理成清楚的重點清單，附上任務連結。",
            ].join("\n"),
          },
        },
      ],
    }),
  },
  {
    name: "project_briefing",
    title: "專案全方位簡報",
    description: "彙整指定專案的進度、里程碑、GitHub PR、CI/ERC/DRC 狀態與近期動態。",
    arguments: [{ name: "projectName", description: "專案名稱（或關鍵字）", required: true }],
    render: (args) => ({
      description: `專案「${args.projectName ?? ""}」簡報`,
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `請幫我整理專案「${args.projectName ?? ""}」的目前狀態簡報（只讀）：`,
              "1. 先用 `list_projects` 找到對應的 projectId，再呼叫 `get_project_details` 取得分頁進度、repos 與最新近況。",
              "2. 呼叫 `list_project_milestones`、`list_project_activity` 查看里程碑與近期動態。",
              "3. 若專案有綁定 repo，呼叫 `list_repo_pulls`、`get_repo_ci` 檢查未合併 PR 與 CI/ERC/DRC 結果。",
              "4. 綜合整理：整體健康度、卡住或逾期的項目、PR/CI 風險與建議下一步。",
            ].join("\n"),
          },
        },
      ],
    }),
  },
  {
    name: "meeting_notes",
    title: "會議紀錄寫入知識庫",
    description: "將會議紀錄整理成結構化 Markdown 並寫入指定專案的知識庫頁面。",
    arguments: [
      { name: "projectName", description: "目標專案名稱（或「團隊空間」）", required: true },
      { name: "title", description: "頁面標題", required: true },
      { name: "notes", description: "原始會議紀錄或筆記內容", required: true },
    ],
    render: (args) => ({
      description: `整理會議紀錄「${args.title ?? ""}」`,
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `請將以下會議紀錄整理為結構化 Markdown（包含：摘要、決議事項、待辦行動），並寫入「${args.projectName ?? ""}」的知識庫（標題：${args.title ?? ""}）：`,
              "1. 先用 `list_kb_spaces` 與 `list_kb_pages` 確認目標空間與是否已有同名頁面（若是團隊空間，須放在部門頁底下）。",
              "2. 若頁面已存在則先 `read_kb_page` 確認後用 `append_kb_page`；若不存在則用 `create_kb_page` 建立。",
              "3. 完成後提供頁面連結，並詢問是否需要把待辦行動拆成任務。",
              "",
              "原始內容：",
              args.notes ?? "",
            ].join("\n"),
          },
        },
      ],
    }),
  },
  {
    name: "tasks_from_text",
    title: "從文字拆解任務",
    description: "從討論紀錄或需求文字拆解出任務草稿，先給使用者確認再建立。",
    arguments: [
      { name: "projectName", description: "目標專案名稱", required: true },
      { name: "text", description: "討論紀錄或需求文字", required: true },
    ],
    render: (args) => ({
      description: `從文字拆解「${args.projectName ?? ""}」任務`,
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `請分析以下內容，為專案「${args.projectName ?? ""}」拆解出清楚可執行的任務：`,
              "1. 先用 `list_projects` 與 `list_members` 確認專案 id 與成員名單，再用 `list_tasks` 檢查是否已有重複任務。",
              "2. 列出建議建立的任務草稿（標題、內文、優先度、建議負責人、到期日），**先請我確認後再呼叫 `create_task`**。",
              "",
              "討論／需求內容：",
              args.text ?? "",
            ].join("\n"),
          },
        },
      ],
    }),
  },
  {
    name: "bom_review",
    title: "BOM 與元件庫核對",
    description: "查詢知識庫 BOM／零件資料庫，並對照 KiCad 元件庫檢查封裝、數值與資料手冊。",
    arguments: [{ name: "databaseTitle", description: "知識庫資料庫名稱或關鍵字", required: false }],
    render: (args) => ({
      description: "BOM 與 KiCad 元件庫核對",
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `請幫我核對知識庫資料庫${args.databaseTitle ? `「${args.databaseTitle}」` : ""}與 KiCad 元件庫（只讀）：`,
              "1. 用 `list_databases`、`get_database` 與 `query_database` 讀取零件或 BOM 資料表。",
              "2. 用 `list_projects` 找出 `kind: \"kicad_library\"` 的元件庫專案，使用 `list_kicad_components` / `get_kicad_component` 核對元件名稱、封裝（Footprint）與 datasheet。",
              "3. 列出遺漏封裝、規格不一致或元件庫尚未收錄的項目。",
            ].join("\n"),
          },
        },
      ],
    }),
  },
];

export const PROMPT_MAP = new Map(PROMPTS.map((p) => [p.name, p]));
