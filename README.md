# 關東鐵路看板（densha-kanban-tokyo）

模仿日本車站月台「発車標」的網頁：先選**鐵路公司** → **路線** → **車站**，就會依日本時間（JST）顯示每個方向接下來的 4 班車（種別／行先／時分／遅れ），外觀是橘色 LED 字、白色方向看板和藍色方塊。

👉 網頁：https://shinka543.github.io/densha-kanban-tokyo/

網址後面的 `#公司/路線/車站` 可以直接分享，例如
`https://shinka543.github.io/densha-kanban-tokyo/#Seibu/新宿線/下井草`

## 收錄範圍

Mini Tokyo 3D 有公開時刻表的 46 家公司、165 條路線、約 2,500 個車站，包括：
JR東日本、東京メトロ、都営、西武、東武、京王、小田急、東急、京急、京成、相鉄、りんかい線、ゆりかもめ、つくばエクスプレス、横浜市営地下鉄、みなとみらい線、東京モノレール、多摩モノレール、埼玉高速鉄道、東葉高速、北総、芝山，以及關東近郊的其他私鐵（下拉選單「その他」）。
新幹線沒有收錄（資料來源沒有新幹線時刻表）。

## 功能

- 平日／土休日ダイヤ自動切換：內建 2026〜2027 年日本國定假日，12/30〜1/3 當作休日，凌晨 3 點前算前一天的班表（與 Mini Tokyo 3D 相同）。也可以手動切換。
- 每班車的延誤「約N分遅れ」：瀏覽器每 60 秒直接向 Mini Tokyo 3D 取得即時列車資料（支援 CORS）；誤點的車會留在看板上直到預計的開車時間。
- 跑馬燈顯示路線運行情報（遅延、運転見合わせ等）。
- 運行情報合併兩個來源：Mini Tokyo 3D（瀏覽器直接取得）＋ Yahoo!路線情報（關東）。Yahoo 無法從瀏覽器取得（CORS），所以由 GitHub Actions 每 5 分鐘抓取並存進 `status.json` 的 `yahoo` 欄位；瀏覽器每 60 秒讀取並依路線合併（同內容只顯示一次、內容不同則兩者都顯示，任一邊獨有的情報不會被丟掉）。Yahoo 失敗不影響 Mini Tokyo 部分。
- Mini Tokyo 直接取得失敗時，改用 `status` 分支 `status.json` 內的備援資料。

## 資料來源與授權

| 資料 | 來源 | 授權／條件 |
|---|---|---|
| 時刻表、車站名、路線、種別 | [Mini Tokyo 3D](https://github.com/nagix/mini-tokyo-3d) 的 `data/`（原始資料：[公共交通オープンデータセンター（ODPT）](https://www.odpt.org/)各事業者提供的時刻表） | Mini Tokyo 3D：MIT License © Akihiko Kusanagi。原始時刻表依 ODPT 各資料的授權條件（公共交通オープンデータ基本ライセンス等）。 |
| 每班車延誤、運行情報 | Mini Tokyo 3D 公開 API `https://mini-tokyo.appspot.com/tid`、`/traininfo` | 非官方、無文件的 API，可能隨時變更或停止。 |

本網站的程式碼採 MIT License。時刻表資料的權利屬於各鐵路公司與資料提供者；本網站與各鐵路公司、ODPT、Mini Tokyo 3D 沒有任何關係。

## 注意事項

- 顯示的發車時刻是**時刻表的預定時刻**，臨時列車、年末年始等特別ダイヤ、工事造成的時刻變更都不會反映。實際狀況請以各公司官方運行情報為準。
- 每班延誤只有 Mini Tokyo 3D 提供的公司才有（目前：JR東日本、東京メトロ、西武、京王、小田急、京成、北総、芝山、相鉄、横浜市営地下鉄、つくばエクスプレス）。都営、東武、東急、京急等沒有每班延誤，只會顯示路線運行情報。
- 開放資料沒有月台號碼，所以藍色方塊顯示的是**路線記號**（例：JY、SS、M），不是月台號碼。
- 「〇〇方面」是依當天該方向最常見的行先自動產生的。
- GitHub Actions 的排程可能延遲，所以備援的 `status.json` 有時會晚 5〜15 分鐘；超過 20 分鐘的延誤資料不會顯示。

## 架構

```
site/                 靜態網站（GitHub Pages 部署這個資料夾）
  index.html, app.js, style.css
  data/index.json     公司 → 路線 → 車站 清單
  data/st/<車站ID>.json  每個車站的發車時刻（需要時才下載）
scripts/build_data.py   由 Mini Tokyo 3D 的 data/ 產生 site/data
scripts/fetch_status.py 抓即時延誤 → status.json
.github/workflows/
  deploy.yml   push 時部署 Pages；每週一 03:00 JST 自動重新抓時刻表
  status.yml   每 5 分鐘更新 status 分支的 status.json
```

本機重新產生資料：

```bash
git clone --depth 1 https://github.com/nagix/mini-tokyo-3d.git /tmp/mt3d
python3 scripts/build_data.py /tmp/mt3d/data "$(git -C /tmp/mt3d rev-parse HEAD)"
python3 -m http.server -d site 8000
```
