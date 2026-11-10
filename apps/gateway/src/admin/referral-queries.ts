/**
 * الغرض: قراءاتُ وأفعالُ لوحةِ الإدارةِ لمنظومةِ الإحالاتِ — المسوّقونَ ودفترُ
 *   العمولاتِ والإسناداتُ، وقراراتُ الدفترِ (مراجعةٌ/اعتمادٌ/رفضٌ) والصرفُ
 *   النقديُّ واستبدالُ رصيدِ الاشتراكِ وتصحيحُ الإسنادِ. كلُّ فعلٍ كتابيٍّ
 *   **دالّةُ قاعدةٍ ذرّيّةٌ موثَّقةٌ في سجلِّ التدقيقِ** — لا منطقَ قرارٍ هنا.
 * الحالة: منفّذ فعلياً — منظومةُ الإحالاتِ (٢٠٢٦-١١-١٠).
 * ينتمي إلى: apps/gateway/src/admin
 * يُستخدم من: `apps/gateway/src/routes/admin-ui.ts`
 * الحاكم: docs/adr/0007-layering.md · قرارُ المالكِ ٢٠٢٦-١١-١٠ (لا نظامَ دفعٍ:
 *   الصرفُ عبرَ اللوحةِ وحدَهُ، ١٠ ريالاتٍ للمستخدمِ المؤهَّلِ، ٦ أشهرٍ للسائقِ
 *   الشريكِ و٤ للمستقلِّ، واستبدالُ السائقِ برصيدِ اشتراكٍ).
 */

import type { Sql } from "../../../../packages/infrastructure/db/client.ts";

/** نتيجةُ فعلٍ كتابيٍّ — `ok:false` مع سببٍ منَ القاعدةِ لا نصٍّ مُختلَقٍ. */
export interface ReferralWriteOutcome {
  readonly ok: boolean;
  readonly error: string | null;
  readonly changed: boolean;
  /** تفاصيلُ ناجحةٍ إن وُجدت (المبلغُ وعددُ البنودِ في الصرفِ والاستبدالِ). */
  readonly amount: number | null;
  readonly entries: number | null;
}

function readWrite(value: unknown): ReferralWriteOutcome {
  if (typeof value !== "object" || value === null) {
    return { ok: false, error: "UNREADABLE_RESPONSE", changed: false, amount: null, entries: null };
  }
  const record = value as Record<string, unknown>;
  return {
    ok: record.ok === true,
    error: record.ok === true ? null : String(record.error ?? "UNKNOWN"),
    changed: record.ok === true && record.paid !== false && record.converted !== false,
    amount: record.ok === true && typeof record.amount === "number" ? record.amount : null,
    entries: record.ok === true && typeof record.entries === "number" ? record.entries : null,
  };
}

// ---------------------------------------------------------------------------
// القراءات
// ---------------------------------------------------------------------------

export interface ReferralMarketerRow {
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

export async function listReferralMarketers(
  sql: Sql,
  cityId: string,
): Promise<readonly ReferralMarketerRow[]> {
  const rows = await sql<
    {
      id: string;
      code: string | null;
      kind: string;
      full_name: string;
      telegram_id: string;
      city_name: string;
      status: string;
      registrations: number;
      qualified: number;
      pending_amount: number;
      approved_amount: number;
      paid_amount: number;
      created_at: Date;
    }[]
  >`
    select m.id,
           (select c.code from referral_codes c
             where c.marketer_id = m.id and c.status = 'active'
             order by c.created_at limit 1) as code,
           m.kind::text as kind,
           m.full_name, m.telegram_id::text as telegram_id,
           ci.name_ar as city_name, m.status,
           (select count(*) from referral_attributions a
             where a.marketer_id = m.id and a.status = 'active')::int as registrations,
           (select count(*) from referral_attributions a
             join referral_progress p on p.attribution_id = a.id
             where a.marketer_id = m.id and a.status = 'active'
               and p.qualified_at is not null)::int as qualified,
           (select coalesce(sum(l.amount), 0) from commission_ledger l
             where l.marketer_id = m.id and l.status = 'pending') as pending_amount,
           (select coalesce(sum(l.amount), 0) from commission_ledger l
             where l.marketer_id = m.id and l.status in ('approved', 'payable')
               and l.payout_id is null) as approved_amount,
           (select coalesce(sum(l.amount), 0) from commission_ledger l
             where l.marketer_id = m.id and l.status = 'paid') as paid_amount,
           m.created_at
      from referral_marketers m
      join cities ci on ci.id = m.city_id
     where m.city_id = ${cityId}::uuid
     order by m.created_at desc
     limit 100
  `;
  return rows.map((r) => ({
    id: String(r.id),
    code: r.code === null ? null : String(r.code),
    kind: r.kind === "driver" ? "driver" : "independent",
    fullName: String(r.full_name),
    telegramId: String(r.telegram_id),
    cityName: String(r.city_name),
    status: String(r.status),
    registrations: Number(r.registrations),
    qualified: Number(r.qualified),
    pendingAmount: Number(r.pending_amount),
    approvedAmount: Number(r.approved_amount),
    paidAmount: Number(r.paid_amount),
    createdAt: r.created_at instanceof Date ? r.created_at : new Date(String(r.created_at)),
  }));
}

export interface ReferralLedgerRow {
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

export async function listCommissionLedger(
  sql: Sql,
  cityId: string,
): Promise<readonly ReferralLedgerRow[]> {
  const rows = await sql<
    {
      id: string;
      marketer_name: string;
      code: string | null;
      kind: string;
      reason: string;
      amount: number;
      currency: string;
      status: string;
      eligible_at: Date;
      decided_by: string | null;
      created_at: Date;
    }[]
  >`
    select l.id, m.full_name as marketer_name,
           (select c.code from referral_codes c
             where c.marketer_id = m.id and c.status = 'active'
             order by c.created_at limit 1) as code,
           l.kind::text as kind, l.reason, l.amount, l.currency,
           l.status::text as status, l.eligible_at, l.decided_by, l.created_at
      from commission_ledger l
      join referral_marketers m on m.id = l.marketer_id
     where l.city_id = ${cityId}::uuid
     order by l.created_at desc
     limit 100
  `;
  return rows.map((r) => ({
    id: String(r.id),
    marketerName: String(r.marketer_name),
    code: r.code === null ? null : String(r.code),
    kind: String(r.kind),
    reason: String(r.reason ?? ""),
    amount: Number(r.amount),
    currency: String(r.currency),
    status: String(r.status),
    eligibleAt: r.eligible_at instanceof Date ? r.eligible_at : new Date(String(r.eligible_at)),
    decidedBy: r.decided_by === null ? null : String(r.decided_by),
    createdAt: r.created_at instanceof Date ? r.created_at : new Date(String(r.created_at)),
  }));
}

export interface ReferralAttributionRow {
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

export async function listReferralAttributions(
  sql: Sql,
  cityId: string,
): Promise<readonly ReferralAttributionRow[]> {
  const rows = await sql<
    {
      id: string;
      marketer_name: string;
      code: string;
      user_name: string;
      kind: string;
      source: string;
      status: string;
      completed_orders: number;
      required_orders: number;
      qualified: boolean;
      attributed_at: Date;
    }[]
  >`
    select a.id, m.full_name as marketer_name, a.code,
           case when a.kind = 'driver' then 'كابتن'
                else split_part(coalesce(u.full_name, 'عميل'), ' ', 1) end as user_name,
           a.kind, a.source::text as source, a.status::text as status,
           p.completed_orders::int as completed_orders,
           p.required_orders::int as required_orders,
           (p.qualified_at is not null) as qualified,
           a.attributed_at
      from referral_attributions a
      join referral_marketers m on m.id = a.marketer_id
      join users u on u.id = a.user_id
      left join referral_progress p on p.attribution_id = a.id
     where a.city_id = ${cityId}::uuid
     order by a.attributed_at desc
     limit 100
  `;
  return rows.map((r) => ({
    id: String(r.id),
    marketerName: String(r.marketer_name),
    code: String(r.code),
    userName: String(r.user_name),
    kind: String(r.kind),
    source: String(r.source),
    status: String(r.status),
    completedOrders: Number(r.completed_orders ?? 0),
    requiredOrders: Number(r.required_orders ?? 0),
    qualified: r.qualified === true,
    attributedAt:
      r.attributed_at instanceof Date ? r.attributed_at : new Date(String(r.attributed_at)),
  }));
}

// ---------------------------------------------------------------------------
// الأفعال الكتابية — دوالُّ قاعدةٍ ذرّيّةٌ لا منطقَ قرارٍ في TypeScript
// ---------------------------------------------------------------------------

/** قرارٌ على بندِ دفترٍ: `under_review` أو `approved` أو `rejected` (برفضِ سببٍ). */
export async function adminDecideCommission(
  sql: Sql,
  ledgerId: string,
  decision: string,
  actor: string,
  reason: string | null,
): Promise<ReferralWriteOutcome> {
  const rows = await sql<{ result: unknown }[]>`
    select referral_decide_commission(
      ${ledgerId}::uuid, ${decision}::text, ${actor}::text, ${reason}::text
    ) as result
  `;
  return readWrite(rows[0]?.result);
}

/** صرفٌ نقديٌّ لكلِّ بنودِ المسوّقِ المعتمدةِ المستحقّةِ — قرارُ المالكِ: لا نظامَ دفعٍ، فالتحويلُ يدويٌّ موثَّقٌ. */
export async function adminPayCommissions(
  sql: Sql,
  marketerId: string,
  method: string,
  notes: string,
  actor: string,
): Promise<ReferralWriteOutcome> {
  // البنودُ المستحقةُ تُجمعُ أولاً (لا يصرفُ الدفعُ بنداً قبلَ أجَلِهِ)، ثم
  // تُمرَّر مصفوفةً إلى الدالّةِ الذرّيّةِ — فارغةً تعني «لا شيءَ قابلٌ للصرفِ».
  const payable = await sql<{ id: string }[]>`
    select l.id from commission_ledger l
     where l.marketer_id = ${marketerId}::uuid
       and l.status in ('approved', 'payable')
       and l.payout_id is null
       and l.eligible_at <= now()
     order by l.created_at
  `;
  const ids = payable.map((r) => String(r.id));
  if (ids.length === 0) {
    return { ok: true, error: null, changed: false, amount: 0, entries: 0 };
  }
  const rows = await sql<{ result: unknown }[]>`
    select referral_pay_commissions(
      ${marketerId}::uuid, ${ids}::uuid[], ${method}::text, ${notes}::text, ${actor}::text
    ) as result
  `;
  return readWrite(rows[0]?.result);
}

/** استبدالُ مكافآتِ السائقِ الشريكِ برصيدِ اشتراكٍ — مسارُ السائقِ وحدَهُ. */
export async function adminConvertToCredit(
  sql: Sql,
  marketerId: string,
  actor: string,
): Promise<ReferralWriteOutcome> {
  const rows = await sql<{ result: unknown }[]>`
    select referral_convert_commission_to_credit(
      ${marketerId}::uuid, ${actor}::text
    ) as result
  `;
  return readWrite(rows[0]?.result);
}

/** تصحيحُ إسنادٍ: نقلُ مستخدمٍ إلى مسوّقٍ آخرَ معَ عكسِ استحقاقاتِ القديمِ وتدقيقٍ كاملٍ. */
export async function adminReassignAttribution(
  sql: Sql,
  userId: string,
  newMarketerId: string,
  reason: string,
  actor: string,
): Promise<ReferralWriteOutcome> {
  const rows = await sql<{ result: unknown }[]>`
    select referral_reassign_attribution(
      ${userId}::uuid, ${newMarketerId}::uuid, ${reason}::text, ${actor}::text
    ) as result
  `;
  return readWrite(rows[0]?.result);
}
