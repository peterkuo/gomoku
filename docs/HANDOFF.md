# Gomoku（五子棋）專案交接現況

> 最後更新：2026-12-25｜現行版本：`v002`｜授權：`MIT`
> 正式站：https://peterkuo.github.io/gomoku/
> 閱讀順序：`AGENTS.md` → `docs/HANDOFF.md` → `docs/KNOWLEDGE.md` → `../webapp-kit/docs/KNOWLEDGE-TWO-PLAYER.md`

## 目前狀態

- **已完成（`v001` 核心）**：15×15 五子棋（支援 **自由規則** 與 **連珠禁手規則**）、純 JS VCF/PVS＋Zobrist TT AI（L1–L6、含 `opponentLevel` 預期勝率換算）、名局打譜、擺殘局、完整存／讀棋譜、18 語系、WebRTC 線上對戰＋觀戰、獨立分享／QR 視窗與單檔 `offline.html`。
- **已完成（`v002` R2 規範升級與 UI 打磨）**：
  - 四層 `docs/KNOWLEDGE.md`（對齊 `webapp-kit` `d6540e5`，精簡 ≤ 150 行）。
  - 防禦性偏好儲存 `gomoku.prefs`（`schemaVersion: 1`、自動遷移舊鍵、持久化 `showForbidden`、損毀 JSON 安全降級）。
  - 全域 `error` / `unhandledrejection` 逃生出口 `#errorEscape`（提供「重設設定／重新載入／關閉」，`offline.html` 不含 `location.reload`）。
  - Open Graph meta 標籤（`og:type`、`og:title`、`og:description`）。
  - CSS Design Tokens（`--radius`、`--tap-min: 44px`、`--muted: #5f584e` 達全對比 WCAG AA ≥ 4.5:1）、主要觸控區 ≥ 44×44px、細膩 hover/active/框線質感、`prefers-reduced-motion: reduce`。
  - R053 分享升級：頂部 `#quickShareBtn` 開啟 `#shareDialog`（新增置頂 `#shareLinkBtn` 呼叫 `navigator.share` 並降級複製乾淨網址）、終局顯示 `#shareGameBtn` 短鍵、剝離非必要 URL 參數與 `#hash`、修正取消分享誤下載 PNG（`AbortError`）、1.8s 淡出 Toast。
  - 快捷鍵 `?` 開啟說明、`Esc` 關彈窗／清除 Toast、`Ctrl/⌘+S` 下載離線單檔。
  - 線上 P2P 悔棋改走 `undo_req`/`undo_res` 雙方同意橫幅（保留舊版 `undo` 相容接收）。
  - 18 語系補齊 11 個新鍵；新增 `.github/workflows/verify.yml` CI；修復 `tools/audit-mutation.mjs` 的 `M11` 目標字串漂移；已封存 `v001` 至 `history/v001.html`。
- **公開清單（`webApps`）**：本輪依協調者指示未修改，待協調者統一批次同步版號至 `v002`。

## 常用指令

```powershell
# 編版、封存舊版與建置單檔離線版
node tools/prepare-preview.mjs
node tools/offline.mjs

# 靜態、單元、6 道稽核與分級校準
node --test tools/verify.mjs tests/gomoku.test.mjs
node tools/audit-gomoku.mjs
node tools/audit-mutation.mjs
node tools/calibrate-levels.mjs

# 本機／區網預覽（預設 http://127.0.0.1:4173/）
node tools/preview.mjs
node tools/preview.mjs --lan <LAN_IP>
```

## 已測項目與結果

- 靜態與離線測試（`tools/verify.mjs`＋`tests/gomoku.test.mjs`）：**32/32 PASS**。
- 6 道稽核（`tools/audit-gomoku.mjs`）：**100% PASS**（1,600 局／117,948 手／514 禁手、40/40 對稱、36/36 戰術、8 故障注入）。
- 突變測試（`tools/audit-mutation.mjs`）：**12/12 KILLED (100%)**。
- 無頭 Edge CDP 煙霧測試：桌面 `1280×800` 與手機 `390×844` 零水平溢位、0 `console.error`/`pageerror`/失敗請求、`v002`、OG 標籤、觸控 ≥ 44×44px、落子＋AI 回應、R053 分享＋1.8s Toast 淡出、`?`/`Esc` 快捷鍵、`gomoku.prefs`（`schemaVersion: 1`）重整還原與損毀 JSON 降級、全域錯誤逃生出口 `#errorEscape`、終局 `#shareGameBtn`、QR SVG 渲染、`file://` 離線單檔與 `history/v001.html` 封存檔皆 PASS。

## 已知限制

- 純 JS 引擎 VCF 算殺上限為 20 層；若需世界冠軍級棋力請改用姊妹專案 `gomoku-master`（GPL-3.0-or-later）。
- WebRTC P2P 依賴公開免費信令／STUN，嚴格對稱 NAT 環境可能無法直連。
- 同機雙人（`local`）模式目前保留即時悔棋，尚未強制跳出雙方同意確認。

## 下一步

1. 由協調者批次同步 `webApps` 公開清單版號至 `v002`，並確認 GitHub Actions CI 與 Pages 線上版號 `v002`、`history/v001.html`。
2. 實機（iOS／Android）複驗 `44px` 觸控目標、分享面板取消不誤下載、終局分享短鍵、線上 P2P 雙方同意悔棋與斷網重開。
3. 確認是否要將同機雙人（`local`）悔棋也改為非阻塞同意橫幅。
4. 後續若更新共用介面或 `ai.js`，記得至 `../gomoku-master` 執行 `node tools/sync-ui.mjs` 單向同步。
