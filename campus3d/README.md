# 臺北市立大學 3D 校園（博愛／天母）

Three.js 場景，依真實座標等比例重建兩個校區與周邊街區。

## 執行

```sh
npm install
npx vite            # 開發：http://localhost:5173/#boai-aerial
npx vite build      # 產出 dist/
python tools/make_artifact.py   # 把 dist/index.html 轉成 artifact 頁面 + 檔案清單
```

網址 hash 可直接跳到視角，例如 `#boai-gate`、`#boai-library`、`#tianmu-north`、`#tianmu-aerial`。

## 資料管線

| 步驟 | 指令 | 產出 |
|---|---|---|
| 下載 OSM | `python tools/fetch_osm.py` | `tools/osm_raw/*.json` |
| 轉成公尺座標 | `python tools/build_data.py` | `public/data/{boai,tianmu}.json` |
| 下載材質 | `python tools/fetch_textures.py` | `public/tex/*`（Poly Haven CC0） |
| 天空 HDR 轉 PNG | `python tools/hdr_to_rgbe_png.py tools/cache/sky_1k.hdr public/tex/sky_rgbe.png` | RGBE PNG |
| 光達高度與地形 | 下載內政部「分幅_臺北市20MDSM(2025)」「分幅_臺北市20MDEM(2025)」zip 到 `tools/cache/elev/`，執行 `python tools/elevation.py` | `tools/cache/elev_*.json` |
| 街道設施 | 下載 data.taipei「臺北市人行道固定設施物」樹穴／桿類／停車類／其他設施（點、面）到 `tools/cache/sidewalk/`，執行 `python tools/sidewalk.py` | `tools/cache/furniture_*.json` |
| 校內樹木 | `python tools/canopy.py boai` | 從國土測繪中心正射影像找出樹冠，每棵樹一個點 → `tools/canopy_boai.json` |
| 合併 | 再跑一次 `python tools/build_data.py` | 高度、地形、設施寫入 `public/data/*.json` |

`tools/overrides.json` 記錄 OSM 缺的樓層數與外觀，每個值都附來源（OSM、學校資料或街景目測）。`outline` 用來取代 OSM 畫得不準的建築外框（圖書館、公誠樓、中正堂，依國土測繪中心臺灣通用電子地圖描出）。

## 真實與推估

- **實測**：
  - 建物輪廓、道路、操場、球場、校園邊界：OpenStreetMap。
  - 建物高度：內政部 20 m DSM − DEM（空載光達 2021–2022）。足夠大的建物都改用實測值；校內 博愛 9 棟、天母 5 棟。
  - 地形：同一套 DEM，重取樣成 10 m 網格；天母校區東北側有約 37 m 的爬升。
  - 行道樹（每個樹穴一棵）、路燈、號誌、交通標誌、公車站牌與候車亭、消防栓、電桿、車阻、郵筒、停車計時器、座椅、機車停車區：臺北市政府工務局「臺北市人行道固定設施物」測量位置。
- **推估**：
  - 光達解析度不夠的小建物：用 OSM 樓層數，再不行用類型預設高度。點建築可看每棟的來源。
  - 道路寬度：OSM 沒有任何寬度標註，用車道數 × 假設車道寬（3.0–3.4 m）；沒有車道數就用道路等級預設值。
  - 立面材質與顏色：參考街景人工判讀。
  - 路邊停放的汽機車（交通物件本來就會變動）。
  - 博愛西、南側圍牆內的樹帶。
- 沒有使用任何 Google 街景或衛星影像的像素。

## 天母訪客臨停登記（visitor.html）

課程原型，不是學校正式系統；資料只存在瀏覽器的 localStorage。

```sh
npx vite                                   # http://localhost:5173/visitor.html
npm test                                   # 表單規則與路線幾何（node --test）
npx vite build
python tools/make_artifact.py visitor      # dist/artifact_visitor.html + dist/artifact_visitor_files.json
```

發布：https://claude.ai/artifact/EVkRJUCceSnjAeckcn6dkX（`root=dist`，files 用 `artifact_visitor_files.json`）。

- 表單欄位只取官方「臨時停車申請表」（115.04.24 版）貴賓名單：車號、姓名、手機、進入校區起迄時間。審核階段照官方簽核：主辦單位承辦人 → 單位主管 → 事務組車牌系統建檔。訪客自行登記是本專案的設計提案；審核按鈕是展示用的模擬。
- 入口：學校「天母校區交通路線及位置圖」寫「請從忠誠路2段207巷進入」；Google 街景（2025 年 3 月）可見進、出兩車道與柵欄。柵欄、島、崗亭位置依街景目測，LED 顯示幕是示意。
- 路線（`src/visitor/route.js`）：忠誠路二段東側車道往北 → 207 巷口右轉（OSM 有號誌）→ 207 巷 → 停車場車道 → 柵欄 → 西側車道旁一格。只做從南邊來的路線；北邊來能否左轉進 207 巷沒有查證。
- 停車格（`src/parking.js`）：OSM 只有車道（parking_aisle），格線依車道兩側等距排出，是示意。
- 3D 預覽（`src/visitor/preview.js`）只在按「預覽到校路線」時才載入；`src/world.js` 的選項（roadWidths、stallsFollowAisles、keepFree、skipGateNear）只有訪客頁會開，校園檢視頁輸出不變。
- `preview-dev.html`：單獨測 3D 預覽的開發頁。
- `tools/visitor_e2e.mjs`：用 headless Edge（DevTools protocol，不需額外套件）跑整個流程：錯誤提示、送出、審核進度、柵欄不開／開、停妥、手機寬度、深色模式、console 錯誤。用法寫在檔頭。

## 程式結構

- `src/buildings.js` + `src/styles.js`：逐窗建模的立面產生器（窗洞、窗框、窗台、冷氣機、陽台、壁柱、百葉、屋頂水塔與樓梯間）。
- `src/ground.js`：道路、路緣、標線、斑馬線、操場跑道線、球場畫線。
- `src/vegetation.js`：程序化樹木（分枝樹幹 + 葉叢卡片），instancing。
- `src/props.js`、`src/streetdetail.js`、`src/landmarks.js`：車輛、機車、路燈、號誌、路名牌、機車停等區、天母棒球場、南門、雷達塔。

## 授權與致謝

© OpenStreetMap contributors（ODbL）・Poly Haven（CC0）・內政部數值地形模型、臺北市人行道固定設施物（政府資料開放授權條款第 1 版）
