# 擬真飛行模擬器

Three.js 負責畫面，物理為自寫 6-DOF 剛體引擎（RK4、120 Hz、無外部相依）。
未採用 cannon-es：它的強項是碰撞求解，氣動力與飛控都得自己算，且固定採半隱式 Euler 積分，精度低於 RK4。

## 試飛

`npm start` 後開啟 http://localhost:8080 ，或用 VS Code Live Server 開啟 `index.html`（不能直接用 `file://` 開）。Three.js 0.188 已放在 `vendor/`，壓縮檔已含 `node_modules/ws`，解壓縮後就能執行，不需網路。從 GitHub 下載則先執行 `npm install`。需要 Node.js 18 以上。

開啟後預設停在桃園 23L，目的地羽田。頂部第二列可選起飛與目的機場；起飛機場選「試飛場」就是原本的四種地貌與峽谷。

起飛：按住 `Shift`（或 `R`）推滿油門，戰機可按 `Tab` 開後燃器；約 150 kt（客機約 160～170 kt）按 `S` 抬頭，離地後 `G` 收起落架。

| 按鍵 | 功能 |
| --- | --- |
| `W` / `S`、`A` / `D`、`Q` / `E` | 推桿 / 拉桿、左滾 / 右滾、左舵 / 右舵（俯仰與滾轉也可用方向鍵） |
| `Shift` / `Ctrl`，或 `R` / `Z` | 油門增 / 減 |
| `Tab`、`X` | 後燃器、超燃衝壓（暗星） |
| `G`、`F`、`B`、空白鍵 | 起落架、襟翼、減速板（B-52H 落地後放減速傘）、輪煞（客機同時反推） |
| `O`、空白鍵（空中） | 貨艙門、空投釋放（C-5M、C-17）；F-22、F-35A、F/A-37、暗星、B-1B、B-2、B-52H 為彈艙門 |
| `C`、`5` / `6` / `7` | 切換視角、直接選駕駛艙 / 追尾 / 環繞 |
| `-` | 飛行員特寫（戰機）；拖曳環繞、滾輪拉近拉遠 |
| `'` | 駕駛艙視線跟隨目標（靶機射擊）；自己拖曳轉頭就停止 |
| `V`、`N` | 飛控模式、主翼（F/A-37、B-1B） |
| `1`～`4` | 傳送：跑道、30,000 ft 巡航、峽谷入口、80,000 ft 平流層 |
| `8`；`Enter` 或 `L`、`I`、`;`、`Y` | 靶機射擊開始／結束；機砲（按住，靶機射擊時也可用空白鍵）、中程飛彈、短程飛彈、切換目標（軍用機）；轟炸機的 `8` 為對地轟炸、`I` 為投彈 |
| `9`、`0`、`/` | 雲脊號降落、雲脊號起飛、母艦鍵（牽引／直達彈射位／彈射），見「飛天航母雲脊號」 |
| `K`、`J` | 自動駕駛（沿航線飛行並自動降落）、跳轉至進場點 |
| `,`、`.` | 時間倍速減 / 增（1x、4x、16x） |
| `[`、`]` | 光環降低 / 升高 |
| `M`、`H`、`P`、`Backspace`、`Esc` | 靜音、隱藏介面、暫停、重新開始、設定 |

除 `Esc` 外都能在「設定 → 按鍵設定」更改。瀏覽器不允許網頁攔截 `Ctrl+W`（關閉分頁）：減油門時若要同時推桿，請用 `Z`，或進入全螢幕（Chrome、Edge 全螢幕時可攔截）。飛行中關閉分頁會先詢問。

手把與飛行搖桿接上後自動偵測。標準手把：左搖桿操縱、右搖桿左右為方向舵、`RT` / `LT` 油門、`A` 後燃器。軸向、反向與死區可在設定中調整。

## 手機版

手機或平板直接開網址就能飛，不需安裝，也不需電腦：https://fred051019.github.io/flight-simulator/

| 觸控 | 效果 |
| --- | --- |
| 左手：細長推桿 | 油門；推到頂端橘色區開後燃器 |
| 左手：下方橫向滑塊 | 方向舵，放開回中 |
| 左手：推桿旁 | 減速板；地面時另有輪煞（按住），空投時改為釋放 |
| 右手：右下整片區域 | 搖桿，按下的位置就是中心，往下拉為抬頭 |
| 右上角 | 自駕、時間倍速、進場、襟翼、起落架、視角；依機型另有艙門、超燃衝壓、主翼 |
| 中央空白處單指拖曳、雙指張合 | 轉動視角、拉近拉遠 |

- 按鈕在碰到的當下就動作；3 秒沒碰會變淡。「設定」可調整按鍵大小。
- 「設定」可改用傾斜操縱，橫握後按「水平校正」；也能反轉俯仰、調整畫質。
- 手機需橫向，直向時會暫停。iPhone 的 Safari 不支援網頁全螢幕，請用「分享 → 加入主畫面」，再從主畫面開啟。
- 觸控裝置預設「自動」畫質：最高為螢幕點數的 1.5 倍並以 FXAA 平滑邊緣，以每秒 45 幀以上為目標，數秒內逐級降低，並記住等級；降低後沒有變快（例如省電模式鎖 30 幀）就退回（`LoadGovernor.js`）。「設定」的畫質下方會顯示目前解析度與幀數；選低、中、高則固定不變。
- 地形在手機使用較省的著色（`TerrainSystem` 的 `lite`）：網格較疏、水面與岩層只在需要的像素計算、只讀取附近機場的影像。
- 網址加 `?touch=1` 或 `?touch=0` 可強制開關觸控介面。
- 首次開啟要下載地形與語音，建議使用 Wi-Fi。

GitHub Pages 直接提供 `main` 分支的檔案，不需建置；推送後約一兩分鐘更新。

## 手機當電腦的搖桿

```
npm install      # 只有缺少 node_modules 時才需要
npm start        # 電腦開 http://localhost:8080
```

1. 電腦與手機連到同一個 Wi-Fi。Windows 防火牆詢問時，允許「私人網路」。
2. 按頂部的「手機連線」，用手機相機掃描 QR Code。
3. 手機第一次會警告「連線不是私人連線」，因為憑證是你的電腦自己產生的。選「進階」或「顯示詳細資訊」，再繼續前往。瀏覽器規定 HTTPS 才能讀取陀螺儀。
4. 按「開始操控」，允許「動作與方向」。用舒服的姿勢橫握，按 `CALIBRATE` 設為中立。

埠號被占用時，PowerShell 可用 `$env:PORT=8090; $env:HTTPS_PORT=8453; npm start`。用 Live Server 開啟遊戲也可以，但 `npm start` 仍要在 8080 執行。網頁版（claude.ai、GitHub Pages）連不到家中的網路，不能使用手機操控。

| 手機操作 | 效果 |
| --- | --- |
| 左右傾斜、往自己或往外傾斜 | 滾轉、俯仰（方向與靈敏度可在「設定」更改） |
| 「觸控」 | 改用右側虛擬搖桿，以落指處為中心 |
| 油門推桿 | 0～100%；推過 95% 開後燃器，退到 94% 以下關閉 |
| 推桿下方滑塊 | 方向舵，放開回中 |
| `SCRAMJET` | 先掀開紅色護蓋，再按一次點火；4 秒未按會自動蓋回 |
| `TIME` | 依序 1x、4x、16x，條件與電腦相同 |
| `CARGO DOOR`、`DROP CARGO` | 貨艙門、空投釋放，只在駕駛 C-5M 或 C-17 時出現；棧板離艙時重震動。有彈艙的軍用機顯示 `BAY DOOR` |
| `AIM-120`、`AIM-9X`、`機砲`、`目標`、`靶機` | 發射中程、短程飛彈；按住連射；換目標；開始或結束靶機射擊。只在駕駛軍用機時出現：體感模式在右手拇指處，觸控模式在中央。轟炸機改為 `炸彈`、`目標`、`靶場`。鎖定時飛彈鍵變紅並亮 `LOCK`（轟炸機為 `DROP`，表示現在投彈會命中），飛彈離機與機砲連射會震動 |

**誰優先：** 按住鍵盤的某一軸時，手機的同一軸立即退出，放開後 0.4 秒內淡回。油門由最後動的一方決定。自動駕駛期間不採用手機的搖桿，按 `AUTO` 解除。手機斷線 0.5 秒後桿量回中，油門維持，並自動重連。

**限制：** iPhone 的瀏覽器不支援網頁震動，改以螢幕邊緣閃光提示，也不能鎖定螢幕方向，因此開著「直向鎖定」時由網頁自行旋轉畫面。iPhone 的 Safari 可能拒絕自簽憑證的 WebSocket，此時自動改用 HTTPS 備援（EventSource 接收、POST 送出）。

**安全：** 只有這台電腦能建立房間；其他裝置只拿得到手機操控頁。配對碼錯 8 次鎖定一分鐘。憑證與私鑰存在 `.cert/`，不要分享。伺服器只供家中網路使用，不要開放到網際網路。

### 訊息格式（JSON）

| 方向 | 訊息 | 頻率 |
| --- | --- | --- |
| 手機 → 電腦 | `{t:"c", pitch, roll, yaw, brake, gun, throttle?}`，`throttle` 只在推動推桿時才有 | 30～60 Hz |
| | `{t:"s", afterburner / scramjet / gearDown / flaps / airbrake / ramp: 目標值}` | 變更時 |
| | `{t:"a", id:"cameraNext" / "timeNext" / "autopilot" / "dropCargo" / "primary"}` | 按下時 |
| 電腦 → 手機 | `{t:"t", ias, alt, mach, g, stall, pull, …}`，運輸機另有 `ramp`、`door`、`load`，軍用機另有 `wpn`（彈藥、鎖定、是否在靶機射擊） | 10 Hz |
| | `{t:"v", k:"touchdown" / "sonic" / "stall" / "overg" / "drop" / "crash", p:強度}` | 發生當下 |

## 目錄結構

```
flight-sim/
├─ index.html                       選單與頁面
├─ manifest.webmanifest             加入主畫面用的名稱與圖示
├─ controller.html                  手機操控頁
├─ server/ws-relay.js               本機伺服器：託管網頁、配對、轉發手機訊號
├─ server/certificate.js            產生區域網路用的 HTTPS 憑證
├─ src/
│  ├─ main.js                       主迴圈、狀態、頂部控制列
│  ├─ config/AircraftConfigs.js     十八個機型的參數、貨艙與選單分組
│  ├─ flight/spawns.js              出生點與各機型的速度、高度限制
│  ├─ flight/RefuelPilot.js         空中加油的隊形控制：自動加油與對接輔助
│  ├─ flight/WaterContact.js        接觸水面：濺水、水阻、迫降或墜海
│  ├─ flight/Autopilot.js           自動駕駛：航線、下降、ILS、拉平、滾行
│  ├─ physics/FlightPhysicsEngine.js 6-DOF 物理
│  ├─ carrier/carrierDeck.js        雲脊號的位置、甲板輪廓、升降機、磁軌、停機位與碰撞範圍（純數學）
│  ├─ carrier/CarrierOps.js         攔截索、牽引、升降機、彈射與進場導引（純邏輯）
│  ├─ carrier/SkyCarrier.js         雲脊號外觀（程序化建模）
│  ├─ carrier/CarrierView.js        首次使用時才建立模型；浮動原點、遠近細節、晝夜
│  ├─ gameplay/CargoSystem.js       貨運與空投：棧板、降落傘、落點與觸地評分（純邏輯）
│  ├─ gameplay/CargoRenderer.js     棧板、傘衣、煙霧目標區與營地
│  ├─ config/CrewConfigs.js         飛行員裝備：頭盔瞄準系統、中隊、頭盔與飛行服（純資料）
│  ├─ gameplay/TargetRange.js       武器與靶機射擊：靶機、機砲、追蹤飛彈與計分（純邏輯）
│  ├─ gameplay/BombRun.js           對地轟炸：地面靶、炸彈落下、落點預測與命中判定（純邏輯）
│  ├─ gameplay/BombTargets.js       地面標靶與落下中的炸彈
│  ├─ gameplay/WeaponSystem.js      彈艙開關、飛彈離機程序與存量（純邏輯）
│  ├─ gameplay/StoresRenderer.js    掛在機外、艙內與離機中的飛彈
│  ├─ gameplay/missileShapes.js     飛彈與掛架外形
│  ├─ config/WeaponLayouts.js       各機型的掛點、掛架與彈艙
│  ├─ gameplay/RangeRenderer.js     靶機、曳光彈、煙跡與爆炸
│  ├─ gameplay/RefuelSystem.js      空中加油：加油機、硬管與軟管的對接判定、輸油
│  ├─ gameplay/RefuelRenderer.js    加油機、油管、浮錨、導引燈與受油管的畫面
│  ├─ config/RefuelConfigs.js       各機型的受油方式、位置與油耗；加油機規格
│  ├─ render/airframes/kc46.js      KC-46A 加油機外形
│  ├─ gameplay/ImpactEffects.js     火花、碎片與空中衝擊波
│  ├─ input/bindings.js             動作清單、預設按鍵、玩家自訂按鍵的儲存
│  ├─ input/gamepad.js              手把與搖桿的死區、曲線、軸向（純函式）
│  ├─ input/InputManager.js         鍵盤、手把、觸控、手機 → setInput()
│  ├─ input/TouchControls.js        觸控介面：推桿、搖桿、方向舵、按鈕、傾斜
│  ├─ input/PhoneLink.js            電腦端 WebSocket、手機訊號融合
│  ├─ input/phoneTelemetry.js       回傳手機的儀表資料與震動事件（純邏輯）
│  ├─ mobile/
│  │  ├─ MobileController.js        手機操控頁：油門、搖桿、開關、儀表、震動
│  │  ├─ LinkTransport.js           手機端連線：WebSocket，必要時改用 HTTPS 備援
│  │  └─ tilt.js                    手機姿態 → 俯仰、滾轉（純函式）
│  ├─ audio/
│  │  ├─ FlightAudioEngine.js       Web Audio 節點、單次音效、語音
│  │  ├─ soundModel.js              telemetry → 各聲音的音量與頻率（純函式）
│  │  ├─ noise.js                   粉紅噪音、噴流爆裂波形
│  │  ├─ ATCSystem.js               塔台通話（純邏輯）與無線電發聲
│  │  └─ alerts.js                  警告條件與優先順序，聲音與畫面共用
│  ├─ world/
│  │  ├─ terrainHeight.js           getGroundHeight、getWaterHeight、getSurfaceHeight：純數學，物理與畫面共用
│  │  ├─ dropZones.js               三個空投目標區的位置與整平（純資料）
│  │  ├─ waterNetwork.js            河川與湖泊的空間索引、到河道的距離與水面海拔
│  │  ├─ TerrainSystem.js           四元樹 LOD 地形、上色、水面、樹木；匯出高度查詢函式
│  │  ├─ chunkBuilder.js            單一區塊的頂點計算
│  │  ├─ chunkWorker.js             在背景執行緒執行 chunkBuilder
│  │  ├─ canyonCourse.js            峽谷光環位置與計分（純數學）
│  │  ├─ CanyonChallenge.js         光環畫面，轉發計分結果
│  │  ├─ AirportBuilder.js          跑道、滑行道、航廈或機庫、塔台、跑道燈、PAPI
│  │  ├─ GlobalAirportDatabase.js   八座機場的真實座標、標高、跑道、風、地標
│  │  ├─ NavigationSystem.js        大圓航線、磁航向、ILS 偏差、倍速條件、跳轉進場點
│  │  ├─ geodesy.js、geomagnetism.js 大圓計算與航線座標系、WMM2025 磁偏角
│  │  ├─ GeoData.js、geoTerrain.js  載入真實地形；高度查詢（純數學）
│  │  ├─ GeoImagery.js、png.js      衛星影像貼圖、16 位元 PNG 解碼
│  │  ├─ CityScape.js               市區建築、高樓群、地標
│  │  ├─ AirportTrafficManager.js   停機坪與滑行客機的外觀
│  │  └─ groundTraffic.js           滑行路徑與禮讓規則（純邏輯）
│  ├─ render/
│  │  ├─ SceneManager.js            渲染器、浮動原點、繪製流程、畫質
│  │  ├─ fxaa.js                    手機的邊緣平滑
│  │  ├─ FrameQueue.js              手機：限制等待顯示卡的幀數，縮短操作延遲
│  │  ├─ LoadGovernor.js            手機自動畫質：依幀數選擇負擔等級（純邏輯）
│  │  ├─ CameraController.js        追尾 / 座艙 / 環繞、速度視野、鏡頭震動
│  │  ├─ AtmosphereSky.js           天空、太空過渡、星空、日照、霧、環境光
│  │  ├─ VolumetricClouds.js        體積雲
│  │  ├─ AeroEffects.js             尾焰、音爆雲、翼尖拉煙、氣動加熱
│  │  ├─ GroundWake.js              貼地沙塵、貼海水霧
│  │  ├─ AircraftModelLoader.js     .glb 載入與自動正規化、可動部件
│  │  ├─ ProceduralAircraft.js      依機型選擇程序化外觀
│  │  ├─ airframes/                 各機型外形與放樣工具 kit.js；起落架 gear.js；airliner.js 為客機共用部件；cargoBay.js 為貨艙與機尾；forms.js 為車削機身、擠出機翼與高度場；b1b.js、b2.js、b52.js、dragChute.js 為三款大型軍機與減速傘艙門
│  │  ├─ CockpitInterior.js         駕駛艙：建立配置、更新顯示器
│  │  ├─ crew/                      飛行員：PilotFigure 身體與手臂、helmets 頭盔、emblems 臂章國旗、shapes 幾何工具
│  │  ├─ cockpit/                   駕駛艙配置：美製戰機 usFighters.js、歐洲戰機 euroLayouts.js、A350 modernLayouts.js、運輸機 transportLayouts.js、轟炸機 heavyLayouts.js、787 與虛構機型及總表 layouts.js。顯示器頁面：戰機 fighterPages.js，其他 instruments.js、modernPages.js、transportPages.js、heavyPages.js。零件 parts.js（警告燈、握把、油門、後視鏡），工具 kit.js
│  │  ├─ airframeShader.js          機體材質（面板線、加熱紅光）
│  │  └─ shaderPatches.js           地球曲率、高度霧（全域）
│  ├─ ui/HUD.js                     CockpitHUD：速度與高度、抬頭顯示器、F-35 頭盔顯示
│  ├─ ui/FlightPanel.js             左下角飛行數據面板
│  ├─ ui/KeySettings.js             按鍵、手把設定畫面
│  ├─ ui/PhoneDialog.js             手機連線視窗與狀態燈
│  └─ ui/qrcode.js                  QR Code 產生器
├─ assets/atc/                      塔台錄音：每座機場一個 MP3 與 index.json（約 6 MB）
├─ assets/carrier/parked.json       艦上停放戰機的低面數模型
├─ tools/atc-voices/                重新產生塔台錄音的腳本
├─ tools/water/                     重新產生河川、湖泊與岸線距離資料的腳本
├─ assets/geo/                      衛星影像、水域、河川、高度（約 45 MB）
├─ vendor/three/
└─ tests/                           npm test
```

`physics/`、`config/`、`world/` 的 `terrainHeight.js`、`chunkBuilder.js`、`canyonCourse.js` 不引用 Three.js 或 DOM，可在 Node、Web Worker 直接執行。

## 主迴圈：更新順序與資料流向

```
手機 ─ws-relay→ PhoneLink ┐  （每幀取最新的桿量，開關依序執行）
InputManager 或 Autopilot ─setInput()→ FlightPhysicsEngine.update(dt)   內部固定 120 Hz
                              ↑ groundHeight(north, east)：每個子步查詢 terrainHeight
                              ↓ telemetry、位置姿態（64 位元）
WaterContact.update            碰到水面時改以水底為支撐面，施加浮力與水阻，回傳濺水位置與強度
NavigationSystem.update        經緯度、磁航向、ILS 偏差；把近地風寫入 sim.wind
CargoSystem.update             棧板滑出時以 sim.setCargo() 更新總重與重心；離艙後的下降、落點與觸地評分
TargetRange.update             靶機移動、砲彈與飛彈命中判定、計分；只讀取飛機狀態
AtcController.update           依飛行階段產生通話
SceneManager.update
  1. 浮動原點    飛機離原點超過 2 km 就搬移原點
  2. 飛機        sim.applyToObject3D(aircraft, origin)、舵面與起落架動畫
  3. 攝影機      由飛機姿態決定位置
  4. 天空        依 telemetry.altitude 更新天色、霧、日照
  5. 地形、機場  依攝影機絕對座標選擇 LOD，再減去原點
  6. 特效        依 telemetry 的 Mach、G、總溫、推進模式、離地高度；突破音障時觸發鏡頭震動
  7. 貨運        貨艙內與空中的棧板、降落傘、煙霧目標區
  8. 峽谷光環    由飛機本幀移動的線段判定穿環，更新成績
SceneManager.render
  主場景（含深度）→ 體積雲 → 特效層 → 光暈 → ACES 色調映射
CockpitHUD.draw、FlightPanel.update（telemetry、challenge.result）
FlightAudioEngine.update（telemetry、攝影機位置、穿環事件）
PhoneFeed.update（telemetry）─ws-relay→ 手機儀表 10 Hz、震動事件即時
```

時間倍速 4x、16x 是把「輸入 → 物理 → 導航」重複執行多次，物理步長不變。

資料單向流動：畫面與聲音只讀取物理結果，不會回頭改變飛行狀態。唯一寫回物理的是 `CargoSystem`（載重與重心）與 `WaterContact`（浮力與水阻）。順序不可對調：攝影機要等飛機定位，地形 LOD 要等攝影機。

- 浮動原點只平移 x、z；y 保持真實海拔，著色器可直接用 `cameraPosition.y` 計算大氣。
- 物理是平面地表，地球曲率只在頂點著色器中呈現。

## 全球航線

八座機場：TPE 23L、HND 34R、HKG 07R、LAX 25R、JFK 31L、LHR 27R、DXB 30L、EDW 23L（起飛與降落都用這條跑道）。

- **座標**：物理引擎仍在平面座標飛行。`RouteFrame` 把地球沿大圓航線攤平，沿線距離與橫向偏移都是真實球面距離，離航線 300 km 時尺度誤差約 0.1%。空中改目的地時換成新的座標系，姿態與速度不變。
- **航向**：HUD 顯示磁航向（真航向減 WMM2025 磁偏角）；北緯或南緯 73° 以上改顯示真航向。
- **時間倍速**：需在空中、10,000 ft 以上、姿態平穩、離目的地 60 NM 以上，並由自動駕駛保持航線；條件不符時自動回到 1x。
- **跳轉進場**：10,000 ft 以上可用，傳送到距跑道 35 NM、高度 10,000 ft、對準跑道，並交回手動。
- **塔台**：起飛許可 → 離場（2,000 ft）→ ILS 許可（30 NM）→ 降落許可（約 9 NM）→ 歡迎抵達。錯過跑道會指示重飛。愛德華標高 2,300 ft，因此保持高度改為 5,000 ft。
- **滑行客機**：玩家在跑道上或進場時停在等待點，離開後才起飛。

| 資料 | 來源 |
| --- | --- |
| 機場周邊影像（30 m，2025 年合成） | [NASA GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api)：HLS Sentinel-2 |
| 水域、建成區 | NASA GIBS：OPERA DSWx-HLS、HBASE |
| 全球影像 | NASA Blue Marble |
| 高度 | [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)（Mapzen；SRTM、GMTED、ETOPO1 等） |
| 海岸線、河川、湖泊 | [Natural Earth](https://www.naturalearthdata.com/) 1:10m（公有領域） |
| 機場與跑道 | [OurAirports](https://ourairports.com/data/)（公有領域） |
| 磁偏角 | WMM2025（NOAA / BGS） |

推估或示意的部分：航廈、滑行道、停機坪為通用配置；市區建築依建成區資料隨機散布，不是逐棟還原；地標只有外形輪廓；各機場風向風速為固定的常見值；塔台呼號與用語為遊戲化簡化。機場周邊 260 km 內為細緻資料，其餘地區高度與海岸線解析度約 2～4 km。

## 塔台錄音

872 段語音由開源模型 [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)（Apache-2.0）合成，不是真人錄音，也不是真實航管錄音。每座機場有塔台與離場／進場兩位管制員。播放時依序接上呼號、航向等片段，再經 330～3,300 Hz 濾波、壓縮與輕微失真。音檔載入失敗時退回瀏覽器語音。

修改用語、機場或呼號後需重新產生：在 `tools/atc-voices/` 執行 `node script.mjs`、`python gen.py 0 1`、`python pack.py`（需要 `kokoro-onnx`、`ffmpeg`，模型檔放在 `m/`）。

## 地貌與水系

每次呼叫 `terrainElevation(x, z)` 會回傳地面高度（水域則為水底），並把當地性質寫入共用的 `surface`：

| 函式 | 回傳 | 使用者 |
| --- | --- | --- |
| `getGroundHeight(x, z)` | 地面或水底 | 判斷水深、機場整平 |
| `getWaterHeight(x, z)` | 水面海拔；沒有水時為 `-Infinity` | `WaterContact` |
| `getSurfaceHeight(x, z)` | 看得見的表面（兩者較高者） | 攝影機、光環、建築 |
| `groundHeightNED(n, e)` | 平時為可見表面；入水後（`immersion.on`）為水底 | `FlightPhysicsEngine` 的 `groundHeight` 回呼 |

**河川：** 由中心線、水面海拔與半寬描述。河床向下挖，兩岸整成高於水面的緩坡，因此不會有懸空的河；水面往下游只降不升，出海口加寬並分出兩條支流。試飛場的主河寬約 100～250 m。山區急流坡度大，彎道內外側水面可差數公尺。真實地球使用 Natural Earth 的 5,083 條河川與 1,982 座湖泊；機場周邊 260 km 內改用衛星水域遮罩。

**山脈：** 稜脊噪聲（Ridged Multifractal）依當地起伏補回資料格距磨平的山峰。雪線約 1,800 m，隨緯度、坡度與乾燥程度調整；陡壁露出花崗岩。真實地球的山峰高度與實際相近，但山脊細節由噪聲產生，不是實測地形。

**水面著色：** 網格頂點放在水面上，另以 `aRiver`（到河道中心的有號距離、半寬、到湖岸的距離）逐像素畫出岸線、水深與流向，遠處網格比河還寬時河道仍然連續。海、河、湖各有水色；河面波紋沿流向移動。

### 與機場的銜接

`GlobalAirportDatabase.js` 的跑道座標與標高經 `airportField()` 轉成 `region.fields`。`geoElevation()` 的順序是：真實高度 → 山脊細節 → 水系 → 峽谷 → 機場。機場放在最後，跑道範圍恆等於真實標高且不會有水；陸側在 700 m 內漸變回原地形，海側以海堤收邊。

### 與特效的銜接

`AeroEffects.update()` 每幀呼叫 `GroundWake.update()`。離地 30 m 以內且高速時，逐粒子查詢 `terrainElevation()`：地面低於 `surface.water` 就在該處水面產生水霧，否則依地表種類揚起沙塵。海、河、湖共用同一規則。`WaterContact` 回傳的位置與強度由 `main.js` 交給 `GroundWake.splash()` 產生水花。

**落水：** 水平速度超過 105 m/s、下沉率超過 5.5 m/s 或姿態不正，視為撞擊水面；否則滑行減速後以水上迫降結束。機型都沒有浮筒，入水後需重新開始。

## 試飛場地貌（以機場原點為基準）

| 區域 | 位置 | 內容 |
| --- | --- | --- |
| 鹽湖盆地 | 半徑 6 km 內 | 起伏小於 3 m，機場矩形恆為 0 |
| 峽谷 | 正北 8～42 km | 岩壁 600～1,000 m，谷底寬 150～300 m |
| 雪山 | 東方約 19 km 起 | 最高約 4,500 m，山間有湖泊 |
| 主河 | 雪山湖泊（東 28 km、北 10 km）往南再往西 | 流經沙漠南側，於西岸形成三角洲；另有一條南方支流 |
| 海岸與群島 | 西方約 17 km 起 | 海平面 0 m，島嶼與海蝕柱 |

更遠處由大陸尺度噪聲決定陸海與山脈。物理與畫面使用同一個 `terrainElevation()`：最細網格（格距 6.7 m）的頂點與 `getGroundHeight()` 完全相同，頂點之間為線性內插。

## 峽谷挑戰

`scene.challenge.result` 供 HUD 讀取：

| 欄位 | 內容 |
| --- | --- |
| `state` | `idle`、`running`、`finished`、`aborted` |
| `passed` / `missed` / `total` / `next` / `streak` | 光環計數、下一環索引、連續通過數 |
| `time` | 秒，自第一環平面起算 |
| `averageAgl` / `minAgl` | 平均（以時間加權）與最低離地高度（m） |

`scene.challenge.target` 是下一環的世界座標。`challenge.enabled = false` 可關閉。

光環平均離地高度預設 120 m，可在選單選擇，或於飛行中以 `[`、`]` 每次調整 10 m（60～260 m，環與環之間另有 ±14 m 起伏）。`scene.challenge.setHeight(m)` 為對應介面。最佳成績依機型與光環高度分開記錄；計時途中改過高度的成績不列入紀錄。

## 飛天航母雲脊號

全長 962 m 的原創飛天航母，懸停在試飛場西方偏北約 14.6 km、甲板海拔 3,900 m（12,800 ft）處，艦艏朝北，迎面風 20 m/s。只在起飛機場選「試飛場」時出現。

- **上層降落**：按 `9` 從艦尾 4.2 km 外進場，沿光框以 3.5° 下降，觸地後自動勾住攔截索。落空就推滿油門重飛。
- **換層**：停妥後按 `/`，由牽引車送上升降機、進機庫，再到中央磁軌；牽引中再按一次 `/` 直達。也可以自己滑上升降機。
- **下層起飛**：推滿油門，按 `/` 彈射。按 `0` 可直接從這裡開始。

飛行、滑行、觸地與彈射都由 `FlightPhysicsEngine` 計算；甲板透過 `sim.platform` 提供高度與升降速度，攔截索與磁軌以 `sim.external` 施力。牽引與升降機途中是固定路徑。下沉過快、偏出甲板或撞上艦體都會墜毀。

可起降的有 9 款戰機：F-16C、F/A-18E、F-15EX、F-35A、F-22A、F/A-37、陣風、颱風、獅鷲 E。客機、運輸機與轟炸機太大，暗星進場太快，按 `9`、`0` 會改成從旁通過。

簡化：所有戰機都假設裝了磁力尾鉤（現實中 F/A-18E 與陣風海軍型以外的多數機型不能上艦）；母艦不移動，以迎面風代替航速；停放的戰機與艦員不會動。

## 駕駛艙

顯示器內容全部來自 `telemetry`，分批以 12 Hz 更新。抬頭顯示器的俯仰梯與外界真實角度對齊，只畫在玻璃範圍內，轉頭時留在機首方向。

| 機型 | 依據 |
| --- | --- |
| F-16C | [儀表板說明](https://wiki.hoggitworld.com/view/Instrument_Panel)：HUD 下方為前上方控制面板，左為雷達警告顯示器，右為資料輸入顯示器與備用姿態儀；兩具 4 吋多功能顯示器、中央台圓形儀表、右側直排引擎儀表、右側桿 |
| F/A-18E | [座艙說明](https://aerofly.com/aircraft-tutorials/f18)與公開資料：左右顯示器、觸控前上方面板、下方中央地圖、左下引擎燃油顯示器、右下備用儀表、捕捉鉤手柄、中央桿 |
| F-15EX | [首飛照片報導](https://theaviationist.com/2021/02/10/here-are-all-the-details-we-noticed-in-the-photos-of-the-new-f-15ex-during-its-first-flight/)、[HUD 報導](https://www.twz.com/19731/qatars-f-15s-will-feature-new-low-profile-heads-up-display-and-new-cockpit)：10×19 吋觸控大螢幕、25°×20° 低輪廓 HUD、下方引擎燃油與備用顯示器、中央桿。只做前座 |
| F-35A | [模擬器試飛報導](https://flightglobal.com/flight-test-f-35-simulator-virtual-fighter/75335.article)：20×8 吋全景觸控顯示器、沒有 HUD，改用頭盔顯示、雙膝間備用顯示器、右側桿、長行程直線油門 |
| A350-1000 | 公開資料：六具相同的大型顯示器、側桿、雙 HUD（選配） |
| F-22 | [座艙數據](https://www.oocities.org/southbeach/bay/8200/Cockpit.htm)：中央 8 吋、周圍三具 6.25 吋、上方兩具 3×4 吋顯示器夾著整合控制面板、寬視野 HUD、一體式座艙罩、右側桿左油門 |
| 陣風 | [試飛報導](https://flightglobal.com/flight-test-dassault-rafale-rampant-rafale/90047.article)：平視高度的中央顯示器、左右 5 吋觸控螢幕、廣角 HUD、右側桿、單一油門桿控制兩具引擎、29° 座椅。標示用法文 |
| 颱風 | [原廠說明](https://eurofighter.com/the-aircraft/features)、[模擬器手冊](https://wiki.flightgear.org/Eurofighter_Typhoon:_Flight_Manual)：三具相同的 6.25 吋顯示器、左遮光罩手動輸入面板、右遮光罩備用儀表、右側專用警告面板、中央桿 |
| 獅鷲 E | [原廠新聞稿](https://www.saab.com/newsroom/press-releases/2018/saab-presents-gripen-e-simulator-with-wide-area-display)、[座艙介紹](https://defesaaereanaval.com.br/aviacao/gripen-e-conhecendo-o-cockpit-do-caca-mais-avancado-do-brasil)：19×8 吋單一大螢幕、廣角 HUD、下方備用顯示器、單一油門、中央桿 |
| C-17 | [公開資料](https://www.airforce-technology.com/projects/c-17-globemaster-iii-aircraft-us/)：四具多功能顯示器、雙 HUD、戰機式操縱桿 |
| C-5M | [公開報導](https://defenseadvancement.com/news/new-multi-function-controls-displays-for-usaf-c-5m-super-galaxy)：六具顯示器。駕駛盤與隨機工程師席的排列為推估 |
| B-1B | [公開報導](https://theaviationist.com/2014/01/25/b-1-ibs-cockpit)：升級後正副駕駛共四具彩色多功能顯示器。操縱桿、兩組油門的位置為推估 |
| B-2 | [公開報導](https://www.slashgear.com/1881522/b2-bomber-jet-interior-cockpit/)：兩席並排，每席前方與中央台為成組的多功能顯示器。顯示器數量與尺寸為推估 |
| B-52H | [公開報導](https://www.airandspaceforces.com/b-52-gauges-cockpit-upgrade/)：八具引擎各有 EPR、燃油流量、排氣溫度、轉速、滑油壓力的指針表；左右席儀表排列不同。八支油門與減速傘手柄的位置為推估 |
| 787-9 | 公開資料：四具橫列大顯示器加中央台一具、雙 HUD、駕駛盤、頂板 |
| 暗星 | 電影設定：無前風擋、以攝影機畫面飛行。其餘面板位置為推估 |
| F/A-37 | 沒有公開的座艙配置，依劇情設定推估 |

主要顯示器的種類、數量、尺寸與位置依上列資料；個別開關的位置、面板比例與顯示器頁面的排版為推估，不是原廠圖面。

戰機的雷達頁顯示靶機，掛載頁顯示剩餘彈藥，地圖顯示航線、機場與加油機。警告燈與起落架燈依飛行狀態點亮。

新增配置時，在 `LAYOUTS` 加入以機型代號為名的函式。`k.frame(位置, 角度, fn)` 內可用面板本身的座標擺放零件；不會動的零件在 `k.finish()` 依材質合併，降低繪製次數。

## 飛行員與頭盔瞄準

八款戰機、暗星與 F/A-37 的駕駛艙裡有飛行員，雙手跟著桿與油門移動；駕駛艙視角低頭看得到自己的身體。在「設定 → 飛行員」選擇中隊，每款機型各自記住。轟炸機、運輸機與客機沒有飛行員模型。

| 機型（座位） | 頭盔與瞄準系統 | 中隊 |
|---|---|---|
| F-16C（單座） | HGU-55/P + JHMCS（右眼、20°） | 美國 510 中隊、中華民國 21 作戰隊 |
| F/A-18E（單座） | HGU-68/P + JHMCS | 美國海軍 VFA-31、VFA-195 |
| F-15EX（**雙座**） | HGU-55/P + JHMCS II（前後座相同） | 美國 123、85 測評中隊 |
| F-35A（單座） | Gen III HMDS（沒有 HUD） | 美國 34 中隊、日本 302 飛行隊、澳洲第 3 中隊 |
| F-22（單座） | HGU-55/P，**沒有頭盔瞄準**：夏威夷國民兵的 Scorpion 仍在整合 | 美國 94、27、199 中隊 |
| 陣風 C（單座） | LA100 + Scorpion（法國，全彩單眼）或 Targo（印度） | 法國 3/30、印度第 17 中隊 |
| 颱風（單座型） | Striker（LED 光學追蹤） | 英國第 1 中隊、德國 TLG 71、義大利第 4 聯隊 |
| 獅鷲 E（單座） | Targo（20° 圓形） | 瑞典 F 7、巴西 1º GDA |

- **單座與雙座：** 只有 F-15EX 是雙座機，有完整的後座艙；「設定 → 飛行員」可選擇後座有人或空著，因為它[能由一名飛行員單獨駕駛](https://www.airandspaceforces.com/weapons/f-15ex/)，[國民兵預期多半單人飛行](https://www.twz.com/sponsored-content/how-50-years-of-eagle-experience-has-shaped-the-advanced-f-15)。後座同樣有 10×19 吋顯示器與 [JHMCS II](https://theaviationist.com/2021/02/10/here-are-all-the-details-we-noticed-in-the-photos-of-the-new-f-15ex-during-its-first-flight/)，其餘後座開關為推估。遊戲沒有收錄 F-16D、F/A-18F、陣風 B 等雙座型；暗星與 F/A-37 也是單座。座位數在 `CrewConfigs.js` 的 `SEATS`。
- **顯示：** 視線離開抬頭顯示器後才出現速度、高度、航向、G、目標框，以及指向視野外目標的引導線與角度；看抬頭顯示器或低頭時清除。
- **離軸鎖定：** 靶機射擊時，轉頭看著靶機就能鎖定短程飛彈，離機首最多約 80°；看向另一架會改選它。只在駕駛艙視角有效，中程飛彈不受影響。離軸角與鎖定範圍是遊戲參數（`CrewConfigs.js` 的 `SIGHTING`）。大離軸角發射時飛彈常常來不及轉彎，先把機首轉過去一些再發射。
- **資料來源：** [F-22 與 Scorpion](https://twz.com/air/f-22-raptor-finally-getting-a-helmet-mounted-display)、[陣風 Scorpion](https://www.navalnews.com/?p=24177)、[颱風頭盔凸點](https://www.slashgear.com/1864669/typhoon-fighter-pilot-helmets-bumps-use-explained)、[Targo](https://elbitsystems.com/sites/default/files/2025-02/targo_2016.pdf)、[台灣 JHMCS](https://www.shephardmedia.com/news/air-warfare/taiwanese-jhmcs-undergoes-operational-trials-on-f-16s/)、[21 作戰隊接收 F-16 Block 70](https://www.cna.com.tw/news/aipl/202612210126.aspx)、[3/30 洛林](https://en.wikipedia.org/wiki/Escadron_de_Chasse_3/30_Lorraine)、[印度第 17 中隊](https://en.wikipedia.org/wiki/No._17_Squadron_IAF)。
- **推估的部分：** 隊徽是依主題與配色重畫的簡化圖樣，不是官方圖檔；頭盔上的中隊色帶、各國飛行服的確切色號與口袋位置、印度與瑞典等國的裝備搭配沒有逐項查證。暗星與 F/A-37 是虛構機，裝備為推估。


## 音效

爆炸、機砲、飛彈發射、命中與雷達警告為 `audio/` 內的 WAV，其餘即時合成；音檔載入失敗時也退回合成。

爆炸聲以每秒 340 公尺傳播，由 `SoundField.js` 依鏡頭位置決定何時播放：3,400 公尺外約 10 秒後才聽到，飛離時更晚。`soundModel.mixTargets(telemetry, profile, view)` 算出每個聲音的音量與頻率，引擎只負責平滑套用。

- 噴流：主頻約為 0.2 × 噴流速度 ÷ 噴口直徑，所以客機低沉、戰機較高；後燃器另加爆裂聲（陡峭壓力波）。
- 客機風扇聲依葉片數與轉速計算；暗星衝壓為 2.5～16 kHz 的高頻嘶聲；F/A-37 依 `pulseHz` 產生脈衝。
- 風切隨動壓與攻角改變。突破 Mach 1 時有低頻衝擊，之後艙內引擎聲明顯變小。
- 警告：戰機為 Pull Up、Over G、Stall，客機為 Sink Rate、Pull Up。有英文語音時由瀏覽器播報，沒有時只有警告音。塔台語音使用預錄音檔，見「塔台錄音」。

瀏覽器規定要先點擊或按鍵才能出聲。

## 靶機射擊

戰機、暗星與 F/A-37 按 `8`、頂部的「靶機」或開始畫面的「靶機射擊」開始；民航機與運輸機沒有武器，也不顯示按鈕。由機型設定檔的 `armed` 決定。在空中直接開始，在地面則先傳送到 3,000 m。

- 一局 3 分鐘，前方隨時有四架靶機，擊落後立即補上。最佳成績依機型分開記錄。
- 標準靶機 100 分、迴避靶機 200 分、高速靶機 300 分。12 秒內連續擊落，分數最多 5 倍。
- **機砲：** 橘色圈是預瞄位置，把綠色準星移進圈內，圈變紅時開火。400 發打完後自動裝填 4 秒。
- **飛彈：** 目標保持在機首前方、中程飛彈 9 km 內約 1 秒、短程飛彈 3.5 km 內約 0.5 秒即鎖定，方框變紅後發射。短程飛彈的鎖定範圍較寬、轉彎較靈活。枚數依機型的掛載而定，每 7 秒補充一枚。
- 手機觸控在空中會多出「機砲」與兩種飛彈的按鈕，計時中另有「目標」；飛行搖桿的板機在空中為機砲。計時中只能用 1x。

武器為所有軍用機共用的一套遊戲數值（`TargetRange.js` 開頭的 `GUN`、`MISSILE`），不對應真實武器。發射、命中與爆炸聲也是即時合成，爆炸聲依距離延後。

### 對地轟炸（B-1B、B-2、B-52H）

轟炸機沒有靶機、機砲與飛彈，按 `8` 或「對地轟炸」會傳送到試飛場南方的虛構靶場，高度 1,200 m。一局 4 分鐘，最佳成績依機型分開記錄。

- **瞄準：** 地面靶沿航線一個接一個出現。下方的圓形瞄準圖以預測落點為中心、航向朝上；左右修正方向，讓靶由上方移到中央，顯示「投彈！」時按 `I`。畫面上的十字圈也是預測落點。
- **視角：** `C` 可切換到「投彈瞄準」，由機腹往下看，投彈後會看著炸彈落地。
- **彈艙：** 接近投彈點前約 9 秒自動開啟，投彈後關閉，也可按 `O` 手動開關。共 8 枚，每 4 秒補充一枚。
- **計分：** 圓形標靶 100 分、貨櫃靶 200 分、移動靶車 300 分。正中靶心 1.5 倍，近失得四分之一。連續命中最多 5 倍，漏掉一個靶就重新計算。
- 炸彈沒有導引，只受重力與少量阻力影響。數值都是遊戲參數，在 `src/gameplay/BombRun.js` 調整。
- 沒有開始一局時也能投彈，不計分。

### 彈艙與飛彈

移植自 Vector Dominion 的武器系統，套用到現有軍用機。尺寸、時間與速度都是遊戲參數。

- **發射順序：** 開艙門（0.38 秒）→ 飛彈推離機身 → 點火 → 艙門停留 0.9 秒後關閉。只打開要用的那一側。外掛的飛彈沿滑軌直接點火。
- **內置彈艙：** F-22 有機腹主彈艙與兩側彈艙，F-35A、F/A-37、暗星有主彈艙。按 `O` 可手動開啟或關閉。轟炸機使用原有的機腹艙門。
- **不必開始靶機射擊也能發射：** 飛彈直飛 6 秒，不計分、不消耗彈藥，掛載 2.2 秒後恢復。必須離地，且時間倍速為 1x。
- **調整掛載：** 修改 `src/config/WeaponLayouts.js`。

### 投彈與氣動回饋

- **落點準星（CCIP）：** 與炸彈實際落下使用同一個計算，計入飛機速度、俯衝角、坡度、重力與隨高度變化的空氣阻力。艙門未開時也計入開門時間。
- **彈艙：** 開門時阻力增加、機頭微幅下沉；每投一枚重量減輕，機身微幅上浮。數值在 `TargetRange.js` 的 `LOADS`，上浮量刻意放大。
- **引信：** 落地瞬間揚起煙塵與白色衝擊波，0.1 秒後才有火光與黑煙。
- **高 G：** 持續超過約 5 G 時畫面邊緣變暗（`PilotStrain.js`），4.5 G 起機身震動；高 G 或大攻角時翼尖拉出渦流。

### 飛彈與反制

飛彈有推進時間，之後滑翔並逐漸失速；急轉彎會消耗速度。靶機被鎖定時警告器作響，飛彈接近時施放熱焰彈與干擾絲，有機率誘騙飛彈。見 `MissileFlight.js` 與 `Countermeasures.js`，數值都是遊戲參數。

### 素材

`python tools/media/generate.py` 重新產生 `audio/` 的音檔與 `ui/crosshair.png`。`node tools/bomber/export.mjs` 把程式產生的 B-2 匯出成 `models/bomber.glb`，左右彈艙門為 `BombBay_L`、`BombBay_R`；遊戲本身仍使用程式產生的外形，不讀取這個檔案。

## 空中加油

軍用機在空中按 `=` 呼叫 KC-46A 加油機（手機點「加油機」），它會出現在前方 6 公里、18,000 到 27,000 英尺之間，沿航線等速直飛。各機型使用自己的受油方式：

| 方式 | 機型 | 怎麼接 |
|---|---|---|
| 硬管（flying boom） | F-16C、F-15EX、F-35A、F-22、暗星、C-17、C-5M、B-1B、B-2、B-52H | 飛到加油機尾部後下方並穩住，硬管會自己伸過來插入受油口 |
| 軟管（probe and drogue） | F/A-18E、飆風、颱風、獅鷲 E、F/A-37 | 對準左翼下的浮錨，以 0.5 到 3 m/s 左右的速度把受油管推進去，再往前推一點才開始輸油 |

- **自動加油**：自動駕駛開著時按 `=`，會合、對接、受油、脫離全部自動，加滿後回到原本航線。加油途中按 `K` 可在自動與手動之間切換，推桿也會接手。
- **對接輔助**（設定中可關）：靠近後程式穩住飛機，方向鍵改為移動位置，油門改為前進後退，鬆手就停在原處。
- **畫面**：左上是距離、接近速度與油量；下方瞄準圖把圓點移到中央，右側直條是前後位置。按 `C` 可切到加油機視角。硬管加油時機腹導引燈左排表示上下、右排表示前後，亮在中央的綠燈代表位置正確。
- **跨洋航線**：航線說明會估算途中要加幾次油。燃油剩 35% 與 20% 而且到不了目的地時，時間會回到 1x 並提醒呼叫加油機。長程航線的戰機起飛時加滿油。
- 接近太快、沒對準、超出油管範圍都會脫離，退後可再試；撞上加油機會墜毀。高度低於 10,000 英尺、接近目的地或靶機射擊中不能呼叫。
- 練習：設定的起點選「空中加油」，直接從加油機後方開始。

加油機的尺寸、可供油量與硬管流量取自 [GlobalSecurity 的 KC-46 規格](https://www.globalsecurity.org/military/systems/aircraft/kc-46-specs.htm)，F-15 受油口在左翼根、其他戰機在中線取自 [FighterSweep](https://fightersweep.com/2387/from-the-cockpit-nasa-f-15d-refueling/)，獅鷲受油管在左側取自 [Aircraft Recognition Guide](https://www.aircraftrecognitionguide.com/saab-39-gripen)（該頁只寫 C/D 型，E 型為推定）。油管長度、對接範圍與各機型受油速率是估計值；暗星與 F/A-37 是虛構機，分別比照 SR-71 與美國海軍戰機。

## 貨運與空投

選 C-5M 或 C-17 時，左上角會出現「貨運與空投」面板；起飛後面板收起，改由 HUD 顯示 `RAMP OPEN / CLOSED`、載重與目標區方位。其他機型不顯示。

**載重：** `CargoSystem` 依載重排好棧板，再呼叫 `sim.setCargo(質量, 重心位置)`。總質量、慣性與重心在下一個物理步生效，因此起飛距離、速度與俯仰配平都會改變。可加的油量受最大起飛重量限制。

| 機型 | 載重選項 | 起飛至離地 10.7 m（油 35 t，空機 / 滿載） |
| --- | --- | --- |
| C-17 | 20、60、77.5 噸 | 約 920 m / 2,140 m |
| C-5M | 20、60、110 噸 | 約 990 m / 2,260 m |

C-17 的公開最大酬載約 77.5 噸，因此最重一級不是 110 噸。

**任務 A 貨運：** 在真實航線上起飛，降落並停在目的機場。觸地下沉率超過 600 ft/min 時，每多 6 ft/min 扣 1% 完好度；200 ft/min 以下滿分。

**任務 B 空投：** 在試飛場的沙漠基地、河谷平原、雪山營地三選一，從 7.5 km 外、目標上方 250 m 開始。

1. 按 `O` 開貨艙門，約 9 秒全開。阻力會增加。
2. 沿航向對準橘紅色煙霧。HUD 的「預計落點」每 0.2 秒把整段滑出與下降重算一次。
3. 出現「現在釋放」時按空白鍵。條件：離地 50～400 m、180 節以下、艙門全開。
4. 每按一次釋放一件。連續釋放時每件相隔約 100 m，想拿高分可分幾次飛越。

棧板沿滾輪軌滑出時重心後移，離艙後飛機變輕而上浮。落下過程是點質量模型：重力、箱體阻力、降落傘阻力與風（近地面減弱）。離艙 0.7 秒開始張傘，約 2 秒充滿，下降率約 8.5 m/s；超過 6 噸用三頂傘。落點 10 m 內 100 分，400 m 外 0 分，落水 0 分。

`CargoSystem.update()` 回傳事件 `slide`、`release`、`chute`、`land`、`complete`、`touchdown`、`delivered`，由 `main.js` 轉給提示、音效、鏡頭震動與手機。

降落傘尺寸、滑出加速度與評分標準為本遊戲設定；飛行條件參考 [NASA 空投試驗報告](https://ntrs.nasa.gov/api/citations/20150003467/downloads/20150003467.pdf)（130～150 節）。

### 五款新機型的資料來源

- C-17：[Boeing](https://boeing.com/defense/c-17-globemaster-iii)、[GlobalSecurity](https://www.globalsecurity.org/military/systems/aircraft/c-17-specs.htm)、[Virginia Tech](https://archive.aoe.vt.edu/mason/Mason_f/C-17Spr09.pdf)
- C-5M：[美國空軍](https://www.af.mil/About-Us/Fact-Sheets/Display/Article/1529718/c-5-abc-galaxy-and-c-5m-super-galaxy/)、[Airforce Technology](https://www.airforce-technology.com/projects/c-5m-super-galaxy-transport-aircraft/)
- 陣風：[SKYbrary](https://skybrary.aero/aircraft/rfal)、[Global Military](https://www.globalmilitary.net/aircraft/rafale/)
- 颱風：[SKYbrary](https://skybrary.aero/index.php/EUFI)、[Global Military](https://www.globalmilitary.net/aircraft/typhoon)
- 獅鷲 E：[SKYbrary](https://skybrary.aero/aircraft/sgef)、[Key.Aero](https://key.aero/article/gripen-e)

推估的部分：五款的輪距與軸距、三架戰機主輪的收起方向、氣動導數、C-5M 駕駛艙面板排列。外形依公開尺寸與照片特徵製作，沒有像 F-22、F-16 那樣疊三視圖比對。

## 塗裝

A350-1000 兩款塗裝依星宇航空 AIRSORAYAMA 的公開照片與文字說明繪製。品牌名稱與標誌屬於原公司，若要上架販售，需先取得授權或改用自創塗裝。

## F-22 向量噴嘴與 F/A-37 可變翼

- F-22 噴嘴上下偏轉 ±20°，隨俯仰指令作動，並協助滾轉。`NORMAL` 模式下低速拉滿桿可停在 60° 攻角，鬆桿改出。
- F/A-37 主翼在 `AUTO` 模式超過 Mach 0.95 時向前旋轉收起，低於 Mach 0.85 展開；放下起落架或襟翼時一律展開。翼面積、翼展、升力斜率、波阻與滾轉慣量都隨翼位改變。輸入為 `setInput({ wing: 'AUTO' | 'SPREAD' | 'STOWED' })`，狀態見 `telemetry.wing`（0 展開、1 收起）。

## 三款大型軍機：B-1B、B-2、B-52H

完整建模函式在 `src/render/airframes/` 的 `b1b.js`、`b2.js`、`b52.js`；`AircraftModelLoader.js` 負責註冊、可動部件與塗裝以外的每幀動畫，並在有 `.glb` 時改用外部模型。

- **幾何：** 機身由 `LatheGeometry` 車削後依測站壓成橢圓或圓角方筒；機翼、尾翼由 `ExtrudeGeometry` 以翼剖面沿翼展擠出；B-2 的翼身由 `THREE.Shape` 輪廓與高度場組成，中央厚、翼尖薄。每架約 9～12 萬個三角形。
- **B-1B：** 主翼是獨立的 `THREE.Group`，後掠角依馬赫數由 15° 連續變到 67.5°，翼展 41.8 → 24.1 m；翼面積、升力、波阻與滾轉慣量同步改變。`N` 可手動切換。
- **B-2：** 沒有尾翼。偏航由翼尖上下對開的方向舵產生，減速板鍵讓兩側同時張開。前緣後掠角依三視圖量得約 34°，與公開翼展、機長吻合，比規格書的 33° 略大。
- **B-52H：** 八具引擎各有唇口環、風扇與噴嘴。落地後速度低於約 150 節時按 `B` 放出減速傘，速度降低時傘衣逐漸垂下。
- **機腹艙門：** `O` 鍵開關，開啟時增加阻力。發射飛彈時會自動開啟，全開約需數秒。

| 機型 | 尺寸來源 | 推估部分 |
| --- | --- | --- |
| B-1B | [三視圖](http://www.aerospaceweb.org/aircraft/bomber/b1/b1b_schem_01.gif)、[美國空軍](https://www.hill.af.mil/About-Us/Fact-Sheets/Display/Article/397192/b-1b-lancer/) | 後掠角排程、輪距、氣動導數 |
| B-2 | [三視圖](http://www.aerospaceweb.org/aircraft/bomber/b2/b2_schem_01.gif)、[Virginia Tech](https://archive.aoe.vt.edu/mason/Mason_f/B2Spr09.pdf) | 剖面厚度、輪距、氣動導數 |
| B-52H | [三視圖](http://www.aerospaceweb.org/aircraft/bomber/b52/b52_schem_01.gif)、[Virginia Tech](https://archive.aoe.vt.edu/mason/Mason_f/B52S05.pdf)、[起落架收起方向](https://warhistory.org/article/b-52-into-service) | 減速傘尺寸、引擎艙細部、氣動導數。三視圖為舊型高垂尾，垂尾高度改用 H 型的 12.4 m |

## 起落架與機身比例

起落架由 `src/render/airframes/gear.js` 產生。每種機型在自己的外形檔裡寫出轉軸、收起位置、輪艙與艙門，輪子的接地點則直接讀 `AircraftConfigs.js` 的 `gear.wheels`，所以畫面與物理的輪子在同一個位置。支柱會依 `telemetry.strut`（各輪壓縮量）伸縮。

| 機型 | 鼻輪 | 主輪 |
| --- | --- | --- |
| A350-1000 | 雙輪，向前收 | 六輪轉向架，向內收入機腹 |
| 787-9 | 雙輪，向前收 | 四輪轉向架（空中前輪上仰），向內收入機腹 |
| B-1B | 雙輪，向前收 | 四輪轉向架，向後並向內收入機腹（方向為推估） |
| B-2 | 雙輪，向後收 | 四輪轉向架，向前收（方向為推估） |
| B-52H | 無鼻輪：前後各兩支雙輪主柱，左側向前收、右側向後收 | 翼尖輔助輪側向折入機翼 |
| F-22 | 單輪，向前收 | 單輪，向外側收入機身側面 |
| F-35A | 單輪，向前收，最先收、最後放 | 單輪，向前收並轉平 |
| F-16C | 單輪，向後收並轉平，躺在進氣道下方 | 單輪，向前收，輪面貼齊機腹 |
| F/A-18E | 雙輪附彈射桿，向前收 | 拖曳臂式，向後收並轉平 |
| F-15EX | 單輪，向前收 | 單輪，向前收並轉 90° 平躺 |

資料來源：[787 機場規劃手冊](https://www.boeing.com/content/dam/boeing/v2/airports/acaps/787_ACAP_Rev_Q.pdf)、[A350-1000 尺寸](https://www.ultimatespecs.com/aircraft-specs/airbus/airbus-a350-1000-2018)、[F-22 起落架](https://www.globalsecurity.org/military/systems/aircraft/f-22-fcas.htm)、[F-22 輪距](https://www.king-titanium.com/technical-article/aviation-f22.html)、[F-15 起落架](https://www.aircraftinformation.info/JB_AIF/usaf_fighters/f15_2.html)、[F/A-18 起落架](https://trace.tennessee.edu/cgi/viewcontent.cgi?httpsredir=1&article=1110&context=utk_gradthes)、[F-35A 尺寸](https://archive.aoe.vt.edu/mason/Mason_f/F35ASpr11.pdf)、[F-35 收放順序討論](https://www.f-16.net/forum/viewtopic.php?f=60&t=14297&start=15)、[F-16 尺寸（NASA TP-1538）](https://ntrs.nasa.gov/citations/19800005879)、[787 轉向架仰角討論](https://www.airliners.net/forum/viewtopic.php?t=1454799)。機身比例以 aerospaceweb.org 等公開三視圖疊圖比對。

推估的部分：暗星與 F/A-37 的整套起落架、各機型艙門的分片與開關時序、支柱轉軸的精確位置、F-16 與 F-35 主輪的收起方向（依一般常識，沒有找到原廠文件）、A350 轉向架仰角、輪胎尺寸（採常見公開數字）。F/A-18E 的外形以 C 型三視圖加上 E 型公開尺寸修正。

## 換上自己的 3D 模型

把檔案放到 `assets/models/`，檔名見設定檔的 `model.path`（例如 `assets/models/f-22.glb`）。載入時自動判斷機首與上下方向、縮放到設定檔的機身長度。判斷錯誤時以 `model.rotationY`、`scale`、`offset` 微調。沒有檔案就使用程序化外觀。外部模型的舵面與起落架不會動。

## 飛控模式 `sim.setFcsMode()`

| 模式 | 行為 |
| --- | --- |
| `NORMAL` | 攻角、G 力、坡度保護全開 |
| `UNLIMITED` | 保留增穩、解除限制；拉滿桿可做眼鏡蛇，鬆桿自動改出 |
| `DIRECT` | 桿量直通舵面，無增穩 |

## 超燃衝壓點火條件

`scramjet: true` 只是允許點火，需同時滿足 Mach ≥ 3、高度 ≥ 18 km、動壓在走廊內、攻角與側滑不過大。
未點火時 `telemetry.scramjetInhibit` 會給原因（`MACH_LOW`、`ALTITUDE_LOW`、`Q_LOW`、`Q_HIGH`、`INLET_UNSTART`）。

## 模型的已知簡化

- 氣動導數原廠未公開，為工程推估；暗星與 F/A-37 為虛構機型，全部數據為設計值。
- 物理為平面地表加離心減重（導航以球面計算）；忽略慣性積、機體彈性與熱損傷（總溫只影響外觀）。
- 總溫採理想氣體公式，Mach 5 以上會高估。
- F/A-37 主翼轉動過程以兩種構型內插，未計入重心與氣動中心的瞬時移動。
- 樹木、建築與滑行客機沒有碰撞判定。
- 手機的體積雲較粗；幀數不足時會關閉樹木並降低解析度。
