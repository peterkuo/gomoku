# Gomoku（五子棋）專案交接現況

> 最後更新：2026-12-25｜現行版本：`v001`｜授權：`MIT`
> 正式站：https://peterkuo.github.io/gomoku/
> 閱讀順序：`AGENTS.md` → `docs/HANDOFF.md` → `docs/KNOWLEDGE.md` → `../webapp-kit/docs/KNOWLEDGE-TWO-PLAYER.md`

## 目前狀態

- **已完成**：15×15 五子棋（支援 **自由規則** 與 **連珠禁手規則**：黑棋長連／雙四含同線雙四／雙三禁手與精確成五優先、白棋無禁手）、純 JS VCF/PVS＋Zobrist TT AI（L1–L6、含 `opponentLevel` 預期勝率換算）、名局打譜、擺殘局、18 語系、WebRTC 線上對戰＋觀戰、獨立分享／QR 視窗與單檔 `offline.html`。
- **驗收狀態**：6 道稽核全通過（詳見 `AUDIT_REPORT.md`）；`verify.mjs`＋`gomoku.test.mjs` 全綠燈。

## 常用指令

```powershell
# 建置單檔離線版與驗證
node tools/offline.mjs
node --test tools/verify.mjs tests/gomoku.test.mjs

# 6 道稽核與 L1–L6 分級校準
node tools/audit-gomoku.mjs
node tools/audit-mutation.mjs
node tools/calibrate-levels.mjs

# 本機／區網預覽（預設 http://127.0.0.1:4173/）
node tools/preview.mjs
node tools/preview.mjs --lan <LAN_IP>
```

## 已知限制

- 純 JS 引擎 VCF 算殺上限為 20 層，深層無禁／連珠中盤細膩度不如 NNUE；若需世界冠軍級棋力請改用姊妹專案 `gomoku-master`（GPL-3.0-or-later）。
- WebRTC P2P 依賴公開免費信令／STUN，嚴格對稱 NAT 環境可能無法直連。

## 下一步

1. GitHub Pages 上線後於 iOS／Android 實機檢驗 15×15 盤面觸控落子精度、禁手 `✕` 標示與斷網重開。
2. 確認 GoatCounter `/gomoku/` 正式站收件，並於 `webApps` 公開目錄同步登錄。
3. 後續更新共用介面或 `ai.js` 後，記得至 `../gomoku-master` 執行 `node tools/sync-ui.mjs` 單向同步。
