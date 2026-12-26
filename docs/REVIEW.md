# 產品評審團審查意見：`gomoku`

> 修繕進度：已於 v003 完成 Top 3 與關鍵 Bug 修繕
> 審閱日期：2026-12-26｜審閱模式：多觀點產品評審團（唯讀審閱，未修改任何程式碼）
> 綜合評分：**82 / 100**（🟡 75-89 堪用待打磨）｜美學 86 · 介面合理性 76 · 極簡 78 · 傳播 83 · 護城河 84
> 一句總評：20 層 VCF 算殺與連珠禁手引擎已是精品級，但「落子先算評估再畫盤」的 2 秒 UI 凍結、手機 21px 裸點誤觸與頂欄塞進語系選單，拖累了實際對弈手感。

---

## 1. 一句總評與五維短評

**總評（82 / 100 · 🟡 75-89 堪用待打磨）**：底層工程極紮實（20 層 VCF 算殺、同線雙四禁手、12/12 突變測試全殺、WebRTC 雙方同意悔棋），但主執行緒在「落子重繪前」同步跑最長 2.2 秒的局面評估，加上手機端 15×15 裸點觸控無防誤觸設計、頂欄塞進低頻語系選單，讓實際對弈手感輸給了它的引擎規格。

| 審查維度 | 分數 | 一句短評 |
| --- | :---: | --- |
| 🎨 美學與質感 | **86** | 溫潤紙張 `#f4f1e8` 與杉木 SVG 棋盤有日用品高級感，但窄屏頂欄易折行且匯出 PNG 拿掉最後一手圓點反而不利讀盤。 |
| 🖐️ 互動與合理性 | **76** | `renderAll()` 先算 `refreshEval()` 再畫棋盤造成 1–2 秒假死；手機 21px 交叉點缺預覽確認，狀態列 `.mini-pill` 僅 24px 高。 |
| ✂️ 80/20 極簡度 | **78** | 棋盤與底部操作列克制，但 `#language` 霸佔頂欄空間，且 `#modesDialog` 內「存／讀棋譜」與「分享與棋譜」選項重複。 |
| 🚀 傳播與分享 | **83** | R053 雙軌（頂部 `#quickShareBtn`＋終局 `#shareGameBtn`）、乾淨網址與 4 碼 P2P 觀戰設計優異，缺戰績／殘局破解卡片感。 |
| 🛡️ 差異化護城河 | **84** | 零外部相依純 JS 20 層 VCF＋精確連珠禁手＋17 局名局猜手與即時接手對打，是同類網頁五子棋少見的完整訓練閉環。 |

---

## 2. 七問直擊

### 1. 賣點是什麼？誰在什麼情境下最受益？
- **核心賣點**：免登入、零廣告、離線單檔可用的 **雙規則（自由＋真・連珠禁手）五子棋訓練與對戰器**，強在「20 層 VCF 算殺 + 盤面即時勝率徽章（`◎`） + 17 局經典珠型猜手／接手複盤 + 4 碼 P2P 對戰觀戰」。
- **最受益族群**：想認真練連珠開局（花月、蒲月）與算殺的中高階玩家，或通勤想離線開一盤高品質純淨五子棋、偶爾用 QR 碼揪朋友面對面／遠端下一盤的人。
- **誠實挑毛病**：與姊妹作 `gomoku-master`（重型 NNUE 世界冠軍級）相比，本案定位是「輕量秒開 MIT 版」，但首屏並沒有讓玩家一眼感受到「它最強的是 VCF 算殺＋禁手雷達＋名局猜手」；若只看預設畫面（`Lv.3`＋自由規則），和一般極簡五子棋差距不夠銳利。

### 2. 操作方式與介面配置合理、最佳化了嗎？
動線整體對齊 `xiangqi` 兩欄／單欄規範，但有 **4 個影響體感的真實破綻**：
1. **嚴重的同步阻塞卡頓（`app.js` `renderAll()`）**：開啟 `◎ 評估`（`#evalBtn`）後，每次落子呼叫 `renderAll()` 會**先**執行同步的 `refreshEval()`（`Deep` 佔 1100ms、`Maximum` 佔 2200ms），**之後才執行 `renderBoard()`**！結果玩家點擊棋盤後，連自己剛下的那顆棋都得等 1～2 秒畫面凍結後才出現；若輪到 AI Lv.6（又阻塞 880ms）再接下一次 `refreshEval()`，等於每回合凍結近 3 秒。
2. **手機 15×15 裸點誤觸風險高**：在 390px 手機螢幕上，`#boardSvg` 寬度約 340px，每格 `STEP` 僅約 **21–22px**，而 `handleCellClick()` 是 `click` 直接落子、毫無預覽準心或「點選確認」機制。在連珠禁手或緊湊對攻局，手指稍偏就下錯交叉點（P2P 還得發 `undo_req` 求對方同意）。
3. **狀態列缺少「我方執色」與 24px 微型觸控破口**：單人對 AI 模式下，`#turnDot` 只顯示「現在輪到誰」，沒明確標示「你執黑／你執白」。按 `⇅ 換邊`（`#swapBtn`）或新開局選執白時，使用者常得靠猜或等 AI 走完才確認自己顏色。此外，`.mini-pill`／`.mini-sel`（`#forbiddenToggleBtn`、`#resumeAiBtn`、`#backToStudyBtn`、`#shareGameBtn`、`#localAssistSelect`）在 `style.css` 設為 `min-height: 24px`，明顯低於規範要求的 `--tap-min: 44px`。
4. **桌機／手機寬高計算硬寫 magic number**：手機版 `.board-wrap` 用 `calc(100dvh - ... - 204px)` 硬扣固定高度；當 `.topbar` 在窄螢幕折行成兩排、或 `.action-bar.eval-open` 展開 `#evalStrengthSelect`、或 `#pvpConsentBanner` 彈出時，`204px` 會不夠扣，因 `body { overflow: hidden }` 而壓縮棋盤空間。

### 3. KISS 了嗎？最簡了嗎？
主畫面維持了棋類憲法的克制，但仍有 **3 處可立即減法**：
1. **`#language` 不該常駐 `.topbar`**：語言切換屬於「裝好後幾乎不再改」的超低頻設定，卻永久佔據 `.topbar` 寶貴寬度（`max-width: 8rem`），害 `#modeBadge`（`單人對戰 AI · 自由規則`）、`v002 by TaiOne`、`#levelSelect` 在 390px 手機極易折行。應收進 `#helpDialog` 頂端或「模式」內。
2. **`#modesDialog` 選項與 `#ioDialog`／`#shareDialog` 功能重疊**：`#modesDialog` 第 5 項「存／讀棋譜（`#ioModeBtn`）」和第 6 項「分享與棋譜（`#notationModeBtn`）」都各自放了「複製棋譜（`#ioCopyMovesBtn` / `#copyNotationBtn`）」與「複製局面連結（`#ioCopyUrlBtn` / `#copyShareUrlBtn`）」，而且頂欄早已有獨立的 `#quickShareBtn` 打開 `#shareDialog`！從 `#modesDialog` 移除重複的 `#notationModeBtn`（將純匯出／匯入留在 `#ioDialog`，社群與 QR 分享統一走頂欄 `#quickShareBtn`），認知負擔立刻少一層。
3. **工程師腔與重複資訊**：`#shareDialog` 的 `#shareBoardBtn` 文案寫「Export crisp PNG board with position link」、`#ioImportBtn` 的提示直接寫 `(?pos= / ?m=)` 這種 URL Query 參數名，對一般棋友偏工程師腔，可改為更直覺的口語（「貼上棋譜或分享連結」）。

### 4. 有達到預期的目標嗎？
- **對照 `README.md` 與 `docs/HANDOFF.md`**：95% 宣稱皆有實碼支撐（18 語系、17 局名局、擺殘局、P2P 觀戰、`undo_req/undo_res` 同意制、`gomoku.prefs` 容錯遷移、`#errorEscape` 逃生出口、1.8s Toast、WCAG AA `--muted`），工程誠信度非常高。
- **唯二的明顯落差**：
  1. `HANDOFF.md` 宣稱「主要觸控區 ≥ 44×44px」，但狀態列所有功能鍵（`.mini-pill`、`#forbiddenToggleBtn`、`#shareGameBtn`、`#localAssistSelect`）實測只有 `24px` 高，棋譜列表 `.move-chip` 也只有 `26px`。
  2. `README.md` 主打「calm, snappy」，但 `evalOn` 開啟時的同步運算阻塞（`renderAll()` 先算後畫）讓操作手感實際上是卡頓的；另外同機雙人（`local`）模式悔棋與電腦輔助開關仍缺乏防止單方偷看／偷悔的輕量保護（`HANDOFF.md` 也列為待決）。

### 5. 有更好的做法嗎？（跳脫現狀的結構升級）
1. **「先畫棋子、再排程評估（或移入 Web Worker）」**：把 `renderAll()` 拆開，點擊落子立刻同步繪製棋子與最後一手標記、更新狀態列為「評估中…」，再用 `requestAnimationFrame` + `setTimeout(0)`（或零依賴 inline Blob Worker / `offline.html` 相容函式字串）非同步計算 `AI.evaluateMoves()`，徹底消除 1–2 秒假死。
2. **手機端加入「雙擊確認／指腹放大預覽（Tap-to-Preview）」**：在粗指針裝置（`@media (pointer: coarse)`）提供可選（預設開啟或一鍵切換）的「點擊預覽虛線框 → 再點同格落子」或手指偏移預覽圈，解決 15×15 棋盤 21px 誤觸痛點，同時不拖慢桌機滑鼠單擊流。
3. **強化 PNG 分享圖的可讀性與成就感**：在 `app.js` 的 `renderBoard()` 中，將最後一手圓點拿掉 `data-share-omit="1"`（保留勝利黃金連線），讓匯出的棋盤截圖一眼看得出「最後下在哪、誰五連」，遠比空白一盤黑字白子更有討論度與傳播力。

---

## 3. 六大評審犀利點評

- **🎨 美學與視覺總監**：Muji 暖米色與杉木漸層的氣質是整個作品集前段班，但 `.topbar` 塞太多東西在 390px 手機折行時破壞了呼吸感；還有 `renderBoardPngFile()` 頁尾還在用舊色票 `#6c655a` 而非 `#5f584e`，且把最後一手標記從分享圖刪掉是美中不足。
- **🖐️ 互動與介面合理性審查員**：`renderAll()` 先跑 2.2 秒的 `refreshEval()` 才跑 `renderBoard()` 是明確的互動缺陷——使用者點下去棋盤卻沒反應，會以為沒點到而連點兩下！加上狀態列 `#forbiddenToggleBtn`、`.mini-pill` 只有 24px 高、手機格子只有 21px，觸控人體工學必須補課。
- **✂️ 80/20 減法極簡師**：把 `#language` 拔出 `.topbar` 塞進 `#helpDialog`，再把 `#modesDialog` 裡跟頂部 `#quickShareBtn` 重複的 `#notationModeBtn` 砍掉，首屏與選單馬上乾淨兩成；工程師腔 `?pos= / ?m=` 也該擦掉。
- **🚀 病毒傳播與分享顧問**：R053 終局亮出 `#shareGameBtn` 非常聰明，但截圖少了「最後一手紅／黃點」跟「第幾手破解／幾手分勝負」的精簡戰報小標，朋友收到 PNG 只看得到一堆棋子，接不住「你看我這手四三絕殺」的炫耀慾。
- **😈 魔鬼代言人**：你做了超強的 20 層 VCF 和同線雙四，結果一般人點進來預設開的是 `Free-style` + `Lv.3`，第一盤沒開 `◎` 也沒看名局，體感上就只是一副「不能悔棋太久、手機格子又小」的普通五子棋——最貴的引擎根本沒在首局亮出來。
- **🎯 領域／目標族群專家**：17 局連珠經典開局＋猜下一手＋隨時接手打 AI（還能 `↩ Back to study` 回到原譜）非常對連珠迷胃口；唯獨單人對 AI 時狀態列看不到「我方執黑／白」，以及 `local` 雙人模式沒像 `online` 一樣有悔棋確認，對認真對弈者稍嫌鬆散。

> ⚡ **評審團觀點衝突處**
> 1. **手機防誤觸確認 vs 桌機／休閒極簡**：🖐️ 互動審查員主張手機端 15×15 必加「預覽→確認落子」，✂️ 極簡師反對增加第二步點擊摩擦；**共識解**：僅在 `pointer: coarse` 預設提供輕量預覽圈（或放進「？」內的開關），桌機維持一鍵秒落。
> 2. **選單精簡 vs 棋類憲法完整度**：✂️ 極簡師建議砍掉 `#modesDialog` 內的 `#notationModeBtn`，🎯 領域專家擔心愛複盤的玩家找不到匯出；**共識解**：保留 `#ioModeBtn`（「存／讀棋譜」含複製棋譜、下載 `.txt`、匯入），將純社群分享收斂到頂部 `#quickShareBtn` 單一入口，零功能損失。

---

## 4. 🏆 Top 3 最該改的高槓桿升級建議

1. **【投入小 × 爽度極高】拆分 `renderAll()` 繪製與評估時序，消除落子凍結**
   - **問題位置**：`app.js` `renderAll()`（約第 762 行）同步先跑 `refreshEval()`（最多凍結 2,200ms）才畫 `renderBoard()`。
   - **改法**：落子後立即執行 `updateStatus()` + `renderMoveLog()` + `renderBoard()`（即時呈現新棋子），若 `evalOn` 為真則顯示輕量「評估中…」狀態並以 `setTimeout(..., 0)` 非同步執行 `refreshEval()` 後重疊繪製徽章；進階可將 `GomokuAI` 封裝為零外部檔案的 inline Blob Worker（確保 `offline.html` 仍可單檔執行）。
2. **【投入小 × 質感大升】頂欄減法（移走 `#language`）＋移除 `#modesDialog` 重複項**
   - **問題位置**：`index.html` `.topbar` 內的 `<select id="language">`，以及 `#modesDialog` 內的 `#notationModeBtn`。
   - **改法**：將 `#language` 移入 `#helpDialog` 頂端（與離線／版本資訊同區），讓 `.topbar` 在 390px 手機保持單行不折行（`#levelSelect`、`#quickShareBtn`、`#help` 充裕呼吸）；同步移除 `#modesDialog` 重複的 `#notationModeBtn`，並將 `#ioImportHint` 的 `(?pos= / ?m=)` 改為白話說明。
3. **【投入小 × 觸控與分享雙贏】補齊 44px 狀態列觸控、我方執色提示與 PNG 最後一手標記**
   - **問題位置**：`style.css` `.mini-pill` / `.mini-sel`（`min-height: 24px`）、`app.js` `updateStatus()`、`app.js` `renderBoard()` 第 445 行 `data-share-omit="1"`。
   - **改法**：將 `.mini-pill`、`.mini-sel` 的可點擊高度提升至 `min-height: 36px～44px`（至少包覆透明觸控熱區）；單人對戰在 `#statusText` 或 `#modeBadge` 清楚標示「你執黑／你執白」；移除 `lastMove` 圓點的 `data-share-omit="1"` 並將 PNG 頁尾文字色票統一為 `--muted`（`#5f584e`），讓分享出去的棋盤圖直接看得懂戰況。

---

## 5. 💎 最值得保留、千萬別改壞的原亮點

- **R053 分享禮貌與細節處理**：頂部 `#quickShareBtn` + 終局才出現的 `#shareGameBtn`，主動剝離 `lang`/`room`/`#hash`、修掉 `AbortError` 誤下載 PNG、1.8s 淡出 Anchored `#appToast`，是全工作區數一數二成熟的分享實作。
- **連珠禁手引擎與 6 道自動化稽核**：含同線雙四（`M08`）與精確成五優先判定、1,600 局參考模型比對、12/12 突變測試與 `gomoku.prefs` 損毀 JSON 安全降級＋`#errorEscape` 逃生機制，千萬不能因為改 UI 動到 `engine.js` 的精確度。
- **「名局猜手 → 接手對戰 → 一鍵返回棋譜」學習閉環**：`#studyGuessBtn` 搭配 `#studyTakeoverBtn` 與 `#backToStudyBtn`，讓學開局／殘局跟對打自然串聯，是五子棋品類極具粘著度的設計。
- **WebRTC P2P 雙方同意制與 8 人觀戰**：`undo_req`/`undo_res` 與 `assist_req`/`assist_res` 橫幅協調機制兼顧禮貌與防作弊，且保留舊版 `undo` 相容觀戰廣播。

---

## 6. 📋 給開發窗口的討論起手式（精準改版指令）

> 我們剛完成 `gomoku`（`v002`）的深度產品與程式碼體檢，核心引擎與六道稽核非常穩固，接下來請優先討論並排程以下 3 項高槓桿體感升級（改動聚焦於 `index.html`、`style.css`、`app.js`，不動 `engine.js` 核心規則）：
> 1. **消除 `◎ 評估` 落子凍結**：目前 `app.js` 的 `renderAll()` 會同步先跑完 `refreshEval()`（`Deep` 1.1s / `Maximum` 2.2s）才畫 `renderBoard()`，導致玩家落子當下棋盤假死。請改為「先同步畫出新棋子與狀態 → 再非同步（`setTimeout` 或 `offline.html` 相容 inline Worker）計算並補畫評估徽章」。
> 2. **頂欄與選單 80/20 瘦身**：將超低頻的 `#language` 選單從 `.topbar` 收進 `#helpDialog`（釋放手機 390px 頂欄空間避免折行擠壓棋盤）；移除 `#modesDialog` 中與 `#quickShareBtn`／`#ioDialog` 重複的 `#notationModeBtn`，並將 `.mini-pill`／`.mini-sel` 觸控熱區拉高以貼近 `44px` 目標。
> 3. **補齊「我方執色標示」＋「分享 PNG 保留最後一手標記」＋手機防誤觸評估**：在 `AI` 模式狀態列明示人類執黑或執白；移除 `renderBoard()` 最後一手圓點的 `data-share-omit="1"`（同步將 `renderBoardPngFile` 頁尾色票對齊 `#5f584e`）；同時確認是否要在手機觸控端（`pointer: coarse`）為 15×15 棋盤加上可切換的「點選預覽確認」及為 `local` 雙人補上悔棋同意橫幅。
