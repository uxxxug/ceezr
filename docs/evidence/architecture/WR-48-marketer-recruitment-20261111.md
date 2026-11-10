# WR-48 — استقطابُ المسوّقينَ ومكافأةُ الشركاء (الدليل)

**التاريخ:** 2026-11-11 · **القرار:** [ADR 0311](../../adr/0311-partner-to-partner-marketer-recruitment.md) ·
**الحزمة:** `docs/work-packets/wr-48-marketer-recruitment-20261111.json`

## ما كانَ موجوداً (WR-45 · WR-46 · WR-47)

- `referral_marketers` (سائقٌ شريكٌ ومستقلّ) و`referral_codes` و`referral_visits` و`referral_attributions`
  و`referral_order_events` و`commission_ledger` و`referral_audit_log`، ومكافأةُ ١٠ ريالاتٍ لكلِّ مؤهَّل.
- بوتُ الشركاء @OVVVOG_BOT يفتحُ `/partner`، وحملاتُ `partner-<src>-<cmp>` في Redis بلا هويّة.
- لوحةُ الشريكِ `/partner` (رابطان: سائقون وعملاء)، وصفحةُ الإحالاتِ في الإدارة.

## ما أُضيف

| الطبقة | الملف |
|---|---|
| الهجرات | `supabase/migrations/20261111120000…120400_wr_48_*.sql` (أنواع · جدول · تحقُّق · ٦ فهارسَ متزامنة · دوال) |
| الروابط | `packages/application/referral/referral-links.ts` (`marketerRecruitLink` · `partner_` · حدُّ ٦٤) |
| البوت | `packages/application/bots/partners-bot.ts` · `apps/gateway/src/routes/partners-webhook.ts` |
| اللوحة | `packages/application/referral/marketer-panel.ts` · `apps/gateway/src/routes/referral.ts` · `deploy/casaos/start-media/partner.{js,css,html}` |
| المخزن | `packages/infrastructure/referral/referral-store.ts` (`recordRecruitStart` · `marketerRecruitment`) |
| الإدارة | `apps/gateway/src/admin/referral-queries.ts` · `apps/gateway/src/routes/admin-ui.ts` · `apps/admin-dashboard/src/pages/referrals.ts` |

## الاختبارات (محلّيّاً، PostgreSQL 18)

- `tests/integration/wr-48-marketer-recruitment.test.ts`: **24/24** — الحالاتُ العشرونَ المطلوبةُ مرقّمةً
  (١٠ سائقين · ١٠ عملاء · ٦+٤ · ٩ ثمَّ العاشرُ ثمَّ الحادي عشر · مسوّقانِ ⇒ مكافأتان · سائقٌ شريكٌ ⇒ رصيدُ
  الاشتراك · مستقلٌّ ⇒ سجلُّ العمولات · بقاءُ المباشرة · مكافأةٌ واحدة · لا مستوياتٍ أبعد · إعادةُ الأحداث ·
  التزامن · مسوّقٌ موجود · First-Touch والتصحيحُ الإداريّ · تكرارُ التسجيل · القيدُ الفريد · التعليق ·
  العكسُ بلا حذف) وأربعُ حالاتٍ للاحتيالِ وعدمِ تأثّرِ الإحالاتِ الحاليّةِ ولوحةِ صاحبِ الدعوة.
- `tests/unit/wr-48-marketer-recruitment.test.ts`: **20/20** — الرابطُ وحدُّه وفصلُه، وترحيبُ المدعوِّ
  بثلاثِ لغات، و`?inv=`، وتسجيلُ الزيارةِ بـ`from.id` مرّةً لكلِّ تحديث، و401 للتحديثِ المزوَّر،
  و`/v1/referral/panel/recruits` (401 · 403 · 200 بلا حقولٍ حسّاسة)، والتسجيلُ الاحتياطيُّ بهويّةِ الجلسة،
  وصفحةُ الإدارةِ والهروب، ومُرمِّزُ QR (وفُكَّت رموزُه بـOpenCV لثمانيةِ روابطَ خارجَ CI).
- الوحدات كاملةً: 7509/0. والتكاملُ كاملاً: 1803 نجحَ وفشلٌ واحدٌ زمنيٌّ (`outbox-claim-index`) ينجحُ منفرداً.
- `bun run ci` محلّيّاً أخضر (عدا `check-run-manifest` الذي يحتاجُ متغيّراتِ GitHub Actions).

## ما لم يُختبر

- فتحُ الرابطِ على هاتفٍ حقيقيٍّ في تيليجرام (يحتاجُ حساباتٍ حقيقيّة) — للمالك.
- الاختبارُ على PostgreSQL 18 محلّيّاً، والإنتاجُ PostgreSQL 17.
