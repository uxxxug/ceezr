import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

// WR-82: صفحتا `wasla-backup` لمتطلّباتِ Google OAuth Branding. يُثبِّتُ هذا الاختبارُ ما تشترطُه Google
// (رئيسيّةٌ تصفُ التطبيقَ وتربطُ بالسياسةِ نفسِها على النطاقِ نفسِه) وما تَعِدُ به السياسةُ فعلًا.
const home = readFileSync("deploy/casaos/start-media/wasla-backup.html", "utf8");
const privacy = readFileSync("deploy/casaos/start-media/wasla-backup-privacy.html", "utf8");
const nginx = readFileSync("deploy/casaos/miniapp-nginx.conf", "utf8");
const DRIVE_FILE = "https://www.googleapis.com/auth/drive.file";

describe("WR-82 · صفحتا wasla-backup", () => {
  it("الرئيسيّةُ تسمّي التطبيقَ وتصفُه وتربطُ بالسياسةِ على النطاقِ نفسِه", () => {
    expect(home).toContain("<h1>wasla-backup</h1>");
    expect(home).toContain('href="/wasla-backup/privacy"');
    expect(home).toContain(DRIVE_FILE);
  });

  it("السياسةُ تعلنُ نطاقًا واحدًا هو drive.file ولا تذكرُ نطاقًا آخرَ من Google", () => {
    const scopes = new Set(privacy.match(/https:\/\/www\.googleapis\.com\/auth\/[a-z.]+/g) ?? []);
    expect([...scopes]).toEqual([DRIVE_FILE]);
    const homeScopes = new Set(home.match(/https:\/\/www\.googleapis\.com\/auth\/[a-z.]+/g) ?? []);
    expect([...homeScopes]).toEqual([DRIVE_FILE]);
  });

  it("السياسةُ تغطّي الوصولَ والاستخدامَ والحفظَ والمشاركةَ والاستخدامَ المحدودَ والحذفَ والتواصل", () => {
    for (const s of [
      "Google user data accessed",
      "How the data is used",
      "Sharing and Limited Use",
      "Limited Use requirements",
      "https://developers.google.com/terms/api-services-user-data-policy",
      "Storage and protection",
      "Retention and deletion",
      "Revoking access",
      "mailto:privacy@waslareev.dpdns.org",
    ]) {
      expect(privacy).toContain(s);
    }
  });

  it("مددُ الاحتفاظِ في السياسةِ هي مددُ OFFSITE-BACKUP.md نفسُها", () => {
    const doc = readFileSync("deploy/casaos/OFFSITE-BACKUP.md", "utf8");
    expect(doc).toContain("| `WASLA-Backups/daily/` | كلَّ ليلة | 14 يوماً |");
    expect(doc).toContain("| 8 أسابيع |");
    expect(doc).toContain("| 12 شهراً |");
    expect(privacy).toContain(
      "<tr><td><code>WASLA-Backups/daily/</code></td><td>14 days</td></tr>",
    );
    expect(privacy).toContain(
      "<tr><td><code>WASLA-Backups/weekly/</code></td><td>8 weeks</td></tr>",
    );
    expect(privacy).toContain(
      "<tr><td><code>WASLA-Backups/monthly/</code></td><td>12 months</td></tr>",
    );
  });

  it("السياسةُ تعلنُ البيانَ غيرَ المشفّرِ ولا تعدُ بحذفٍ تلقائيٍّ للرمزِ بعدَ السحب (مراجعةُ #822)", () => {
    expect(privacy).toContain("The one unencrypted file.");
    expect(privacy).toContain("the owner's age public key (the recipient)");
    expect(privacy).not.toContain("see only ciphertext");
    expect(privacy).toContain(
      "Revocation does not delete the token file from the server automatically",
    );
    expect(privacy).not.toContain("the token is deleted from the server");
    expect(privacy).not.toContain("ويُحذَفُ الرمزُ من الخادم");
    expect(home).not.toContain("It never uploads unencrypted data.");
    const doc = readFileSync("deploy/casaos/OFFSITE-BACKUP.md", "utf8");
    expect(doc).toContain("| `wasla-<TS>.manifest` | بيانٌ بلا بيانات:");
    expect(doc).toContain(
      "**إلغاءُ الربطِ على الخادم:** بعدَ الإيقاف: `sudo rm /etc/wasla/rclone.conf*",
    );
  });

  it("لا سكربتَ ولا أصلَ خارجيًّا للأنماطِ في الصفحتَين", () => {
    for (const page of [home, privacy]) {
      expect(page).not.toContain("<script");
      expect(page).toContain('<link rel="stylesheet" href="/wasla-backup.css">');
    }
  });

  it("nginx يخدمُ المسارَين بملفّاتٍ ساكنةٍ وCSP مغلقٍ بلا مرآةِ عدّ", () => {
    for (const [path, file] of [
      ["/wasla-backup", "wasla-backup.html"],
      ["/wasla-backup/privacy", "wasla-backup-privacy.html"],
    ] as const) {
      const start = nginx.indexOf(`  location = ${path} {`);
      expect(start).toBeGreaterThan(-1);
      const block = nginx.slice(start, nginx.indexOf("\n  }\n", start));
      expect(block).toContain(`try_files /${file} =404;`);
      expect(block).toContain("default-src 'none'; style-src 'self'");
      expect(block).toContain("frame-ancestors 'none'");
      expect(block).not.toContain("mirror");
    }
    expect(nginx).toContain("location = /wasla-backup.css {");
  });
});
