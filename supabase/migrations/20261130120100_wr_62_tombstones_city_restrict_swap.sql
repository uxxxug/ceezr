-- migration-phase: contract
-- ============================================================================
-- الغرض: WR-62 (ADR 0325 · ملحق ADR 0322) — عكسُ `on delete cascade` على
--   `wasla_code_tombstones.city_id` إلى `on delete restrict` (الخطة B المثبتة).
-- الحالة: منفَّذ فعلياً — 2026-11-30.
-- ينتمي إلى: supabase/migrations
--
-- ## لماذا يُعكَسُ ما قرّرَه `20261129120000`
--   ترويسةُ تلكَ الهجرةِ اختارت `cascade` بحجّةِ أنَّ المدينةَ لا تُحذَفُ في الإنتاجِ ما دامَ
--   صفُّ المستخدمِ المُجهَّلِ يمنعُها. لكنَّ الحجّةَ تقومُ على سلوكِ جدولٍ آخرَ لا على قيدِ هذا
--   الجدول: يكفي حذفٌ صلبٌ لصفوفِ `users` (يدُ مشغِّلٍ أو أداةُ تنظيفٍ) ثمَّ حذفُ المدينةِ
--   لتختفيَ شواهدُ الرموزِ الممحوّةِ صامتةً — فيعودُ رمزٌ مطبوعٌ قديمٌ قابلًا للإسنادِ لإنسانٍ
--   آخر. والشاهدُ وجودُه هوَ الضمانُ، فلا يُحذَفُ تتاليًا: `restrict` يجعلُ حذفَ مدينةٍ لها
--   شاهدٌ خطأً صريحًا (`23503`) يقرؤه مَن يحذف.
--
-- ## لماذا يسبقُ طورُ `contract` طورَ `validate` (البوابة 3 على PostgreSQL 17)
--   الخطةُ الأولى (`expand` يُضيفُ `restrict not valid` ← `validate` ← `contract` يُسقِطُ
--   `cascade`) سقطت في التجربة: ما دامَ القيدانِ متعايشَينِ يُنفِّذُ `cascade` حذفَ صفوفِ
--   `wasla_code_tombstones` قبلَ أن يُفحَصَ `restrict`، فيمرُّ حذفُ المدينةِ وتضيعُ الشواهد.
--   فالتبديلُ ههنا **ذرّيٌّ في معاملةٍ واحدةٍ** (يملكُها المُطبِّق؛ لا `begin` في الملف):
--   يُضافُ `restrict not valid` بحارسِ `pg_constraint` ثمَّ يُسقَطُ `cascade` — فلا لحظةَ
--   يتعايشانِ فيها خارجَ المعاملة. والمصادقةُ (`validate constraint`) في الملفِّ التالي
--   `20261130120200` بقفلٍ أخفّ. و`not valid` يُنفَذُ على كلِّ حذفٍ جديدٍ فورَ الإضافة.
--
-- ## الاسترجاع (idempotent)
--   الإضافةُ بحارسِ `pg_constraint`، والإسقاطُ بـ`if exists` — يُطبَّقُ الملفُّ مرّتينِ بلا خطأ
--   (مقيسٌ في `tests/integration/wr-62-tombstones-restrict.test.ts`).
--
-- ## التراجع
--   `alter table wasla_code_tombstones add constraint wasla_code_tombstones_city_id_fkey
--      foreign key (city_id) references cities(id) on delete cascade not valid;`
--   ثمَّ `alter table wasla_code_tombstones drop constraint if exists
--      wasla_code_tombstones_city_id_restrict_fkey;` — في معاملةٍ واحدةٍ كذلك. لا بياناتَ تُفقَد.
-- ============================================================================

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.wasla_code_tombstones'::regclass
       and conname = 'wasla_code_tombstones_city_id_restrict_fkey'
  ) then
    alter table wasla_code_tombstones
      add constraint wasla_code_tombstones_city_id_restrict_fkey
      foreign key (city_id) references cities(id) on delete restrict not valid;
  end if;
end;
$$;

alter table wasla_code_tombstones
  drop constraint if exists wasla_code_tombstones_city_id_fkey;
