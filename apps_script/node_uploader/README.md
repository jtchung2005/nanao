# 節點上傳工具

在資料試算表裡加一個「節點工具 → 上傳資料找節點」選單。上傳文章、訪談稿、PDF、Word 或 Excel 後：

1. AI 會讀資料，列出其中的節點（人物、部落、組織、事件、物件…）和節點之間的關係。
2. 每個節點會和 `nodes_ALL` 比對，標出「已存在」「可能重複」「新節點」，並列出表上最相似的 3 個節點。
3. 你可以修改名稱、分類、說明，或把某一筆改成「用既有節點」（關係會跟著改成既有的名稱）。
4. 按「確認寫入」後，新節點寫進節點表、新關係寫進關係表。已經存在的節點和關係會自動略過，不會重複。

網站每天早上 6 點左右自動更新，也可以到 [Actions](https://github.com/jtchung2005/nanao/actions/workflows/deploy.yml) 按 Run workflow 立刻更新。

## 安裝（只要做一次）

1. 打開資料試算表，選 **擴充功能 → Apps Script**。
2. 把 `Code.gs` 的內容整個貼進編輯器裡的 `Code.gs`（取代原本的內容）。
3. 左側「檔案」旁按 **＋ → HTML**，檔名輸入 `Index`，把 `Index.html` 的內容貼進去。
4. 申請免費的 Gemini 金鑰：到 [Google AI Studio](https://aistudio.google.com/apikey) 用 Google 帳號登入，按 **Create API key**，複製金鑰。
5. 回到 Apps Script，左側齒輪 **專案設定 → 指令碼屬性 → 新增指令碼屬性**：
   - 屬性 `GEMINI_API_KEY`，值貼上剛才的金鑰。
6. 存檔，回到試算表重新整理。上方會出現 **節點工具** 選單，第一次使用會要求授權，按允許即可。

## 設定（指令碼屬性，都是選填）

| 屬性 | 說明 |
|---|---|
| `GEMINI_API_KEY` | Google AI Studio 金鑰，有免費額度 |
| `ANTHROPIC_API_KEY` | Claude API 金鑰（付費）。只設這把就會改用 Claude |
| `AI_PROVIDER` | `gemini` 或 `claude`，兩把金鑰都有時指定要用哪個（預設 Gemini） |
| `GEMINI_MODEL` | 預設 `gemini-flash-latest` |
| `CLAUDE_MODEL` | 預設 `claude-opus-5-5` |
| `NODES_SHEET` / `LINKS_SHEET` | 比對用的節點表、關係表，預設 `nodes_ALL`、`link_ALL` |
| `SPREADSHEET_ID` | 只有部署成獨立網頁應用程式時才需要 |

## 注意

- **免費版 Gemini 的資料使用**：Google 可能用免費版的輸入與輸出改進產品，也可能有人工審閱。不方便外流的訪談稿請改用 Claude 或付費版。
- **免費額度**：超過每分鐘或每日上限時會顯示「免費額度暫時用完」，等一下再試即可。
- **寫入位置**：寫入前可以選要寫到哪一個 `nodes_*`、`link_*` 工作表。如果選到的工作表是用公式（例如 QUERY）彙整其他表的，工具會擋下來並提示，請改選原始資料表。
- **長資料**：一次上傳太長的資料，AI 回覆可能被截斷，會提示你分段上傳。
- **Excel 直接匯入**：上傳的表格如果有 `id`（或「名稱」「節點」）欄位，會預設直接當節點表匯入，不經過 AI，一樣會做重複比對。
