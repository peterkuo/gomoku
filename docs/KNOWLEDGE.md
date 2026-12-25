# Gomoku（五子棋）專案知識庫

> 最後壓縮日期：2026-12-25
> 本檔為 `gomoku` 輕量版（MIT）專屬知識（壓縮後 ≤ 150 行、不抄錄全域規範）；跨棋種共通規範見 [KNOWLEDGE-TWO-PLAYER.md](../../webapp-kit/docs/KNOWLEDGE-TWO-PLAYER.md)。

## ⚠️ 待裁決衝突／待確認是否過時

- （待確認）同機雙人（`local`）模式目前保留即時悔棋，線上 P2P（`online`）已升級為 `undo_req`/`undo_res` 雙方同意制；若需同機雙人也強制跳出同意橫幅再拍板。

## 🎯 第一層：願景、憲法與真人原話（神聖不可動區）

> 僅在使用者明確拍板後才可增修或廢止；壓縮時不得自動刪除或改寫。任何 AI 接手前必先完整閱讀此區。

### 專案願景與「為什麼要做」
- 提供一款秒開、零外部相依、可離線遊玩且對齊 `xiangqi` 操作語言的 15×15 五子棋／連珠 PWA，兼顧自由規則與專業禁手對弈體驗。

### 🏛️ 不可動憲法原則
1. **純 JS 零外部相依＋MIT 授權**：本專案不納入 Rapfi NNUE 或任何 GPL 資產；重型 NNUE 引擎一律獨立於 `../gomoku-master`。
2. **雙規則精確分離（自由 vs 連珠禁手）**：自由規則五連以上即勝；連珠規則僅限黑棋受長連（6+）、雙四（含單一軸線同線雙四）、雙三禁手限制，且「精確成五」永遠優先於禁手判定，白棋無任何禁手。
3. **單向上游角色**：本專案為 `../gomoku-master` 的共用 UI 與 L1–L5 輕量 AI 上游；只允許大師版單向拉取，本專案不反向依賴大師版。

### 🗣️ 真人關鍵原話摘錄
- 2026-12（`TWO-PLAYER-GAME-SPEC.md` 棋類核心原則）：「我們提供，使用者可以不用；我們有了不提供，想要的使用者就覺得不貼心。一致的棋類體驗是重要的。」

## 💡 第二層：給人看的技術真相與決策依據（消滅 AI 黑盒）

- 2026-12-25｜純 JS 棋力天花板｜VCF 算殺上限 20 層，中盤複雜度不如 NNUE；因此維持輕量 MIT 秒開定位，世界冠軍級棋力由姊妹專案 `gomoku-master`（GPL-3.0-or-later）承接。
- 2026-12-25｜WebRTC P2P 限制｜零伺服器依賴免費 PeerJS Cloud 信令／STUN，嚴格對稱 NAT 環境可能無法直連，須誠實告知網路限制。
- 2026-12-25｜封存與離線靜態檢查限制｜`tools/history.mjs` 會強制驗證 `offline.html` 中每一處儲存呼叫均為 `localStorage.(getItem|setItem|removeItem)(`，且 `tools/verify.mjs` 禁止 `offline.html` 出現 `location.reload` 字串；因此全域逃生出口的重新載入必須由 `site.js` 注入 `window.__gomokuReload` 並以 `history.go(0)` 作離線降級。
- 2026-12-25｜下游同步相依性｜`ai.js` 會被 `gomoku-master` 同步為 `lite-ai.js`；修改介面或 `ai.js` 函式簽名時須保持相容，後續需至大師版單向同步。
- 2026-12-25｜線上悔棋相容性｜`v002` 起線上 P2P 改送 `undo_req`/`undo_res` 經雙方同意才悔棋，但仍相容接收既有 `undo` 訊息（供觀戰端與舊版轉播）。

## ⭐ 第三層：核心決策與踩坑解法（按重要度排序）

### 關鍵決策（為何這樣做）
- **VCF 算殺＋PVS／Zobrist TT 引擎（`ai.js`）**：固定 65,536 格 TypedArray 置換表（零 GC），L4–L6 具備最深 20 層 VCF 進攻與防守驗證，所有棋型評估遵守自由／連珠規則。
- **多候選評估與 `opponentLevel` 勝率換算**：`◎ 評估` 固定以最強 L6 引擎輸出前 3 佳落點徽章（含必勝標示），單人對戰依對手難度換算預期勝率。
- **R053 分享與乾淨網址策略（`v002`）**：主頁頂部保留彎箭頭 `#quickShareBtn` 開啟 `#shareDialog`（新增置頂「分享連結」優先呼叫 `navigator.share`，不支援時複製乾淨網址並顯示 1.8s 淡出 Toast），終局（勝／和）於狀態列顯示高動機「分享」短鍵；分享網址一律剝離 `lang`、`room` 等非必要參數與 `#hash`。
- **防禦性偏好設定（`gomoku.prefs`、`schemaVersion: 1`）**：單一 JSON 鍵包 `try/catch`，啟動自動遷移舊版 4 個獨立鍵並持久化 `showForbidden`，損毀 JSON 安全降級不白屏。
- **統一 Design Tokens 與 WCAG AA（`v002`）**：補齊 `--radius`、`--tap-min: 44px` 與 `@media (prefers-reduced-motion: reduce)`；將 `--muted` 由 `#6c655a` 微調為 `#5f584e`，消除 `#e7e2d5` 按鈕底色上的 AA 對比不足（`4.45:1 → 5.43:1`）。
- **CI 驗收策略（`v002`）**：`.github/workflows/verify.yml` 直接跑純 Node 靜態／單元／6 道稽核／突變測試與正式站 Pages 煙霧確認，零額外 npm 依賴風險。

### 踩坑與解法（防重踩）
- **連珠同線雙四（`M08`）**：單一軸線可能形成兩個獨立衝四（如 `X_XXX_X` 落中央變同線雙四），禁手偵測必須計「獨立成五點數」而非只數方向數。
- **`navigator.share` 取消誤觸下載**：原本 `shareBoardBtn` 的空 `catch {}` 會在系統分享面板按取消（`AbortError`）時誤觸 PNG 下載；已改為忽略 `AbortError`。
- **裸寫 `localStorage` 觸發封存失敗**：連註解中出現裸字 `localStorage` 都會讓 `tools/history.mjs` 拋錯；僅能寫成 `localStorage.(getItem|setItem|removeItem)(`。
- **桌面側欄觸控高度 44px 擠壓**：右欄由 `17.5rem` 放寬為 `18.5rem`，避免 `44×44px` 分享／說明鍵擠壓難度與語系下拉選單。

## 📥 第四層：近期討論收件區（待壓縮）

（目前清空；`v002` R2 規範升級、UI 打磨、CI 與 `v001` 封存已沉澱至第二、三層）
