/**
 * الغرض: صفحة لوحة الإدارة لمنظومةِ الإحالاتِ والتسويقِ بالعمولةِ — المسوّقونَ
 *   (السائقُ الشريكُ والمستقلُّ) ودفترُ عمولاتِهم والإسناداتُ، معَ قراراتِ
 *   الدفترِ (اعتمادٌ/رفضٌ/مراجعةٌ) والصرفِ النقديِّ اليدويِّ واستبدالِ رصيدِ
 *   الاشتراكِ وتصحيحِ الإسنادِ.
 * الحالة: منفّذ فعلياً — منظومةُ الإحالاتِ (٢٠٢٦-١١-١٠).
 * ينتمي إلى: apps/admin-dashboard/src/pages
 * يُستخدم من: `apps/gateway/src/routes/admin-ui.ts`
 * الحاكم: قرارُ المالكِ ٢٠٢٦-١١-١٠ — لا نظامَ دفعٍ: الصرفُ عبرَ اللوحةِ وحدَهُ،
 *   ١٠ ريالاتٍ للمستخدمِ المؤهَّلِ (سائقٌ أو عميلٌ)، ٦ أشهرٍ للسائقِ الشريكِ
 *   و٤ للمستقلِّ قبلَ الصرفِ النقديِّ، والسائقُ يستبدلُ برصيدِ اشتراكٍ.
 * ملاحظات مستقبلية: تعليقُ مسوّقٍ مشتبهٍ بهِ يُضافُ حينَ تُبنى قواعدُ الاشتباهِ.
 */

import { formatDateTime, shortId } from "../format.ts";
import { type BadgeTone, badge, escapeHtml, metricCard, section, table } from "../layout.ts";
import type { CityOption } from "./drivers.ts";

// ---------------------------------------------------------------------------
// البياناتُ — صورةُ الصفحةِ كما يقرؤها المسارُ
// ---------------------------------------------------------------------------

export interface ReferralMarketerCardRow {
  readonly id: string;
  readonly code: string | null;
  readonly kind: "driver" | "independent";
  readonly fullName: string;
  readonly telegramId: string;
  readonly cityName: string;
  readonly status: string;
  readonly registrations: number;
  readonly qualified: number;
  readonly pendingAmount: number;
  readonly approvedAmount: number;
  readonly paidAmount: number;
  readonly createdAt: Date;
}

export interface ReferralLedgerCardRow {
  readonly id: string;
  readonly marketerName: string;
  readonly code: string | null;
  readonly kind: string;
  readonly reason: string;
  readonly amount: number;
  readonly currency: string;
  readonly status: string;
  readonly eligibleAt: Date;
  readonly decidedBy: string | null;
  readonly createdAt: Date;
}

export interface ReferralAttributionCardRow {
  readonly id: string;
  readonly marketerName: string;
  readonly code: string;
  readonly userName: string;
  readonly kind: string;
  readonly source: string;
  readonly status: string;
  readonly completedOrders: number;
  readonly requiredOrders: number;
  readonly qualified: boolean;
  readonly attributedAt: Date;
}

export interface ReferralsPageData {
  readonly cityOptions: readonly CityOption[];
  readonly cityId: string;
  readonly cityName: string;
  readonly marketers: readonly ReferralMarketerCardRow[];
  readonly ledger: readonly ReferralLedgerCardRow[];
  readonly attributions: readonly ReferralAttributionCardRow[];
  readonly csrfToken: string;
}

// ---------------------------------------------------------------------------
// التسمياتُ والألوانُ
// ---------------------------------------------------------------------------

const KIND_LABEL: Readonly<Record<string, string>> = {
  driver: "سائق شريك",
  independent: "مسوّق مستقل",
};

const STATUS_LABEL: Readonly<Record<string, string>> = {
  pending: "قيد الانتظار",
  under_review: "تحت المراجعة",
  approved: "معتمد",
  payable: "قابل للصرف",
  paid: "مصروف",
  reversed: "معكوس",
  rejected: "مرفوض",
};

const STATUS_TONE: Readonly<Record<string, BadgeTone>> = {
  pending: "muted",
  under_review: "warn",
  approved: "ok",
  payable: "ok",
  paid: "ok",
  reversed: "bad",
  rejected: "bad",
};

const ATTR_STATUS_LABEL: Readonly<Record<string, string>> = {
  active: "فعّال",
  reassigned: "مُصحَّح",
};

const ATTR_STATUS_TONE: Readonly<Record<string, BadgeTone>> = {
  active: "ok",
  reassigned: "warn",
};

const SOURCE_LABEL: Readonly<Record<string, string>> = {
  landing: "صفحة الهبوط",
  bot_driver: "بوت السائقين",
  bot_rider: "بوت الراكب",
  miniapp_direct: "الميني آب",
};

function statusBadge(status: string): string {
  return badge(STATUS_LABEL[status] ?? status, STATUS_TONE[status] ?? "muted");
}

function sar(amount: number): string {
  return `${amount.toLocaleString("ar-SA", { maximumFractionDigits: 2 })} ر.س`;
}

// ---------------------------------------------------------------------------
// الصفحةُ
// ---------------------------------------------------------------------------

export function renderReferralsPage(data: ReferralsPageData): string {
  const cityPicker =
    data.cityOptions.length > 0
      ? `<div class="city-picker">
        <label for="ref-city">المدينة:</label>
        <select id="ref-city" data-nav-param="city" aria-label="اختر المدينة">
          ${data.cityOptions
            .map(
              (city) =>
                `<option value="${escapeHtml(city.id)}"${city.id === data.cityId ? " selected" : ""}>${escapeHtml(city.nameAr)}</option>`,
            )
            .join("")}
        </select>
      </div>`
      : "";

  // ------------------------------------------------------------------ المسوّقون
  const totalPending = data.marketers.reduce((sum, m) => sum + m.pendingAmount, 0);
  const totalApproved = data.marketers.reduce((sum, m) => sum + m.approvedAmount, 0);
  const totalPaid = data.marketers.reduce((sum, m) => sum + m.paidAmount, 0);
  const totalQualified = data.marketers.reduce((sum, m) => sum + m.qualified, 0);

  const marketerRows = data.marketers.map((m) => [
    `<bdi class="mono">${escapeHtml(m.code ?? "—")}</bdi>`,
    `<div>${escapeHtml(m.fullName)}</div>
     <div class="card-hint mono">${escapeHtml(m.telegramId)}</div>`,
    KIND_LABEL[m.kind] ?? m.kind,
    badge(m.status === "active" ? "نشط" : m.status, m.status === "active" ? "ok" : "warn"),
    escapeHtml(m.cityName),
    `${escapeHtml(String(m.registrations))} <span class="card-hint">(${escapeHtml(String(m.qualified))} مؤهَّل)</span>`,
    `${escapeHtml(sar(m.pendingAmount))} <span class="card-hint">/${escapeHtml(sar(m.approvedAmount))} / ${escapeHtml(sar(m.paidAmount))}</span>`,
    formatDateTime(m.createdAt),
    // الأفعالُ: صرفٌ نقديٌّ واستبدالُ رصيدٍ — للسائقِ الشريكِ الاستبدالُ وحدَهُ.
    `<form class="inline" method="post" data-confirm="صرفٌ نقديٌّ لكلِّ بنودِ ${escapeHtml(m.fullName)} المعتمدةِ المستحقّةِ؟ التحويلُ يدويٌّ ويُوثَّقُ بسجلِّ التدقيقِ." action="/admin/referrals/marketers/${escapeHtml(m.id)}/pay">
  <input type="hidden" name="csrf" value="${escapeHtml(data.csrfToken)}">
  <input type="text" name="notes" placeholder="مرجع التحويل (اختياري)" maxlength="200" aria-label="مرجع التحويل">
  <button class="ghost" type="submit">صرف نقدي</button>
</form>${
      m.kind === "driver"
        ? `<form class="inline" method="post" data-confirm="استبدالُ كلِّ مكافآتِ ${escapeHtml(m.fullName)} المعتمدةِ برصيدِ اشتراكٍ؟" action="/admin/referrals/marketers/${escapeHtml(m.id)}/convert">
  <input type="hidden" name="csrf" value="${escapeHtml(data.csrfToken)}">
  <button class="ghost" type="submit">استبدال برصيد اشتراك</button>
</form>`
        : ""
    }`,
  ]);

  // ------------------------------------------------------------------ الدفترُ
  const ledgerRows = data.ledger.map((l) => [
    `<span class="mono">${escapeHtml(shortId(l.id))}</span>`,
    `<div>${escapeHtml(l.marketerName)}</div>
     <div class="card-hint mono">${escapeHtml(l.code ?? "")}</div>`,
    KIND_LABEL[l.kind] ?? l.kind,
    escapeHtml(l.reason),
    `<b>${escapeHtml(sar(l.amount))}</b>`,
    statusBadge(l.status),
    `<div class="card-hint">${escapeHtml(formatDateTime(l.eligibleAt))}</div>`,
    l.decidedBy === null ? "—" : `<div class="card-hint">${escapeHtml(l.decidedBy)}</div>`,
    formatDateTime(l.createdAt),
    // قرارٌ على بندٍ قائمٍ: الاعتمادُ والرفضُ والمراجعةُ — البندُ المنتهيُّ لا يُفتَحُ.
    ["pending", "under_review", "approved", "payable"].includes(l.status)
      ? `<form class="inline" method="post" action="/admin/referrals/ledger/${escapeHtml(l.id)}/decide">
  <input type="hidden" name="csrf" value="${escapeHtml(data.csrfToken)}">
  <input type="text" name="reason" placeholder="السبب (لازم للرفض)" maxlength="300" aria-label="سبب القرار">
  <button class="ghost" name="decision" value="approved" type="submit">اعتماد</button>
  <button class="ghost" name="decision" value="rejected" type="submit">رفض</button>
  <button class="ghost" name="decision" value="under_review" type="submit">مراجعة</button>
</form>`
      : "—",
  ]);

  // ------------------------------------------------------------------ الإسناداتُ
  const attributionRows = data.attributions.map((a) => [
    `<span class="mono">${escapeHtml(shortId(a.id))}</span>`,
    `<div>${escapeHtml(a.userName)}</div>`,
    a.kind === "driver" ? "كابتن" : "عميل",
    `<div>${escapeHtml(a.marketerName)}</div>
     <div class="card-hint mono">${escapeHtml(a.code)}</div>`,
    SOURCE_LABEL[a.source] ?? a.source,
    `${badge(
      ATTR_STATUS_LABEL[a.status] ?? a.status,
      ATTR_STATUS_TONE[a.status] ?? "muted",
    )}${a.status === "active" && a.qualified ? badge("مؤهَّل", "ok") : ""}`,
    `${escapeHtml(String(a.completedOrders))} / ${escapeHtml(String(a.requiredOrders))}`,
    formatDateTime(a.attributedAt),
  ]);

  return `<h1>الإحالات والتسويق — ${escapeHtml(data.cityName)}</h1>
<div class="city-picker-bar">${cityPicker}</div>
<div class="cards cards--spaced">
  ${metricCard("مسوّقون", String(data.marketers.length))}
  ${metricCard("مستخدمون مؤهَّلون", String(totalQualified))}
  ${metricCard("قيد الانتظار", sar(totalPending))}
  ${metricCard("معتمدٌ غيرُ مصروفٍ", sar(totalApproved))}
  ${metricCard("مصروفٌ", sar(totalPaid))}
</div>
${section(
  "المسوّقون",
  table({
    headers: [
      "الرمز",
      "المسوّق",
      "النوع",
      "الحالة",
      "المدينة",
      "التسجيلات",
      "الدفتر (انتظار/معتمد/مصروف)",
      "منذ",
      "",
    ],
    rows: marketerRows,
    emptyText: "لا مسوّقين في هذه المدينة بعد",
    caption: "المسوّقون",
  }),
  "السائقُ الشريكُ يُزوَّدُ برابطِهِ فورَ تسجيلِهِ، والمستقلُّ يسجّلُ من لوحةِ الشركاءِ. الصرفُ النقديُّ بعدَ ٦ أشهرٍ للسائقِ الشريكِ و٤ للمستقلِّ، والاستبدالُ برصيدِ الاشتراكِ للسائقِ الشريكِ وحدَهُ.",
)}
${section(
  "دفتر العمولات",
  table({
    headers: [
      "البند",
      "المسوّق",
      "النوع",
      "السبب",
      "المبلغ",
      "الحالة",
      "أهلية الصرف",
      "القارر",
      "أُنشئ",
      "",
    ],
    rows: ledgerRows,
    emptyText: "لا بنود في الدفتر بعد",
    caption: "دفتر العمولات",
  }),
  "كلُّ تغييرٍ في الرصيدِ بندٌ في هذا الدفترِ — لا استثناء. الاعتمادُ يجعلُ البندَ صالحاً للصرفِ أو الاستبدالِ، والرفضُ يُعلَّلُ وجوباً، والبندُ المصروفُ أو المعكوسُ نهائيٌّ لا يُعادُ فتحُهُ.",
)}
${section(
  "الإسنادات",
  table({
    headers: ["الإسناد", "المستخدم", "النوع", "المسوّق", "القناة", "الحالة", "الطلبات", "أُسند"],
    rows: attributionRows,
    emptyText: "لا إسنادات في هذه المدينة بعد",
    caption: "الإسنادات",
  }),
  "الإسنادُ أولُ لمسةٍ (First-Touch) لا يُنقلُ بفتحِ رابطٍ آخرَ، وتصحيحُهُ الإداريُّ أدناه يعكسُ استحقاقاتِ الإسنادِ القديمِ ويُوثَّقُ في سجلِّ التدقيقِ.",
)}
<form class="filters" method="post" action="/admin/referrals/attribution/reassign">
  <input type="hidden" name="csrf" value="${escapeHtml(data.csrfToken)}">
  <label>تصحيح إسنادٍ
    <input type="text" name="user_id" required placeholder="معرّف المستخدم (uuid)" aria-label="معرّف المستخدم">
  </label>
  <label>إلى المسوّق
    <input type="text" name="marketer_id" required placeholder="معرّف المسوّق (uuid)" aria-label="معرّف المسوّق الجديد">
  </label>
  <label>السبب
    <input type="text" name="reason" required placeholder="سبب التصحيح (٣ أحرفٍ على الأقل)" maxlength="300" aria-label="سبب التصحيح">
  </label>
  <button type="submit" data-confirm="نقلُ الإسنادِ يعكسُ استحقاقاتِ المسوّقِ القديمِ غيرَ المنتهيةِ ويُنشئُ إسناداً جديداً. أُصحّحُ؟">تصحيح</button>
</form>`;
}
