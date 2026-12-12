// ===== عدّل هذه القيم فقط =====
const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwww9M-rOtocthavJhHmbHf1YjhHZGlDs5Jb84ObrHrWvRR0WFRjNU-ZQucpv5ITzCZ/exec";
const IMAGES_URL = "https://raw.githubusercontent.com/USER/REPO/main/images/";
const IMAGE_EXT = ".png";
const REF_IMAGES = ["ref1.png", "ref2.png"];
// ==============================

const CACHE_KEY = "products_cache";
const CACHE_TIME = 2 * 60 * 60 * 1000; // ساعتان
const LAYERS = ["layer1", "layer2", "layer3"];

const $ = id => document.getElementById(id);
const selected = {}; // مثال: { layer1: "A01" }
let products = [];
let adminSecret = ""; // تبقى في الذاكرة فقط ولا تُكتب في الملف

const imageUrl = file => IMAGES_URL + encodeURIComponent(file);

async function loadProducts(force = false) {
  if (!force) {
    try {
      const cache = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (cache && Date.now() - cache.time < CACHE_TIME) {
        products = cache.data;
        return;
      }
    } catch {}
  }
  const res = await fetch(SCRIPT_URL);
  if (!res.ok) throw new Error("fetch failed");
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error("bad data");
  products = data;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ time: Date.now(), data }));
  } catch {}
}

function render() {
  let total = 0;
  LAYERS.forEach((layer, i) => {
    const item = products.find(p => p.code === selected[layer] && p.layer === layer);
    const img = $(layer);
    if (item) {
      const src = imageUrl(item.code + IMAGE_EXT);
      if (img.getAttribute("src") !== src) {
        img.hidden = true;
        img.onload = () => { img.hidden = false; };
        img.onerror = () => { $("message").textContent = "لا توجد صورة للمرجع " + item.code; };
        img.src = src;
      }
      total += item.price;
    } else {
      delete selected[layer];
      img.hidden = true;
      img.removeAttribute("src");
    }
    $("code" + (i + 1)).textContent = item ? item.code : "";
    $("price" + (i + 1)).textContent = (item ? item.price : 0).toLocaleString("en");
  });
  $("total").textContent = total.toLocaleString("en");
  $("empty").hidden = Object.keys(selected).length > 0;
}

async function postAction(payload) {
  // بدون ترويسات مخصصة حتى لا يرفض Apps Script الطلب (CORS)
  const res = await fetch(SCRIPT_URL, {
    method: "POST",
    body: JSON.stringify({ ...payload, secret: adminSecret })
  });
  return res.json();
}

// الخادم هو من يتحقق من كلمة السر: نطلب حذف مرجع غير موجود
async function tryOpenAdmin(value) {
  adminSecret = value;
  const result = await postAction({ action: "delete", code: "__VERIFY__" });
  if (result.error !== "المرجع غير موجود لحذفه") {
    adminSecret = "";
    return false;
  }
  $("adminMessage").textContent = "";
  $("adminModal").showModal();
  return true;
}

$("searchForm").addEventListener("submit", async e => {
  e.preventDefault();
  const value = $("codeInput").value.trim();
  if (!value) return;
  const msg = $("message");
  msg.textContent = "جارٍ البحث...";
  try {
    // الأرقام الطويلة تُعامل ككلمة سر محتملة
    if (/^\d{10,}$/.test(value) && await tryOpenAdmin(value)) {
      $("codeInput").value = "";
      msg.textContent = "";
      return;
    }
    await loadProducts();
    const item = products.find(p => p.code === value.toUpperCase());
    if (!item) { msg.textContent = "المرجع غير موجود"; return; }
    if (!LAYERS.includes(item.layer)) { msg.textContent = "لم تُحدد طبقة لهذا المرجع"; return; }
    selected[item.layer] = item.code;
    msg.textContent = "";
    $("codeInput").value = "";
    render();
  } catch {
    msg.textContent = "تعذر الاتصال، حاول مرة أخرى";
  }
});

$("resetBtn").addEventListener("click", () => {
  LAYERS.forEach(layer => delete selected[layer]);
  $("message").textContent = "";
  render();
});

$("adminForm").addEventListener("submit", async e => {
  e.preventDefault();
  const action = e.submitter?.value || "upsert";
  const msg = $("adminMessage");
  const code = $("adminCode").value.trim().toUpperCase();
  const price = $("adminPrice").value;

  if (action === "upsert" && price === "") { msg.textContent = "أدخل السعر"; return; }
  if (action === "delete" && !confirm("حذف المرجع " + code + "؟")) return;

  const buttons = e.target.querySelectorAll("button");
  buttons.forEach(b => b.disabled = true);
  msg.textContent = "جارٍ الإرسال...";
  try {
    const result = await postAction({ action, code, price, layer: $("adminLayer").value });
    if (!result.ok) { msg.textContent = result.error; return; }
    msg.textContent = action === "delete" ? "تم الحذف" : "تم الحفظ";
    await loadProducts(true);
    render();
  } catch {
    msg.textContent = "تعذر تأكيد العملية، تحقق من الجدول";
  } finally {
    buttons.forEach(b => b.disabled = false);
  }
});

$("closeAdmin").addEventListener("click", () => $("adminModal").close());
$("adminModal").addEventListener("close", () => { adminSecret = ""; });

REF_IMAGES.forEach((file, i) => { $("ref" + (i + 1)).src = imageUrl(file); });
loadProducts().catch(() => { $("message").textContent = "تعذر تحميل الأسعار"; });
