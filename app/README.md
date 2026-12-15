# 臺北市立大學臨時停車申請（課程作品）

申請端與審核端的靜態網站。**不是學校的官方系統**：沒有伺服器，申請紀錄只存在開啟網站的那個瀏覽器（localStorage），登入為展示用，任何帳號密碼都能通過。

## 頁面

| 檔案 | 用途 |
|---|---|
| `apply.html` | 入口頁，開車申請：沿博愛校區車道前進，邊走邊填（可切夜間、車色、音效） |
| `form.html` | 快速表單：同樣的欄位排成一頁；`form.html?edit=<編號>` 修改被退回的申請後重送 |
| `status.html` | 我的申請：簽核進度、退回原因、修改後重送、撤回 |
| `review.html` | 審核端：單位主管核章、事務組車牌建檔的辦公桌；事務組可在「管理車位」調整各校區的臨時車位數並查看每天剩幾格；桌後風景可在右下角切換校園（預設）／峇里島／馬爾地夫 |

## 執行

不需要建置。直接用瀏覽器開 `apply.html`（`index.html` 只是轉到這一頁），或在這個資料夾起一個靜態伺服器：

```sh
npx serve .        # 或 python -m http.server
```

申請端和審核端要在**同一個瀏覽器**裡切換（可以開兩個分頁，會即時同步）。

## 程式結構

- `assets/core.js`：所有頁面共用。工作天與國定假日、欄位規則、申請紀錄（送出／核章／退回／重送／撤回）、登入狀態、選單與簽核進度的 HTML。
- `assets/site.css`：共用樣式。各頁自己的樣式與程式在 `assets/<頁名>.css|js`。
- `data/boai-data.js`：博愛校區地圖資料，由 `tools/extract_boai.py` 從 `../campus3d` 產生。
- 夜間與音效按鈕的圖示取自 Tabler Icons（MIT 授權），直接寫在 `assets/apply.js`。
- `assets/fonts/noto-serif-tc-700.woff2`：標題用的思源宋體（Noto Serif TC，SIL OFL 授權），只含本站文字用到的字。標題加了新字之後要用 `tools/make_font.py` 重新產生，否則新字會退回系統字體。
- `assets/img/utaipei-emblem.png`：臺北市立大學校徽，取自學校網站，版權屬學校所有；這裡只作為課程作品使用。

申請的狀態：`stage` 1 等單位主管、2 等事務組、3 完成；`returned` 有值表示被退回、`withdrawn` 有值表示已撤回；`log` 是完整的簽核紀錄。

車位：各校區的臨時車位數存在同一份 localStorage（`capacity`），預設值寫在 `assets/core.js` 的 `DEFAULT_SPOTS`（暫定數字，非學校實際車位數）。完成建檔的申請，每輛車在活動的每一天佔一格；審核中的不佔位，只另外列出。`store.spots(校區, 日期)` 回傳總數、已用、審核中與剩餘；審核時的自動檢查會標出車位不足的申請，但和其他檢查一樣只是提醒，不會擋下核章。

每年要更新一次 `assets/core.js` 裡的 `HOLIDAYS`（目前有 2026、2027 年）。

## 測試

```sh
node --test tools/core.test.mjs    # 規則與紀錄的單元測試
node tools/site-e2e.mjs            # 快速表單、我的申請，以及一筆申請在申請端與審核端之間來回
node tools/apply-e2e.mjs           # 開車申請
node tools/review-e2e.mjs          # 審核端
```

後三個用無頭 Edge 實際操作頁面（路徑可用環境變數 `EDGE_PATH` 指定），截圖寫到 `shots/`。
