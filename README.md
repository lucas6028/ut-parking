# 臺北市立大學臨時停車申請

課程作品，**不是學校的官方系統**。

把學校的紙本「臨時停車申請表」（115.04.24 版）做成網站：申請人沿著博愛校區的車道把車開進去，邊走邊填；單位主管和事務組在一張辦公桌上核章、建檔。博愛、天母兩個校區都能申請，但開車的場景只做了博愛，選天母時車子仍沿博愛的示範路線走。

只有前端，沒有伺服器。申請紀錄存在開啟網站的那個瀏覽器（localStorage），登入是展示用，任何帳號密碼都能通過。

| 申請端：開車申請 | 審核端：辦公桌 |
|---|---|
| ![沿車道前進，停下來的地方填表](docs/apply.jpg) | ![事務組檢查申請表並建檔](docs/review.jpg) |

## 內容

| 資料夾 | 內容 | 說明 |
|---|---|---|
| [`app/`](app/) | 申請端與審核端的網站，本專案的主體。四個頁面：開車申請、快速表單、我的申請、審核端 | [app/README.md](app/README.md) |
| [`campus3d/`](campus3d/) | 依開放資料等比例重建的 3D 校園（博愛、天母），以及天母訪客臨停登記的原型。`app/` 的地圖資料也從這裡產生 | [campus3d/README.md](campus3d/README.md) |
| [`assets/`](assets/) | 學校的官方申請表（.doc），欄位與簽核流程的依據 | |

![博愛校區的 3D 場景](campus3d/shots/boai_aerial.jpg)

## 功能

申請端：

- 開車申請：登入、選校區、填單位與貴賓車號、確認送出，每一步對應車道上的一站；可切夜間、車色、音效。
- 快速表單：同樣的欄位排成一頁，版面照紙本申請表。
- 我的申請：簽核進度（時間軸）、退回原因、修改後重送、撤回。
- 欄位規則照官方表單：活動 2 個工作天前提出（扣掉週末與國定假日）、車號格式、進出時間先後。
- 手機上（寬度 820px 以下）開車申請改成一次一步，地圖留在頂端，用按鈕前進。

審核端：

- 辦公桌上兩疊文件：單位主管核章，事務組車牌建檔；每件申請附自動檢查的結果，可核章、退回（附原因）或稍後處理。
- 桌上的電腦螢幕：用關鍵字、活動日期、狀態查詢任何一筆申請與它的審核紀錄，並匯出、匯入 CSV（Excel 可開）。

細節與程式結構見 [app/README.md](app/README.md)。

## 執行

需要 Node.js（在 v24 上測過）。

申請與審核網站不需要建置，起一個靜態伺服器就能用：

```sh
cd app
npx serve .        # 或 python -m http.server；首頁會轉到 apply.html
```

申請端和審核端要在同一個瀏覽器裡切換，開兩個分頁會即時同步。

3D 校園與訪客登記頁：

```sh
cd campus3d
npm install
npx vite           # http://localhost:5173/#boai-aerial
                   # 訪客登記：http://localhost:5173/visitor.html
```

## 測試

```sh
node --test app/tools/core.test.mjs    # app：欄位規則與申請紀錄
cd campus3d && npm test                # campus3d：訪客表單規則與路線幾何
```

另有用無頭 Edge 實際操作頁面的端對端腳本（`app/tools/*-e2e.mjs`、`campus3d/tools/visitor_e2e.mjs`），用法見各資料夾的說明。`app` 的腳本會把截圖寫到 `app/shots/`（不進版本庫）。

## 兩個資料夾的關係

`app/data/boai-data.js` 是 `app/tools/extract_boai.py` 從 `campus3d/public/data/boai.json` 切出來的 2D 地圖。校園資料重新產生之後（管線見 [campus3d/README.md](campus3d/README.md)，需要 Python 3），要再跑一次這支腳本，申請頁的地圖才會跟著更新。

## 資料來源與授權

- 地圖：© OpenStreetMap contributors（ODbL）
- 建物高度與地形：內政部數值地形模型；街道設施：臺北市人行道固定設施物（政府資料開放授權條款第 1 版）
- 建築外框修正與校內樹木：國土測繪中心臺灣通用電子地圖、正射影像
- 材質與天空：Poly Haven（CC0），清單在 `campus3d/public/tex/credits.json`
- 字體：Noto Serif TC（SIL OFL）；圖示：Tabler Icons（MIT）
- 校徽與官方申請表的版權屬臺北市立大學，這裡只作為課程作品使用
