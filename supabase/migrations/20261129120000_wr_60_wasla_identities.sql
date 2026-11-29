-- migration-phase: expand
-- ============================================================================
-- الغرض: WR-60 — أساسُ معرّفِ وصلةَ (Wasla ID) · المرحلة 0 من شبكة الثقة (ADR 0322).
--   ١. `wasla_identities`: صفٌّ واحدٌ لكلِّ مستخدمٍ يحملُ معرّفَه العامَّ الثابتَ
--      (`WSL-XXXX-XXXX-C`) ورقمَ إصدارِ رمزِ QR (`qr_token_version`) وخانةَ ربطٍ مستقبليٍّ
--      بهويّةِ CORE (`core_identity_id`، فارغةٌ في المرحلة 0 — لا ربطَ تشغيليًّا).
--   ٢. دوالُّ الترميزِ (مرآةٌ حرفيّةٌ لـ`packages/domain/identity/wasla-code.ts`):
--      أبجديّةُ Crockford Base32، وحرفُ تحقّقٍ Luhn mod 32، و`wasla_code_from_bytes`.
--      التطابقُ تفرضُه متّجهاتٌ مشتركةٌ (`packages/domain/identity/wasla-code.vectors.json`)
--      في اختبارِ الوحدةِ (`tests/unit/wasla-code.test.ts`) واختبارِ التكاملِ على القاعدةِ
--      (`tests/integration/wasla-identities.test.ts`).
--   ٣. الإسناد: `assign_wasla_identity(user_id)` تُولِّدُ من `gen_random_bytes(5)` (pgcrypto،
--      عشوائيّةٌ تشفيريّةٌ) وتُعيدُ المحاولةَ **ثماني مرّاتٍ على الأكثر** عندَ تصادمِ `unique`
--      ثمَّ ترفعُ خطأً صريحًا — لا حلقةَ مفتوحةً ولا رمزَ مكرَّرًا صامتًا. 40 بتًّا ≈ 1.1×10¹²
--      قيمة، فاحتمالُ ثماني تصادماتٍ متتاليةٍ عندَ مليونِ مستخدمٍ ≈ (10⁻⁶)⁸.
--   ٤. مُشغِّلُ `after insert` على `users` يُسنِدُ المعرّفَ لكلِّ حسابٍ جديدٍ في المعاملةِ
--      نفسِها؛ فـ`/v1/me` يبقى **قراءةً فقط** (ADR 0035) ولا يُولِّدُ شيئًا.
--   الملءُ الرجعيُّ للحساباتِ القائمةِ في هجرةِ `backfill` المنفصلةِ (`20261129120100`).
-- الحالة: منفَّذ فعلياً — 2026-11-29.
-- ينتمي إلى: supabase/migrations
-- يُستخدم من: `packages/infrastructure/identity/viewer-account.ts` ·
--   `packages/infrastructure/identity/session-bootstrap-snapshot.ts` (قراءةٌ بـ`left join`).
--
-- ## الأمن
--   - RLS مفعّلٌ وكلُّ صلاحيّةٍ مسحوبةٌ من `public, anon, authenticated`: البوّابةُ وحدَها
--     (دورُ الخدمة) تقرأ. الدوالُّ كذلك.
--   - لا `users.id` ولا `telegram_id` في المعرّفِ العامِّ ولا في رمزِ QR (ADR 0322 §٤).
--
-- ## التوافق (لا يكسرُ الإصدارَ السابق)
--   - جدولٌ جديدٌ فارغٌ ودوالُّ جديدةٌ ومُشغِّلٌ جديد؛ لا عمودَ يتغيّرُ في جدولٍ قائم.
--   - الإصدارُ السابقُ من البوّابةِ لا يقرأُ الجدول؛ والمُشغِّلُ لا يُغيِّرُ صفَّ `users`.
--
-- ## التراجع (آمن)
--   1) شيفرةً: البوّابةُ السابقةُ لا تقرأُ هذا الجدول (الحقولُ الجديدةُ في `/v1/me` تغيبُ فقط).
--   2) قاعدةً: `drop trigger if exists users_assign_wasla_identity on users;` ثمَّ
--      `drop function if exists users_assign_wasla_identity(), assign_wasla_identity(uuid),
--       generate_wasla_code(), wasla_code_from_bytes(bytea), wasla_code_check_char(text),
--       wasla_code_alphabet();` ثمَّ `drop table if exists wasla_identities;`
--      — بعدَ إعادةِ `erase_my_account`/`export_my_data` من `20261120150300`/`20261110120500`.
-- ============================================================================

-- pgcrypto قائمٌ منذ `20260806120000`؛ يُعادُ التصريحُ به صونًا لقاعدةٍ تُبنى من الصفر.
create extension if not exists pgcrypto;

-- ── ١) الجدول ──────────────────────────────────────────────────────────────────
create table if not exists wasla_identities (
  user_id           uuid primary key references users(id) on delete cascade,
  -- القاعدة 0.4: مدينةُ الحسابِ لحظةَ الإصدارِ (من `users.city_id`) — للعزلِ التشغيليِّ
  -- وحدَه؛ المعرّفُ نفسُه لا يتغيّرُ بتغيّرِ المدينة.
  city_id           uuid not null references cities(id),
  wasla_code        text not null,
  qr_token_version  integer not null default 1,
  qr_rotated_at     timestamptz,
  core_identity_id  uuid,
  created_at        timestamptz not null default now(),
  constraint wasla_identities_code_unique unique (wasla_code),
  constraint wasla_identities_code_format
    check (wasla_code ~ '^WSL-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]$'),
  constraint wasla_identities_qr_version_positive check (qr_token_version >= 1)
);

alter table wasla_identities enable row level security;
revoke all on table wasla_identities from public, anon, authenticated;

comment on table wasla_identities is
  'WR-60 (ADR 0322): معرّفُ وصلةَ العامُّ الثابتُ لكلِّ مستخدمٍ وإصدارُ رمزِ QR. ceezr مُصدِرُه في المرحلة 0؛ core_identity_id للربطِ المستقبليِّ مع CORE.';
comment on column wasla_identities.wasla_code is
  'المرجعُ الخارجيُّ الثابت: WSL-XXXX-XXXX-C (Crockford Base32 + Luhn mod 32). لا يتغيّرُ بتدويرِ QR.';
comment on column wasla_identities.qr_token_version is
  'يزيدُ عندَ تدويرِ رمزِ QR فيُبطِلُ كلَّ رمزٍ موقَّعٍ سابق.';
comment on column wasla_identities.core_identity_id is
  'فارغٌ في المرحلة 0. يُملأُ حينَ يُربَطُ المستخدمُ بهويّةِ CORE (identity_public_handle في wasla-core).';

-- ── ٢) الترميز — مرآةُ `packages/domain/identity/wasla-code.ts` ──────────────────
create or replace function wasla_code_alphabet()
returns text language sql immutable parallel safe set search_path = public, pg_temp
as $$ select '0123456789ABCDEFGHJKMNPQRSTVWXYZ'::text $$;
revoke all on function wasla_code_alphabet() from public, anon, authenticated;

/** حرفُ التحقّقِ: Luhn mod 32 على الأبجديّةِ نفسِها، من اليمينِ بعاملٍ يبدأُ بـ2. */
create or replace function wasla_code_check_char(p_payload text)
returns text
language plpgsql
immutable
parallel safe
set search_path = public, pg_temp
as $$
declare
  v_alphabet constant text := wasla_code_alphabet();
  v_base     constant integer := 32;
  v_factor   integer := 2;
  v_sum      integer := 0;
  v_addend   integer;
  v_cp       integer;
  i          integer;
begin
  if p_payload is null then
    raise exception 'WASLA_CODE_INVALID_PAYLOAD' using errcode = '22023';
  end if;
  for i in reverse length(p_payload)..1 loop
    v_cp := strpos(v_alphabet, substr(p_payload, i, 1)) - 1;
    if v_cp < 0 then
      raise exception 'WASLA_CODE_INVALID_PAYLOAD' using errcode = '22023';
    end if;
    v_addend := v_factor * v_cp;
    v_factor := case when v_factor = 2 then 1 else 2 end;
    v_addend := (v_addend / v_base) + (v_addend % v_base);
    v_sum := v_sum + v_addend;
  end loop;
  return substr(v_alphabet, ((v_base - (v_sum % v_base)) % v_base) + 1, 1);
end;
$$;
revoke all on function wasla_code_check_char(text) from public, anon, authenticated;

/** خمسُ بايتاتٍ (40 بتًّا) → `WSL-XXXX-XXXX-C`، البتُّ الأعلى أوّلًا. */
create or replace function wasla_code_from_bytes(p_bytes bytea)
returns text
language plpgsql
immutable
parallel safe
set search_path = public, pg_temp
as $$
declare
  v_alphabet constant text := wasla_code_alphabet();
  v_value    bigint := 0;
  v_payload  text := '';
  i          integer;
begin
  if p_bytes is null or length(p_bytes) <> 5 then
    raise exception 'WASLA_CODE_INVALID_BYTES' using errcode = '22023';
  end if;
  for i in 0..4 loop
    v_value := (v_value << 8) | get_byte(p_bytes, i);
  end loop;
  for i in reverse 7..0 loop
    v_payload := v_payload || substr(v_alphabet, ((v_value >> (i * 5)) & 31)::integer + 1, 1);
  end loop;
  return 'WSL-' || substr(v_payload, 1, 4) || '-' || substr(v_payload, 5, 4) || '-'
    || wasla_code_check_char(v_payload);
end;
$$;
revoke all on function wasla_code_from_bytes(bytea) from public, anon, authenticated;

/**
 * رمزٌ جديدٌ من عشوائيّةٍ تشفيريّة. `extensions` في مسارِ هذه الدالّةِ وحدَها لأنَّ pgcrypto
 * هناكَ في Supabase؛ وهي `invoker`. أمّا دوالُّ `security definer` أدناه فمسارُها
 * `public, pg_temp` حرفاً (حاجزُ adversarial-security)، وتصلُ إلى العشوائيّةِ عبرَ هذه الدالّةِ
 * التي تحملُ مسارَها الخاصَّ، فلا يتّسعُ مسارُ أيِّ دالّةٍ معرِّفة.
 */
create or replace function generate_wasla_code()
returns text
language sql
volatile
set search_path = public, extensions, pg_temp
as $$ select wasla_code_from_bytes(gen_random_bytes(5)) $$;
revoke all on function generate_wasla_code() from public, anon, authenticated;

-- ── ٣) الإسناد بإعادةِ محاولةٍ محدودة ────────────────────────────────────────────
/**
 * يُسنِدُ معرّفًا لمستخدمٍ إن لم يكن له، ويُعيدُه. متساوي القوى: النداءُ الثاني يُعيدُ
 * القائمَ. تصادمُ `wasla_identities_code_unique` يُعادُ حتّى ثماني محاولاتٍ ثمَّ يُرفَعُ
 * `WASLA_CODE_EXHAUSTED`. تصادمُ المفتاحِ الأساسيِّ (سباقُ إسنادَينِ للمستخدمِ نفسِه)
 * يُحسَمُ بـ`on conflict (user_id) do nothing` ثمَّ قراءةِ الفائز.
 */
create or replace function assign_wasla_identity(p_user_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_max_attempts constant integer := 8;
  v_code     text;
  v_existing text;
  v_attempt  integer := 0;
begin
  if p_user_id is null then
    raise exception 'WASLA_IDENTITY_INVALID_USER' using errcode = '22023';
  end if;

  select wi.wasla_code into v_existing from wasla_identities wi where wi.user_id = p_user_id;
  if found then
    return v_existing;
  end if;

  loop
    v_attempt := v_attempt + 1;
    v_code := generate_wasla_code();
    begin
      insert into wasla_identities (user_id, city_id, wasla_code)
      select u.id, u.city_id, v_code from users u where u.id = p_user_id
      on conflict (user_id) do nothing;
      select wi.wasla_code into v_existing from wasla_identities wi where wi.user_id = p_user_id;
      if v_existing is null then
        raise exception 'WASLA_IDENTITY_UNKNOWN_USER' using errcode = '23503';
      end if;
      return v_existing;
    exception when unique_violation then
      if v_attempt >= v_max_attempts then
        raise exception 'WASLA_CODE_EXHAUSTED' using errcode = '23505',
          detail = format('attempts=%s', v_attempt);
      end if;
    end;
  end loop;
end;
$$;
revoke all on function assign_wasla_identity(uuid) from public, anon, authenticated;

-- ── ٤) المُشغِّل ───────────────────────────────────────────────────────────────
create or replace function users_assign_wasla_identity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform assign_wasla_identity(new.id);
  return new;
end;
$$;
revoke all on function users_assign_wasla_identity() from public, anon, authenticated;

drop trigger if exists users_assign_wasla_identity on users;
create trigger users_assign_wasla_identity
  after insert on users
  for each row execute function users_assign_wasla_identity();
