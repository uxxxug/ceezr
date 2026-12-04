# WR-82 — صفحتا `wasla-backup` لـGoogle OAuth Branding (2026-12-03)

## المطلوب من Google (مصدرُه: [Manage App Branding](https://support.google.com/cloud/answer/15549049))

- روابطُ الرئيسيّةِ وسياسةِ الخصوصيّةِ وشروطِ الخدمةِ مطلوبةٌ لكلِّ تطبيقٍ خارجيٍّ إنتاجيّ.
- الرئيسيّةُ على نطاقٍ مُتحقَّقٍ يملكُه المطوِّر، تصفُ التطبيق، ليست صفحةَ دخولٍ فقط، وتربطُ بسياسةِ الخصوصيّةِ نفسِها.
- السياسةُ على نطاقِ الرئيسيّةِ نفسِه ومربوطةٌ منها، وتعلنُ الوصولَ والاستخدامَ والحفظَ والمشاركةَ لبياناتِ مستخدمي Google.
- النطاقاتُ المعتمدةُ تُضافُ قبلَ الروابط، والتحقّقُ عبرَ Search Console.

## ما نُفِّذ

| المسار | الملفّ في `start-media` |
|---|---|
| `/wasla-backup` | `wasla-backup.html` |
| `/wasla-backup/privacy` | `wasla-backup-privacy.html` |
| `/wasla-backup.css` | `wasla-backup.css` |

- ملفّاتٌ ساكنةٌ بلا سكربت؛ CSP `default-src 'none'; style-src 'self'`؛ لا مرآةَ عدِّ زوّار.
- السياسةُ تطابقُ `OFFSITE-BACKUP.md`: نطاقُ `drive.file` وحدَه، تشفيرُ age وتوقيع، الرمزُ في `/etc/wasla` (root فقط)، وسائطُ المحادثةِ مستثناة، احتفاظٌ 14 يومًا و8 أسابيع و12 شهرًا.
- لا مساسَ بخدمةِ Waslah Publisher ولا بنوعِ المستخدمِ ونطاقاتِ OAuth.

## التحقّق

- `tests/unit/wr-82-wasla-backup-pages.test.ts` (6 حالات) ومعه اختباراتُ `partner-campaign` و`wr-34-chat-media` التي تقرأُ الملفَّ نفسَه: 60/60.
- `nginx -t` بالإعدادِ الجديدِ في حاويةٍ مؤقّتةٍ `nginx:1.29-alpine` على الخادم: ناجح.
- النشرُ والاختبارُ العامُّ بعدَ الدمج.

## المتبقّي

- صفحةُ شروطِ الخدمة.
- تحقّقُ `waslareev.dpdns.org` في Search Console، وBranding، والشعار — بيدِ المالك.
