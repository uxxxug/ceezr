/**
 * الغرض: منطقُ لوحةِ الشريكِ (`/partner`) — صفحةُ تيليجرامِ ويبِ آبٍ مستقلّةٌ
 *   للمسوّقِ المستقلِّ: مبادلةُ `initData` الموقَّعِ بجلسةٍ، ثمّ إمّا لوحةٌ
 *   (الرمزُ والروابطُ والأرقامُ وقائمةُ الإحالاتِ) وإمّا استمارةُ تسجيلٍ
 *   (الاسمُ والمدينةُ والبريدُ والجوالُ والموافقةُ على الشروطِ). السائقُ الشريكُ
 *   يرى لوحتَهُ في الميني‌آبِ، وإن فتحَ هذهِ الصفحةَ رأى ملخّصَهُ كذلك.
 * الحالة: منفّذ فعلياً.
 * ينتمي إلى: deploy/casaos/start-media
 * يُتوقع أن يستخدمه لاحقاً: partner.html
 *
 * لا رموزَ في المتصفّحِ بعدَ الإقفالِ: الجلسةُ في الذاكرةِ حصراً، والهويّةُ من
 * توقيعِ تيليجرامَ لا من إدخالٍ حرٍّ.
 */
(function () {
  "use strict";

  // `WR-47`: نفسُ الأصلِ — `app.*` يوجّهُ `/v1/` إلى البوّابةِ (HAProxy)، فلا CORS ولا ما قبلَ طيرانٍ.
  // الأصلُ الآخرُ (`api.*`) كانَ يُسقِطُ المبادلةَ في متصفّحِ تيليجرامَ برسالةِ «تعذّر الوصول».
  var API_BASE = "";
  var view = document.getElementById("view");
  if (view === null) return;

  var tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  if (tg !== null) {
    try { tg.ready(); tg.expand(); } catch (error) { /* أفضلُ جهدٍ */ }
  }

  var token = null; // رمزُ الجلسةِ في الذاكرةِ حصراً — لا تخزينَ محليّاً.

  // ---------------------------------------------------------------------------
  // `WR-47`: مصدرُ الحملةِ — مرآةُ `packages/application/referral/partner-campaign.ts`.
  // يُقرأُ من `?utm_source=` (صفحةُ الهبوطِ في المتصفّحِ) أو `?src=` (اللوحةُ داخلَ تيليجرامَ
  // بعدَ أن مرّرَه البوتُ)، ويُعبَرُ بهِ إلى تيليجرامَ في `start=partner-<src>-<cmp>`.
  // لا علاقةَ له بكودِ المسوّقِ (الإحالةُ في `/start` لا هنا).
  // ---------------------------------------------------------------------------
  var SOURCE_CODES = {
    instagram: "ig", ig: "ig", facebook: "fb", fb: "fb", meta: "fb",
    tiktok: "tt", tt: "tt", telegram: "tg", tg: "tg", whatsapp: "wa", wa: "wa", xx: "xx",
  };
  var campaign = (function () {
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (error) { return null; }
    var raw = String(params.get("src") || params.get("utm_source") || "").trim().toLowerCase();
    if (raw === "") return null;
    var code = SOURCE_CODES[raw] || "xx";
    var cmp = String(params.get("cmp") || params.get("utm_campaign") || "").trim().toLowerCase();
    return { src: code, cmp: /^[a-z0-9_]{1,24}$/.test(cmp) ? cmp : null };
  })();

  function track(stage) {
    if (campaign === null) return;
    try {
      window.fetch(API_BASE + "/v1/partner/campaign-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: stage, src: campaign.src, cmp: campaign.cmp }),
        keepalive: true,
      }).catch(function () { /* التتبّعُ لا يُسقِطُ الصفحة */ });
    } catch (error) { /* أفضلُ جهدٍ */ }
  }

  // ---------------------------------------------------------------------------
  // أدواتٌ صغيرةٌ
  // ---------------------------------------------------------------------------
  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function el(html) {
    var t = document.createElement("template");
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function card(inner, extraClass) {
    return el('<section class="card ' + (extraClass || "") + '">' + inner + "</section>");
  }

  function api(path, options) {
    var init = options || {};
    init.headers = { "Content-Type": "application/json" };
    if (token !== null) init.headers.Authorization = "Bearer " + token;
    return window.fetch(API_BASE + path, init).then(function (res) {
      return res.json().then(function (body) {
        return { status: res.status, ok: res.ok, body: body };
      }).catch(function () {
        return { status: res.status, ok: res.ok, body: { ok: false, error: "NETWORK" } };
      });
    });
  }

  function copyButton(value) {
    var b = el('<button class="copy" type="button">نسخ</button>');
    b.addEventListener("click", function () {
      var done = function () {
        b.textContent = "تمّ";
        window.setTimeout(function () { b.textContent = "نسخ"; }, 1500);
      };
      if (tg !== null && tg.HapticFeedback) {
        try { tg.HapticFeedback.impactOccurred("light"); } catch (error) { /* أفضلُ جهدٍ */ }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(done, function () { done(); });
      } else {
        var ta = document.createElement("textarea");
        ta.value = value;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch (error) { /* أفضلُ جهدٍ */ }
        document.body.removeChild(ta);
        done();
      }
    });
    return b;
  }

  function showError(text) {
    view.replaceChildren(card("<p>" + esc(text) + "</p>", "error-card"));
  }

  /**
   * `WR-46` — الدخولُ من المتصفّحِ أو بلا جلسةِ تيليجرامَ صالحةٍ: صفحةُ إرشادٍ أنيقةٌ بزرٍّ واحدٍ
   * يفتحُ بوتَ الشركاءِ، بلا نصٍّ تقنيٍّ (السببُ يُسجَّلُ في الخادمِ عند رفضِ المبادلةِ). ولا
   * تجاوزَ للمصادقةِ: لا لوحةَ ولا نداءَ لها بلا جلسةٍ موقَّعةٍ.
   */
  var PARTNERS_BOT_LINK =
    "https://t.me/OVVVOG_BOT?start=" +
    (campaign === null ? "partner" : "partner-" + campaign.src + (campaign.cmp ? "-" + campaign.cmp : ""));
  function showTelegramGuide() {
    var guide = card(
      '<div class="guide-icon" aria-hidden="true">' +
        '<svg viewBox="0 0 24 24" width="34" height="34"><path fill="currentColor" d="M21.9 4.3 18.7 19.4c-.2 1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13 1.4 11.5c-1-.3-1-1 .2-1.5L20.5 2.8c.9-.3 1.6.2 1.4 1.5Z"/></svg>' +
        "</div>" +
        "<h2>بوابة شركاء وصلة</h2>" +
        '<p class="guide-lead">خلّ علاقاتك تكسبك مع وصلة — لا يلزم أن تكون سائقاً أو عميلاً.</p>' +
        '<div class="guide-reward"><strong>10 ريال</strong><span>عن كل مستخدم مؤهَّل يدخل عبر رابطك</span></div>' +
        '<ul class="guide-rules">' +
        "<li>السائق يتأهّل بعد التسجيل واستيفاء المتطلبات وإكمال 5 طلبات حقيقية ناجحة.</li>" +
        "<li>العميل يتأهّل بعد التسجيل وإكمال 3 طلبات حقيقية ناجحة.</li>" +
        "<li>زيارة الرابط أو التسجيل وحده لا يُحتسب، والصرف بعد المراجعة ووفق جدول الصرف المعتمد.</li>" +
        "</ul>" +
        '<p class="guide-lead">لوحة الشركاء تُفتح من داخل تيليجرام لحماية حسابك والتحقق من هويتك.</p>' +
        '<ol class="guide-steps">' +
        "<li>اضغط الزر أدناه لفتح بوت «شركاء وصلة».</li>" +
        "<li>اضغط «ابدأ» ثم «فتح لوحة الشركاء».</li>" +
        "<li>تابع روابطك وإنجازاتك ومكافآتك من لوحة واحدة.</li>" +
        "</ol>" +
        '<a class="primary guide-cta" href="' + PARTNERS_BOT_LINK + '" rel="noopener">افتح بوابة الشركاء في Telegram</a>',
      "guide-card",
    );
    var cta = guide.querySelector(".guide-cta");
    if (cta !== null) cta.addEventListener("click", function () { track("telegram_click"); });
    if (cta !== null && tg !== null && typeof tg.openTelegramLink === "function" && tg.initData) {
      // داخلَ تيليجرامَ: الرابطُ يُفتحُ في التطبيقِ نفسِه لا في متصفّحٍ خارجيٍّ.
      cta.addEventListener("click", function (event) {
        event.preventDefault();
        try { tg.openTelegramLink(PARTNERS_BOT_LINK); } catch (error) { window.location.href = PARTNERS_BOT_LINK; }
      });
    }
    view.replaceChildren(guide);
  }

  // ---------------------------------------------------------------------------
  // الجلسةُ: مبادلةُ initData الموقَّعِ
  // ---------------------------------------------------------------------------
  function exchangeSession() {
    var initData = tg !== null ? tg.initData || "" : "";
    if (initData === "") {
      showTelegramGuide();
      return Promise.resolve(false);
    }
    return window
      .fetch(API_BASE + "/v1/session/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ initData: initData }),
      })
      .then(function (res) {
        return res.json().then(function (body) {
          return { status: res.status, body: body };
        });
      })
      .then(function (r) {
        if (r.status === 201 && r.body && typeof r.body.accessToken === "string") {
          if (token === null) track("panel_open");
          token = r.body.accessToken;
          return true;
        }
        if (r.body && r.body.error === "INIT_DATA_EXPIRED") {
          showError("انتهت صلاحية الجلسة — أغلق اللوحة وافتحها من جديد.");
        } else if (r.status >= 500) {
          showError("تعذّر الوصول إلى الخدمة الآن — أعد المحاولة بعد قليل.");
        } else {
          // توقيعٌ لا يعودُ إلى بوتاتِ وصلة أو بياناتٌ غيرُ صالحةٍ: الإرشادُ إلى البوتِ لا رسالةٌ تقنيّة.
          showTelegramGuide();
        }
        return false;
      })
      .catch(function () {
        showError("تعذّر الوصول إلى الخدمة الآن — تحقّق من الاتصال ثم أعد المحاولة.");
        return false;
      });
  }

  // ---------------------------------------------------------------------------
  // لوحةُ المسوّقِ
  // ---------------------------------------------------------------------------
  /** مبالغُ الدفترِ بالريالِ لا بالهللاتِ (كتابةُ القيدِّ بالوحداتِ الكبرى). */
  function fmtSar(amount) {
    var v = Number(amount) || 0;
    // أرقامٌ لاتينيّةٌ كبقيّةِ الخلايا — «٠» الهنديّةُ تبدو نقطةً بخطِّ Tajawal (WR-47).
    return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }

  function statCell(value, label) {
    return '<div class="stat"><b>' + esc(value) + "</b><span>" + esc(label) + "</span></div>";
  }

  function linkItem(label, url) {
    var row = el(
      '<div class="link-item"><div class="meta"><small>' + esc(label) +
      '</small><span>' + esc(url) + "</span></div></div>",
    );
    row.appendChild(copyButton(url));
    return row;
  }

  function renderPanel(summary, links) {
    var l = summary.ledger || {};
    var isDriver = summary.marketerKind === "driver";
    var holdNote = isDriver
      ? "أرباحك تُصرف نقداً بعد 6 أشهر من استحقاقها، ويمكنك استبدالها باشتراكاتك الشهرية من لوحة الإدارة."
      : "أرباحك تُصرف نقداً بعد 4 أشهر من استحقاقها.";
    var main = card(
      "<h2>رمزُ الإحالةِ الخاصُّ بكِ</h2>" +
        '<div class="code-row"><bdi dir="ltr">' + esc(summary.code) + "</bdi></div>" +
        '<div class="link-row"></div>' +
        '<p class="ledger-note">كلُّ مستخدمٍ مسجَّلٍ عبرَ روابطِكَ يُحتسبُ بعدَ إتمامِهِ العملياتِ المطلوبةَ: ' +
        "5 مشاويرَ للسائقِ و3 للعميل — بمكافأةِ 10 ريالاتٍ للمستخدمِ المؤهَّلِ. " +
        esc(holdNote) +
        "</p>",
    );
    main.querySelector(".code-row").appendChild(copyButton(summary.code));
    var rows = main.querySelector(".link-row");
    rows.appendChild(linkItem("الرابطُ الموحَّدُ (اختيارُ كابتن/راكب)", links.unified));
    rows.appendChild(linkItem("الرابطُ المباشرُ للعملاءِ", links.customerDirect));
    rows.appendChild(linkItem("الرابطُ المباشرُ للسائقين", links.driverDirect));
    // لا يُعرضُ `links.miniappCustomer`: يفتحُ بوتَ العميلِ نفسَه كالرابطِ المباشرِ للعملاءِ
    // فكانَ تكراراً في اللوحة (أمرُ المالكِ 2026-11-10). الحقلُ باقٍ في الـAPI لشاشةِ السائق.
    view.replaceChildren(main);

    var d = summary.drivers || {};
    var c = summary.customers || {};
    var stats = card(
      "<h2>أرقامُكِ</h2><div class=\"stats\">" +
        statCell((summary.visits && summary.visits.uniqueVisitors) || 0, "زائرٌ فريدٌ") +
        statCell(summary.registrations || 0, "تسجيلٌ عبرَكَ") +
        statCell(d.qualified || 0, "سائقٌ مؤهَّلٌ") +
        statCell(c.qualified || 0, "عميلٌ مؤهَّلٌ") +
        statCell(fmtSar(l.pending || 0), "ريالٌ قيدَ الانتظارِ") +
        statCell(fmtSar((l.approved || 0) + (l.paid || 0)), "ريالٌ معتمدٌ ومصروفٌ") +
        "</div>",
    );
    view.appendChild(stats);

    renderReferrals();
  }

  function referralBadge(item) {
    if (item.qualified) return '<span class="badge qualified">مؤهَّلٌ</span>';
    if ((item.completedOrders || 0) > 0) {
      return '<span class="badge progress">' +
        esc(item.completedOrders) + " / " + esc(item.requiredOrders) + "</span>";
    }
    return '<span class="badge zero">لم يبدأ</span>';
  }

  function renderReferrals() {
    var wrap = card('<h2>إحالاتُكِ <small>الأحدثُ أولاً</small></h2><div class="tabs">' +
      '<button type="button" data-kind="driver" aria-pressed="true">السائقون</button>' +
      '<button type="button" data-kind="customer" aria-pressed="false">العملاء</button>' +
      '</div><div class="list"></div>');
    var list = wrap.querySelector(".list");
    var tabs = wrap.querySelectorAll(".tabs button");

    function load(kind) {
      list.replaceChildren(el('<div class="empty"><p>جارٍ التحميل…</p></div>'));
      api("/v1/referral/panel/referrals?kind=" + kind + "&limit=50").then(function (r) {
        if (!r.ok) {
          list.replaceChildren(el('<div class="empty"><p>تعذّر تحميلُ القائمةِ الآن.</p></div>'));
          return;
        }
        var items = (r.body && r.body.items) || [];
        if (items.length === 0) {
          list.replaceChildren(el('<div class="empty"><p>لا إحالاتٍ في هذهِ القائمةِ بعدُ.</p></div>'));
          return;
        }
        var ul = el('<ul class="referrals"></ul>');
        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          ul.appendChild(el(
            "<li><div class=\"who\"><span>" + esc(item.displayName || "مستخدم") +
            "</span><small>" + esc(item.attributedAt ? String(item.attributedAt).slice(0, 10) : "") +
            "</small></div>" + referralBadge(item) + "</li>",
          ));
        }
        list.replaceChildren(ul);
      });
    }

    for (var i = 0; i < tabs.length; i++) {
      (function (button) {
        button.addEventListener("click", function () {
          for (var j = 0; j < tabs.length; j++) {
            tabs[j].setAttribute("aria-pressed", tabs[j] === button ? "true" : "false");
          }
          load(button.getAttribute("data-kind"));
        });
      })(tabs[i]);
    }
    view.appendChild(wrap);
    load("driver");
  }

  // ---------------------------------------------------------------------------
  // استمارةُ تسجيلِ المسوّقِ المستقلِّ
  // ---------------------------------------------------------------------------
  var TERMS_TEXT =
    "أوافقُ على شروطِ برنامجِ التسويقِ بالعمولةِ في وَصْلَة: تُحتسبُ المكافأةُ للمستخدمِ الحقيقيِّ " +
    "الذي سجّلَ عبرَ روابطي وأكملَ العملياتِ المطلوبةَ، ولا تُحتسبُ العملياتُ الملغاةُ أو المكرَّرةُ. " +
    "وتُصرفُ الأرباحُ بعدَ أربعةِ أشهرٍ من استحقاقِها.";

  function renderRegister() {
    var form = card(
      "<h2>سجّل كمسوّقٍ مستقلٍّ</h2>" +
        "<form novalidate>" +
        '<label for="f-name">الاسمُ الكاملُ</label>' +
        '<input id="f-name" name="fullName" type="text" autocomplete="name" required maxlength="80">' +
        '<label for="f-city">المدينةُ</label>' +
        '<select id="f-city" name="cityId" required><option value="">جارٍ تحميلُ المدنِ…</option></select>' +
        '<label for="f-email">البريدُ الإلكترونيُّ (اختياريٌّ)</label>' +
        '<input id="f-email" name="email" type="email" autocomplete="email" maxlength="120">' +
        '<label for="f-phone">الجوالُ (اختياريٌّ)</label>' +
        '<input id="f-phone" name="phone" type="tel" autocomplete="tel" maxlength="20" dir="ltr">' +
        '<div class="terms"><input id="f-terms" type="checkbox" required>' +
        "<label for=\"f-terms\">" + esc(TERMS_TEXT) + "</label></div>" +
        '<button class="primary" type="submit">أنشئ حسابَ المسوّقِ</button>' +
        '<p class="form-msg" role="status"></p>' +
        "</form>",
    );
    view.replaceChildren(form);
    track("register_start");

    var select = form.querySelector("#f-city");
    var msg = form.querySelector(".form-msg");
    var submit = form.querySelector("button.primary");

    api("/v1/partner/cities").then(function (r) {
      var cities = r.ok && r.body && Array.isArray(r.body.cities) ? r.body.cities : [];
      if (cities.length === 0) {
        select.replaceChildren(el('<option value="">لا مدنَ متاحةً الآن</option>'));
        return;
      }
      var options = '<option value="">اخترْ مدينتك</option>';
      for (var i = 0; i < cities.length; i++) {
        options += '<option value="' + esc(cities[i].id) + '">' + esc(cities[i].name) + "</option>";
      }
      select.innerHTML = options;
    });

    var ERROR_TEXT = {
      TERMS_NOT_ACCEPTED: "وافق على الشروطِ أولاً.",
      NAME_INVALID: "اكتبِ الاسمَ الكاملَ (٣ أحرفٍ على الأقلِّ).",
      CITY_NOT_AVAILABLE: "اخترْ مدينةً منَ القائمةِ.",
      EMAIL_INVALID: "صيغةُ البريدِ غيرُ صحيحةٍ.",
      PHONE_INVALID: "صيغةُ الجوالِ غيرُ صحيحةٍ.",
      ALREADY_REGISTERED: "هذهِ الهويّةُ مسجَّلةٌ مسوّقاً بالفعل.",
    };

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      msg.className = "form-msg";
      msg.textContent = "";
      var cityId = select.value;
      if (String(form.querySelector("#f-name").value || "").trim().length < 3) {
        msg.className = "form-msg bad";
        msg.textContent = ERROR_TEXT.NAME_INVALID;
        return;
      }
      if (cityId === "") {
        msg.className = "form-msg bad";
        msg.textContent = ERROR_TEXT.CITY_NOT_AVAILABLE;
        return;
      }
      if (!form.querySelector("#f-terms").checked) {
        msg.className = "form-msg bad";
        msg.textContent = ERROR_TEXT.TERMS_NOT_ACCEPTED;
        return;
      }
      submit.disabled = true;
      api("/v1/partner/register", {
        method: "POST",
        body: JSON.stringify({
          fullName: String(form.querySelector("#f-name").value || "").trim(),
          cityId: cityId,
          email: String(form.querySelector("#f-email").value || "").trim() || null,
          phone: String(form.querySelector("#f-phone").value || "").trim() || null,
          termsAccepted: true,
          src: campaign === null ? null : campaign.src,
          cmp: campaign === null ? null : campaign.cmp,
        }),
      }).then(function (r) {
        submit.disabled = false;
        if (r.status === 201 && r.body && r.body.ok) {
          msg.className = "form-msg good";
          msg.textContent = "تمّ التسجيلُ — رمزُكَ " + (r.body.code || "") + ". جارٍ فتحُ اللوحةِ…";
          loadPanel();
          return;
        }
        var error = r.body && r.body.error ? r.body.error : "FAILED";
        if (error === "SESSION_REQUIRED" || error === "SESSION_REJECTED") {
          loadPanel(); // مبادلةٌ جديدةٌ ثمّ إعادةُ المحاولةِ منَ اللوحةِ.
          return;
        }
        msg.className = "form-msg bad";
        msg.textContent = ERROR_TEXT[error] || "تعذّرَ التسجيلُ الآن — أعدِ المحاولةَ بعدَ قليلٍ.";
      });
    });
  }

  // ---------------------------------------------------------------------------
  // البدايةُ
  // ---------------------------------------------------------------------------
  function loadPanel() {
    view.replaceChildren(card('<div class="loading"><p>جارٍ فتحُ لوحتِك…</p></div>'));
    api("/v1/referral/panel").then(function (r) {
      if (r.ok && r.body && r.body.ok) {
        renderPanel(r.body.summary, r.body.links);
        return;
      }
      var error = r.body && r.body.error ? r.body.error : "";
      if (error === "NOT_A_MARKETER") {
        renderRegister();
        return;
      }
      if (r.status === 401) {
        exchangeSession().then(function (fresh) {
          if (fresh) loadPanel();
        });
        return;
      }
      showError("تعذّرَ تحميلُ اللوحةِ الآن — أغلقها وافتحها من جديدٍ.");
    });
  }

  // زيارةُ الهبوطِ: خارجَ تيليجرامَ وحدَه (داخلَه الحدثُ `panel_open`).
  if (tg === null || !tg.initData) track("landing_visit");

  exchangeSession().then(function (authenticated) {
    if (authenticated) loadPanel();
  });
})();
