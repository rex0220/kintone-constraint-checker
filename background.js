/**
 * 🦊 kintone App Meister Ray's Work
 * Background Service Worker
 * ツールバーアイコンのクリックで checker.js を kintone ページに注入する。
 */
// kintone が動作するドメイン（cybozu.com / cybozu.cn / kintone.com とそのサブドメイン）
const KINTONE_DOMAINS = ["cybozu.com", "cybozu.cn", "kintone.com"];

const isKintoneUrl = (url) => {
  try {
    const host = new URL(url).hostname;
    return KINTONE_DOMAINS.some((d) => host === d || host.endsWith("." + d));
  } catch {
    return false;
  }
};

chrome.action.onClicked.addListener((tab) => {
  if (!chrome.scripting) return;

  // kintone のドメインでのみ実行
  if (tab.url && isKintoneUrl(tab.url)) {
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["checker.js"],
      world: "MAIN" // ページ側の kintone オブジェクトにアクセスするため MAIN world で実行する
    }).catch((err) => {
      console.error("🦊 レイ: スクリプトの注入に失敗しました:", err);
    });
  } else {
    // Service Worker では alert が使えない。この警告は chrome://extensions の Service Worker コンソールに出る
    console.warn("🦊 レイ: kintone（cybozu.com / cybozu.cn / kintone.com）の画面を開いた状態で、ブラウザ右上の拡張機能アイコンをクリックしてくださいね！\n🦊 Ray: Please open a kintone page (cybozu.com / cybozu.cn / kintone.com) and then click the extension icon at the top right of your browser!");
  }
});