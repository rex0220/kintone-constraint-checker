/**
 * 🦊 kintone App Meister Ray's Work
 * kintone 既存レコード制約チェッカー
 *
 * background.js から kintone ページの MAIN world に注入されて実行される。
 * アプリの全レコードを取得し、必須・数値上下限・文字数制限の違反を
 * ダイアログに表示（先頭50件）、全件は CSV でダウンロードできる。
 */
(async () => {
  // 二重起動ガード: チェック実行中に拡張アイコンが再クリックされても並走させない
  if (window.__rayConstraintCheckerRunning) return;

  if (typeof kintone === 'undefined' || !kintone.app || !kintone.app.getId()) {
    alert('🦊 レイ: kintoneのアプリ画面（一覧や詳細など）で実行してくださいね！\n🦊 Ray: Please run this on a kintone app screen (record list, record details, etc.)!');
    return;
  }

  // UI言語: kintoneのユーザー言語設定が日本語なら日本語、それ以外（取得失敗を含む）は英語
  const isJa = (() => {
    try {
      return kintone.getLoginUser().language === 'ja';
    } catch {
      return false;
    }
  })();

  const T = isJa ? {
    confirmTitle: '🦊 データ制約チェックの開始',
    confirmMsg: (appId) => `アプリ (ID: ${appId}) の既存レコードを一斉チェックします。\n必須項目や数値上限・文字数エラーを洗い出し、この画面にリストアップします。よろしいですか？`,
    btnCancel: 'キャンセル',
    btnStart: 'チェックを開始する',
    btnClose: '内容を確認しました',
    loadingMsg: '🦊 私がデータを細かく確認しています。少々お待ちください...',
    errRequired: '必須項目ですが空です',
    blankValue: '空値',
    errBelowMin: (min) => `下限値（${min}）未満`,
    errAboveMax: (max) => `上限値（${max}）超過`,
    errBelowMinLen: (n) => `最小文字数（${n}文字）未満`,
    errAboveMaxLen: (n) => `最大文字数（${n}文字）超過`,
    charCount: (n) => `${n}文字`,
    tableRowLabel: (table, row, field) => `${table} ${row}行目「${field}」`,
    cleanTitle: '🎉 チェック完了！データは綺麗です',
    cleanMsg: (total) => `合計 ${total} 件のレコードを検査しました。\n現在のフィールド制約に違反しているデータは1件もありませんでした！素晴らしい運用品質です！`,
    errorTitle: '⚠️ 制約エラーを検出しました',
    summary: (total, errCount, displayCount) => `合計 ${total} 件中、【${errCount} 件】の制約違反を発見しました。\n※このダイアログには先頭 ${displayCount} 件まで表示します。\n\nデータ修正の参考にしてくださいね。\n\n--- ⚠️ 違反データ明細 (先頭 ${displayCount} 件) ---\n`,
    itemLine: (no, err) => `${no}. レコードID ($id): ${err.recordNo}\n  └ フィールド: 「${err.label}」\n  └ 内容: ${err.errMsg} (現在の状態: ${err.current})\n\n`,
    moreLine: (errCount) => `...他、合計 ${errCount} 件のエラーがあります（「CSVをダウンロード」ボタンで全件を保存できます）\n`,
    btnCsv: 'CSVをダウンロード',
    csvHeaders: ['レコードID($id)', 'フィールド', 'エラー内容', '現在の状態'],
    fatalConsole: '🦊 レイ: チェック中にエラーが発生しました。',
    fatalAlert: 'エラーが発生しました。コンソールのログを確認してください。'
  } : {
    confirmTitle: '🦊 Start Data Constraint Check',
    confirmMsg: (appId) => `This will check all existing records in app (ID: ${appId}).\nIt detects missing required fields, number range violations, and text length violations, and lists them on this screen. Continue?`,
    btnCancel: 'Cancel',
    btnStart: 'Start Check',
    btnClose: 'OK, got it',
    loadingMsg: '🦊 Checking your data carefully. Please wait...',
    errRequired: 'Required field is empty',
    blankValue: '(empty)',
    errBelowMin: (min) => `Below minimum value (${min})`,
    errAboveMax: (max) => `Exceeds maximum value (${max})`,
    errBelowMinLen: (n) => `Below minimum length (${n} chars)`,
    errAboveMaxLen: (n) => `Exceeds maximum length (${n} chars)`,
    charCount: (n) => `${n} chars`,
    tableRowLabel: (table, row, field) => `${table} (row ${row}) "${field}"`,
    cleanTitle: '🎉 Check Complete! Your Data Is Clean',
    cleanMsg: (total) => `Checked ${total} records in total.\nNo records violate the current field constraints. Excellent data quality!`,
    errorTitle: '⚠️ Constraint Violations Detected',
    summary: (total, errCount, displayCount) => `Found [${errCount}] constraint violations out of ${total} records.\n* This dialog shows the first ${displayCount} items only.\n\nUse this list as a reference for fixing your data.\n\n--- ⚠️ Violation Details (first ${displayCount} items) ---\n`,
    itemLine: (no, err) => `${no}. Record ID ($id): ${err.recordNo}\n  └ Field: "${err.label}"\n  └ Issue: ${err.errMsg} (current: ${err.current})\n\n`,
    moreLine: (errCount) => `...and more — ${errCount} violations in total (use the "Download CSV" button to save the full list)\n`,
    btnCsv: 'Download CSV',
    csvHeaders: ['Record ID ($id)', 'Field', 'Issue', 'Current Value'],
    fatalConsole: '🦊 Ray: An error occurred during the check.',
    fatalAlert: 'An error occurred. Please check the Console log for details.'
  };

  const appId = kintone.app.getId();
  const overlayId = 'ray-custom-overlay';

  // 前回実行時のモーダルやローディングが残っていれば除去
  const oldOverlay = document.getElementById(overlayId);
  if (oldOverlay) oldOverlay.remove();
  const oldLoading = document.getElementById('ray-custom-loading');
  if (oldLoading) oldLoading.remove();

  // 汎用モーダル作成関数（extraButton: {label, onClick} を渡すと閉じない追加ボタンを左側に表示）
  const showModal = (title, message, isConfirm = false, extraButton = null) => {
    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.id = overlayId;
      overlay.style = 'position:fixed; z-index:999999; top:0; left:0; width:100vw; height:100vh; background:rgba(0,0,0,0.5); display:flex; justify-content:center; align-items:center; font-family:sans-serif;';

      const box = document.createElement('div');
      box.style = 'background:white; padding:25px; border-radius:12px; max-width:600px; width:90%; max-height:80vh; display:flex; flex-direction:column; box-shadow:0 10px 25px rgba(0,0,0,0.2);';

      const titleEl = document.createElement('h3');
      titleEl.style = 'margin:0 0 15px 0; color:#333; border-bottom:2px solid #3498db; padding-bottom:10px; display:flex; align-items:center;';
      titleEl.innerText = title;

      const contentEl = document.createElement('div');
      contentEl.style = 'flex:1; overflow-y:auto; white-space:pre-wrap; color:#444; font-size:14px; line-height:1.6; margin-bottom:20px; max-height:50vh; padding-right:5px;';
      contentEl.innerText = message;

      const btnArea = document.createElement('div');
      btnArea.style = 'display:flex; justify-content:flex-end; gap:10px;';

      if (extraButton) {
        const extraBtn = document.createElement('button');
        extraBtn.style = 'background:#e67e22; color:white; border:none; padding:10px 20px; border-radius:6px; cursor:pointer; font-weight:bold; margin-right:auto;';
        extraBtn.innerText = extraButton.label;
        extraBtn.onclick = extraButton.onClick;
        btnArea.appendChild(extraBtn);
      }

      if (isConfirm) {
        const cancelBtn = document.createElement('button');
        cancelBtn.style = 'background:#bdc3c7; color:white; border:none; padding:10px 20px; border-radius:6px; cursor:pointer; font-weight:bold;';
        cancelBtn.innerText = T.btnCancel;
        cancelBtn.onclick = () => { overlay.remove(); resolve(false); };
        btnArea.appendChild(cancelBtn);

        const startBtn = document.createElement('button');
        startBtn.style = 'background:#3498db; color:white; border:none; padding:10px 20px; border-radius:6px; cursor:pointer; font-weight:bold;';
        startBtn.innerText = T.btnStart;
        startBtn.onclick = () => { overlay.remove(); resolve(true); };
        btnArea.appendChild(startBtn);
      } else {
        const closeBtn = document.createElement('button');
        closeBtn.style = 'background:#2ecc71; color:white; border:none; padding:10px 25px; border-radius:6px; cursor:pointer; font-weight:bold;';
        closeBtn.innerText = T.btnClose;
        closeBtn.onclick = () => { overlay.remove(); resolve(true); };
        btnArea.appendChild(closeBtn);
      }

      box.appendChild(titleEl);
      box.appendChild(contentEl);
      box.appendChild(btnArea);
      overlay.appendChild(box);
      document.body.appendChild(overlay);
    });
  };

  // 1. 開始確認ダイアログ
  const isConfirmed = await showModal(T.confirmTitle, T.confirmMsg(appId), true);

  if (!isConfirmed) return;

  window.__rayConstraintCheckerRunning = true;

  // 2. ローディング表示
  const loadingEl = document.createElement('div');
  loadingEl.id = 'ray-custom-loading';
  loadingEl.style = 'position:fixed; z-index:999999; top:0; left:0; width:100vw; height:100vh; background:rgba(255,255,255,0.7); display:flex; justify-content:center; align-items:center;';
  loadingEl.innerHTML = `
    <div style="text-align: center;">
      <div class="ray-spinner"></div>
      <div style="margin-top: 15px; color: #3498db; font-weight: bold; font-family: sans-serif;"></div>
    </div>
    <style>
      .ray-spinner {
        width: 50px; height: 50px;
        border: 5px solid #f3f3f3; border-top: 5px solid #3498db;
        border-radius: 50%; animation: ray-spin 1s linear infinite; margin: 0 auto;
      }
      @keyframes ray-spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    </style>
  `;
  // メッセージはテンプレートに埋め込まず innerText で挿入（HTMLとして解釈させないため）
  loadingEl.querySelector('div[style*="margin-top"]').innerText = T.loadingMsg;
  document.body.appendChild(loadingEl);

  // 3. データ取得 & チェック処理
  try {
    const fieldsResp = await kintone.api(kintone.api.url('/k/v1/app/form/fields.json', true), 'GET', { app: appId });
    const properties = fieldsResp.properties;

    // 全レコードを500件ずつ取得（$id カーソル方式: offset の上限10,000件の制約を受けない）
    let allRecords = [];
    let lastRecordId = 0;
    while (true) {
      const query = `$id > ${lastRecordId} order by $id asc limit 500`;
      const recordsResp = await kintone.api(kintone.api.url('/k/v1/records.json', true), 'GET', {
        app: appId,
        query: query
      });
      if (recordsResp.records.length === 0) break;
      allRecords = allRecords.concat(recordsResp.records);
      lastRecordId = recordsResp.records[recordsResp.records.length - 1].$id.value;
    }

    const errorResults = [];

    // 1フィールド分の制約チェック（通常フィールド・テーブル内フィールド共通）
    const checkValue = (recordNo, fieldSetting, fieldValue, label) => {
      const fieldType = fieldSetting.type;

      // 必須チェック
      if (fieldSetting.required) {
        let isBlank = false;
        if (Array.isArray(fieldValue)) {
          if (fieldValue.length === 0) isBlank = true;
        } else {
          if (fieldValue === null || fieldValue === undefined || fieldValue === '') isBlank = true;
        }
        if (isBlank) {
          errorResults.push({ recordNo, label, errMsg: T.errRequired, current: T.blankValue });
        }
      }

      // 空値に対する数値・文字数チェックは行わない（対象は必須チェックのみ）
      if (fieldValue === '' || fieldValue === null || fieldValue === undefined || (Array.isArray(fieldValue) && fieldValue.length === 0)) {
        return;
      }

      // 数値上下限チェック
      if (fieldType === 'NUMBER') {
        const numValue = Number(fieldValue);
        if (!isNaN(numValue)) {
          if (fieldSetting.minValue !== undefined && fieldSetting.minValue !== '' && numValue < Number(fieldSetting.minValue)) {
            errorResults.push({ recordNo, label, errMsg: T.errBelowMin(fieldSetting.minValue), current: fieldValue });
          }
          if (fieldSetting.maxValue !== undefined && fieldSetting.maxValue !== '' && numValue > Number(fieldSetting.maxValue)) {
            errorResults.push({ recordNo, label, errMsg: T.errAboveMax(fieldSetting.maxValue), current: fieldValue });
          }
        }
      }

      // 文字数制限チェック（リッチテキストには文字数制限の設定項目自体が無いため対象外）
      if (fieldType === 'SINGLE_LINE_TEXT' || fieldType === 'MULTI_LINE_TEXT') {
        const textLength = String(fieldValue).length;
        if (fieldSetting.minLength !== undefined && fieldSetting.minLength !== '' && textLength < Number(fieldSetting.minLength)) {
          errorResults.push({ recordNo, label, errMsg: T.errBelowMinLen(fieldSetting.minLength), current: T.charCount(textLength) });
        }
        if (fieldSetting.maxLength !== undefined && fieldSetting.maxLength !== '' && textLength > Number(fieldSetting.maxLength)) {
          errorResults.push({ recordNo, label, errMsg: T.errAboveMaxLen(fieldSetting.maxLength), current: T.charCount(textLength) });
        }
      }
    };

    allRecords.forEach(record => {
      // レコードの識別には $id を使用（全レコードに必ず存在し、言語設定やアプリコードの影響を受けない）
      const recordNo = record.$id.value;

      Object.keys(properties).forEach(fieldCode => {
        const fieldSetting = properties[fieldCode];

        if (!record[fieldCode]) return;

        // テーブルは行ごとに内部フィールド（fields 定義）と突き合わせてチェック
        if (fieldSetting.type === 'SUBTABLE') {
          const rows = record[fieldCode].value || [];
          rows.forEach((row, rowIndex) => {
            Object.keys(fieldSetting.fields).forEach(innerCode => {
              const innerSetting = fieldSetting.fields[innerCode];
              const cell = row.value ? row.value[innerCode] : undefined;
              if (!cell) return;
              checkValue(recordNo, innerSetting, cell.value, T.tableRowLabel(fieldSetting.label, rowIndex + 1, innerSetting.label));
            });
          });
          return;
        }

        checkValue(recordNo, fieldSetting, record[fieldCode].value, fieldSetting.label);
      });
    });

    // 4. ローディング消去
    const currentLoading = document.getElementById('ray-custom-loading');
    if (currentLoading) currentLoading.remove();

    // 5. 結果ダイアログの本文組み立て（件数は3桁カンマ区切り）
    const formattedTotalCount = allRecords.length.toLocaleString();
    const formattedErrorCount = errorResults.length.toLocaleString();

    let dialogTitle = '';
    let dialogMessage = '';

    if (errorResults.length === 0) {
      dialogTitle = T.cleanTitle;
      dialogMessage = T.cleanMsg(formattedTotalCount);
    } else {
      dialogTitle = T.errorTitle;

      const displayCount = Math.min(errorResults.length, 50);
      let resultMessage = T.summary(formattedTotalCount, formattedErrorCount, displayCount);

      errorResults.forEach((err, index) => {
        if (index < 50) {
          resultMessage += T.itemLine(index + 1, err);
        }
      });

      if (errorResults.length > 50) {
        resultMessage += T.moreLine(formattedErrorCount);
      }

      dialogMessage = resultMessage;
    }

    // 6. エラー全件のCSVダウンロード（UTF-8 BOM付き・CRLF: Excelでの文字化けを防ぐため）
    const downloadCsv = () => {
      const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
      const lines = [T.csvHeaders.map(esc).join(',')];
      errorResults.forEach((err) => {
        lines.push([err.recordNo, err.label, err.errMsg, err.current].map(esc).join(','));
      });
      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ts = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      a.href = url;
      a.download = `kintone_constraint_errors_app${appId}_${ts.getFullYear()}${pad(ts.getMonth() + 1)}${pad(ts.getDate())}_${pad(ts.getHours())}${pad(ts.getMinutes())}${pad(ts.getSeconds())}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };

    // 7. 最終結果の表示（エラーがある場合はCSVダウンロードボタン付き）
    // 結果モーダル表示中の再実行は許可するため、表示前にガードを解除する
    window.__rayConstraintCheckerRunning = false;
    const csvButton = errorResults.length > 0 ? { label: T.btnCsv, onClick: downloadCsv } : null;
    await showModal(dialogTitle, dialogMessage, false, csvButton);

  } catch (error) {
    window.__rayConstraintCheckerRunning = false;
    const currentLoading = document.getElementById('ray-custom-loading');
    if (currentLoading) currentLoading.remove();
    console.error(T.fatalConsole, error);
    alert(T.fatalAlert);
  }
})();
