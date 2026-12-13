/**
 * ONEFORGE website forms → this Google Sheet.
 *
 * Every entry from the "Say hello" form (/connect), the partner page form (/partner) and the /welcome
 * page's cards is added here as a new row, each form on its own tab ("Say hello", "Partner", "Welcome
 * connect", "Welcome faith", "Welcome serve"). The tabs and their column headings are created
 * automatically when the first entry arrives — a new form, or a new field on an existing one, needs
 * no change to this script.
 *
 * Setup (once, about 10 minutes):
 *   1. Create a new Google Sheet, e.g. "ONEFORGE form entries".
 *      File > Settings > Time zone: (GMT+01:00) Lagos, so the "Received" times are local.
 *   2. Extensions > Apps Script. Delete what's there, paste this whole file, and click Save.
 *   3. Deploy > New deployment > the gear icon > Web app.
 *        Execute as: Me
 *        Who has access: Anyone
 *      Click Deploy, then Authorize access. Google warns because this is your own script:
 *      choose Advanced > Go to … (unsafe) > Allow.
 *   4. Copy the Web app URL (it ends in /exec). Opening it in a browser should say the sheet is connected.
 *   5. In Vercel > the project > Settings > Environment Variables, add
 *        SHEETS_WEBHOOK_URL   =   that URL   (Production)
 *      Save, then redeploy (Deployments > latest > ⋯ > Redeploy) so the site picks it up.
 *
 * Keep the URL private: anyone who has it could add rows, change the "Weekly insights" tab and read
 * that tab's totals. It can never read names, phone numbers or emails from the form tabs.
 * If you change this script later: Deploy > Manage deployments > pencil icon > Version: New version > Deploy.
 * That keeps the same URL, so the website needs no change.
 *
 * ONEFORGE Know (the team's unlisted /ofg page) also uses this script:
 *   - "Weekly insights" tab: one row per Sunday. Saving a Sunday again updates its row in place,
 *     and rows stay sorted by Sunday. Numbers are stored as real numbers, so the tab can be charted
 *     and summed in Sheets. Extra columns you add yourself (notes, formulas) are left alone.
 *   - It reads back that tab, plus only the time, topic, chosen Sunday and WhatsApp yes/no of each
 *     form entry, to count each week's website sign-ups. Never names or contact details.
 */

var INSIGHTS_TAB = 'Weekly insights';

// What /ofg may read from each form tab, besides the "Received" time. Nothing that identifies anyone.
var FORM_SUMMARY = {
  'Welcome connect': [],
  'Welcome faith': [],
  'Welcome serve': [],
  'Partner': [],
  'Say hello': ['Topic', 'Which Sunday', 'OK to add to the WhatsApp community'],
};

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000); // two entries arriving at once each get their own row
  try {
    var data = JSON.parse(e.postData.contents);
    if (data.action === 'upsert') return reply(upsert(data));
    var row = data.row && typeof data.row === 'object' ? data.row : {};
    var book = SpreadsheetApp.getActiveSpreadsheet();
    var tab = String(data.tab || 'Entries').slice(0, 60);
    var sheet = book.getSheetByName(tab) || book.insertSheet(tab);

    // Match columns by their heading, so columns can be reordered in the sheet. New ones go on the end.
    var header = sheet.getLastColumn() > 0 ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String) : [];
    var before = header.length;
    ['Received'].concat(Object.keys(row)).forEach(function (label) {
      if (header.indexOf(label) === -1) header.push(label);
    });
    if (header.length !== before) {
      sheet.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    }

    sheet.appendRow(
      header.map(function (label) {
        return label === 'Received' ? new Date() : asText(row[label]);
      })
    );
    return reply({ ok: true });
  } catch (err) {
    console.error(err);
    return reply({ ok: false });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Opening the web app URL in a browser: a quick check that the deployment works.
 * With ?action=ofg-read it's ONEFORGE Know reading its numbers (a GET, so an older version of this
 * script answers with this text instead of mistaking the request for a form entry).
 */
function doGet(e) {
  if (e && e.parameter && e.parameter.action === 'ofg-read') {
    try {
      return reply(readInsights());
    } catch (err) {
      console.error(err);
      return reply({ ok: false });
    }
  }
  return ContentService.createTextOutput(
    'Connected. Website form entries will appear in "' + SpreadsheetApp.getActiveSpreadsheet().getName() + '".'
  );
}

/**
 * Store every answer as plain text. Otherwise Sheets would drop the leading 0 or + from phone numbers,
 * and anything starting with "=" would run as a formula.
 */
function asText(value) {
  if (value === undefined || value === null || value === '') return '';
  return "'" + String(value);
}

function reply(result) {
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

// ---------- ONEFORGE Know (/ofg) ----------

/** Add the row, or update the one whose `key` column (e.g. "Sunday") already holds the same value. */
function upsert(data) {
  if (data.tab !== INSIGHTS_TAB) throw new Error('upsert is only for ' + INSIGHTS_TAB);
  var row = data.row && typeof data.row === 'object' ? data.row : {};
  var key = String(data.key || '');
  if (!key || !(key in row)) throw new Error('missing key');

  var book = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = findSheet(book, INSIGHTS_TAB) || book.insertSheet(INSIGHTS_TAB);
  var header = sheet.getLastColumn() > 0 ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String) : [];
  var before = header.length;
  Object.keys(row).concat(['Last saved']).forEach(function (label) {
    if (header.indexOf(label) === -1) header.push(label);
  });
  if (header.length !== before) {
    sheet.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.setFrozenColumns(1);
  }

  var keyCol = header.indexOf(key) + 1;
  var want = String(row[key]);
  var target = 0;
  var last = sheet.getLastRow();
  if (last > 1) {
    var keys = sheet.getRange(2, keyCol, last - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) if (dayText(keys[i][0]) === want) target = i + 2;
  }

  var stamp = new Date();
  if (target) {
    // Only this row's own columns change, so anything you've added to the row yourself is kept.
    header.forEach(function (label, c) {
      if (label === 'Last saved') sheet.getRange(target, c + 1).setValue(stamp);
      else if (label in row) sheet.getRange(target, c + 1).setValue(cell(row[label]));
    });
  } else {
    sheet.appendRow(header.map(function (label) {
      return label === 'Last saved' ? stamp : label in row ? cell(row[label]) : '';
    }));
  }
  if (sheet.getLastRow() > 2) sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).sort(keyCol);
  return { ok: true };
}

/** The "Weekly insights" rows, and a non-identifying summary of every form entry. */
function readInsights() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  var weeks = rowsOf(findSheet(book, INSIGHTS_TAB), null);
  var forms = {};
  Object.keys(FORM_SUMMARY).forEach(function (tab) {
    forms[tab] = rowsOf(findSheet(book, tab), ['Received'].concat(FORM_SUMMARY[tab]));
  });
  return { ok: true, weeks: weeks, forms: forms };
}

/** A tab's rows as { heading: value }, keeping only the `only` headings when given. */
function rowsOf(sheet, only) {
  if (!sheet || sheet.getLastRow() < 2 || sheet.getLastColumn() < 1) return [];
  var values = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues();
  var header = values.shift().map(String);
  var tz = activeBook().getSpreadsheetTimeZone();
  return values.map(function (r) {
    var o = {};
    header.forEach(function (label, c) {
      if (!label || (only && only.indexOf(label) === -1)) return;
      var v = r[c];
      // Day columns as YYYY-MM-DD (dates typed into the sheet by hand become Date objects); times in full.
      if (v instanceof Date) v = label === 'Sunday' || label === 'Which Sunday' ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v.toISOString();
      o[label] = v;
    });
    return o;
  });
}

function activeBook() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

/** Tabs by name, ignoring capitals ("Say Hello" is "Say hello"). */
function findSheet(b, name) {
  var lower = name.toLowerCase();
  var all = b.getSheets();
  for (var i = 0; i < all.length; i++) if (all[i].getName().toLowerCase() === lower) return all[i];
  return null;
}

/** A Sunday cell as YYYY-MM-DD, whether it holds text or a date. */
function dayText(v) {
  if (v instanceof Date) return Utilities.formatDate(v, activeBook().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  return String(v).trim();
}

/** Numbers stay numbers (so the tab can be summed and charted); text is stored as plain text, as asText does. */
function cell(value) {
  if (typeof value === 'number' && isFinite(value)) return value;
  return asText(value);
}
