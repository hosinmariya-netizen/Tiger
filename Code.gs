// كلمة السر تُضاف من: إعدادات المشروع > خصائص النص البرمجي
const ADMIN_SECRET = PropertiesService.getScriptProperties()
  .getProperty("ADMIN_SECRET");

const CODE_NAMES = ["المرجع", "مرجع", "code"];
const PRICE_NAMES = ["السعر", "سعر", "price"];
const LAYER_NAMES = ["الطبقة", "طبقة", "layer"];
const NAME_NAMES = ["الاسم", "اسم", "name"];

function getSheet() {
  return SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
}

function normalizeLayer(val) {
  const s = String(val || "").trim().toLowerCase();
  if (["layer1", "1", "الطبقة 1", "طبقة 1", "الاولى", "الأولى"].includes(s)) return "layer1";
  if (["layer2", "2", "الطبقة 2", "طبقة 2", "الثانية"].includes(s)) return "layer2";
  if (["layer3", "3", "الطبقة 3", "طبقة 3", "الثالثة"].includes(s)) return "layer3";
  return s;
}

function formatLayerForSheet(layerVal) {
  const norm = normalizeLayer(layerVal);
  if (norm === "layer1") return "الطبقة 1";
  if (norm === "layer2") return "الطبقة 2";
  if (norm === "layer3") return "الطبقة 3";
  return String(layerVal || "").trim();
}

function findColumnIndex(headers, possibleNames) {
  for (let i = 0; i < headers.length; i++) {
    const h = String(headers[i] || "").trim().toLowerCase();
    if (possibleNames.includes(h)) return i;
  }
  return -1;
}

function doGet(e) {
  if (e && e.parameter.names) {
    const saved = PropertiesService.getScriptProperties().getProperty("LAYER_NAMES");
    return jsonResponse(saved ? JSON.parse(saved) : ["الطبقة 1", "الطبقة 2", "الطبقة 3"]);
  }
  const rows = getSheet().getDataRange().getValues();
  if (rows.length < 2) return jsonResponse([]);

  const headers = rows[0];
  const codeCol = findColumnIndex(headers, CODE_NAMES);
  const priceCol = findColumnIndex(headers, PRICE_NAMES);
  const layerCol = findColumnIndex(headers, LAYER_NAMES);
  const nameCol = findColumnIndex(headers, NAME_NAMES);

  if (codeCol === -1 || priceCol === -1) return jsonResponse([]);

  const data = rows.slice(1)
    .filter(r => String(r[codeCol]).trim() !== "")
    .map(r => ({
      code: String(r[codeCol]).trim().toUpperCase(),
      price: Number(r[priceCol]) || 0,
      layer: layerCol !== -1 ? normalizeLayer(r[layerCol]) : "",
      name: nameCol !== -1 ? String(r[nameCol] || "").trim() : ""
    }));

  return jsonResponse(data);
}

function doPost(e) {
  let lock = null;
  try {
    const body = JSON.parse(e.postData.contents || "{}");

    if (!ADMIN_SECRET) {
      return jsonResponse({ ok: false, error: "لم يتم ضبط كلمة السر في إعدادات المشروع" });
    }
    if (String(body.secret || "") !== ADMIN_SECRET) {
      return jsonResponse({ ok: false, error: "كلمة السر غير صحيحة" });
    }

    const action = String(body.action || "upsert").trim().toLowerCase();
    if (action === "names") {
      if (!Array.isArray(body.names) || body.names.length !== 3) {
        return jsonResponse({ ok: false, error: "أسماء غير صالحة" });
      }
      PropertiesService.getScriptProperties()
        .setProperty("LAYER_NAMES", JSON.stringify(body.names.map(String)));
      return jsonResponse({ ok: true });
    }
    if (!["upsert", "delete"].includes(action)) {
      return jsonResponse({ ok: false, error: "عملية غير معروفة" });
    }

    const code = String(body.code || "").trim().toUpperCase();
    if (!code) return jsonResponse({ ok: false, error: "يرجى إدخال المرجع" });

    // قفل لمنع تنفيذ طلبين في نفس الوقت
    lock = LockService.getScriptLock();
    lock.waitLock(10000);

    const sheet = getSheet();
    const rows = sheet.getDataRange().getValues();
    const headers = rows[0];

    const codeCol = findColumnIndex(headers, CODE_NAMES);
    const priceCol = findColumnIndex(headers, PRICE_NAMES);
    const layerCol = findColumnIndex(headers, LAYER_NAMES);
    const nameCol = findColumnIndex(headers, NAME_NAMES);

    if (codeCol === -1 || priceCol === -1) {
      return jsonResponse({ ok: false, error: "تأكد من وجود عمودي (المرجع) و (السعر) في الجدول" });
    }

    let foundRow = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][codeCol]).trim().toUpperCase() === code) {
        foundRow = i + 1;
        break;
      }
    }

    if (action === "delete") {
      if (foundRow === -1) {
        return jsonResponse({ ok: false, error: "المرجع غير موجود لحذفه" });
      }
      sheet.deleteRow(foundRow);
      return jsonResponse({ ok: true, action: "deleted", code: code });
    }

    const newPrice = Number(body.price);
    if (body.price == null || String(body.price).trim() === "" ||
        !Number.isFinite(newPrice) || newPrice < 0) {
      return jsonResponse({ ok: false, error: "السعر غير صالح" });
    }

    const layerForSheet = formatLayerForSheet(body.layer);
    const name = String(body.name || "").trim();
    const isNew = foundRow === -1;
    const row = isNew ? sheet.getLastRow() + 1 : foundRow;

    if (isNew) {
      // تنسيق نصي حتى لا تضيع الأصفار في أول المرجع
      sheet.getRange(row, codeCol + 1).setNumberFormat("@").setValue(code);
    }
    sheet.getRange(row, priceCol + 1).setValue(newPrice);
    if (layerCol !== -1 && layerForSheet) {
      sheet.getRange(row, layerCol + 1).setValue(layerForSheet);
    }
    if (nameCol !== -1 && name) {
      sheet.getRange(row, nameCol + 1).setValue(name);
    }

    return jsonResponse({
      ok: true,
      action: isNew ? "added" : "updated",
      code: code,
      price: newPrice,
      layer: normalizeLayer(body.layer)
    });

  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  } finally {
    if (lock && lock.hasLock()) {
      SpreadsheetApp.flush();
      lock.releaseLock();
    }
  }
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
