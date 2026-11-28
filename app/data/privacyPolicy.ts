// app/data/privacyPolicy.ts
// Privacy policy content shown on the public /privacy-policy screen.
// Keep in sync with Inspect-Backend/src/presentation/public/privacy-policy.html

export const PRIVACY_CONTACT_EMAIL = "info@sparkvision.sa";
export const PRIVACY_LAST_UPDATED = "2026-11-26";

export type PolicySection = { heading: string; body: string[] };
export type PolicyContent = {
  title: string;
  lastUpdatedLabel: string;
  intro: string;
  sections: PolicySection[];
};

export const privacyPolicy: Record<"en" | "ar", PolicyContent> = {
  en: {
    title: "Privacy Policy",
    lastUpdatedLabel: "Last updated",
    intro:
      "This Privacy Policy explains how ValueTech (\"we\", \"us\") collects, uses and protects your information when you use the ValueTech asset inspection app and related services.",
    sections: [
      {
        heading: "1. Information we collect",
        body: [
          "Account information: your phone number, name, username, password (stored only as a secure hash), company, role and the cities you serve.",
          "Inspection content: photos, videos, audio recorded with videos, notes, form answers, scanned codes and text recognized from images that you capture or enter during inspections.",
          "Location: when you allow it, your device location is used while you work on an inspection to tag the project with its address.",
          "Device and usage data: basic technical information such as app version, device type and error logs needed to keep the service working.",
        ],
      },
      {
        heading: "2. How we use your information",
        body: [
          "To create and secure your account, including sending one-time verification codes by SMS.",
          "To provide the inspection service: storing, syncing and sharing inspection projects, assets and media with your company and the people you work with.",
          "To keep the app working offline and sync your work when you are back online.",
          "To maintain, secure and improve the service and to comply with legal obligations.",
        ],
      },
      {
        heading: "3. Device permissions",
        body: [
          "Camera and microphone: to capture inspection photos and videos with audio.",
          "Photos and media: to pick existing media and save captured media to your device.",
          "Location: to record where an inspection takes place.",
          "You can deny or revoke any permission in your device settings. Some features may not work without them.",
        ],
      },
      {
        heading: "4. Sharing your information",
        body: [
          "We do not sell your personal information.",
          "Inspection data is visible to authorized members of your company and to parties you choose to share it with.",
          "We use trusted service providers to operate the service, such as cloud hosting, database, media storage and SMS delivery providers. They process data only on our behalf.",
          "We may disclose information when required by law or to protect our rights and users.",
        ],
      },
      {
        heading: "5. Storage and security",
        body: [
          "Your data is stored on secured cloud servers and transmitted using encryption where supported. Login credentials on your device are kept in secure storage.",
          "Some data is cached on your device to allow offline work. It is removed when you log out.",
          "No method of storage or transmission is completely secure, but we take reasonable measures to protect your information.",
        ],
      },
      {
        heading: "6. Data retention",
        body: [
          "We keep your information for as long as your account is active or as needed to provide the service and meet legal, accounting or contractual requirements.",
        ],
      },
      {
        heading: "7. Your rights",
        body: [
          "You may request access to, correction of, or deletion of your personal information by contacting us using the details below.",
          "You can delete your account at any time from \"Delete account\" in the app (login screen or profile menu) or on our website at /delete-account. This removes your phone number, name, username, service cities, password and sign-in sessions immediately.",
          "Projects, folders, assets, media and inspection records you created for a company belong to that company and are kept after your account is deleted; they will no longer show your name.",
        ],
      },
      {
        heading: "8. Children",
        body: [
          "The app is intended for professional use and is not directed at children. We do not knowingly collect information from children.",
        ],
      },
      {
        heading: "9. Changes to this policy",
        body: [
          "We may update this policy from time to time. Changes take effect when published here, and the date above will be updated.",
        ],
      },
      {
        heading: "10. Contact us",
        body: [
          `If you have questions about this policy or your data, contact us at ${PRIVACY_CONTACT_EMAIL}.`,
        ],
      },
    ],
  },
  ar: {
    title: "سياسة الخصوصية",
    lastUpdatedLabel: "آخر تحديث",
    intro:
      "توضح سياسة الخصوصية هذه كيف تقوم ValueTech (\"نحن\") بجمع معلوماتك واستخدامها وحمايتها عند استخدامك تطبيق ValueTech لفحص الأصول والخدمات المرتبطة به.",
    sections: [
      {
        heading: "١. المعلومات التي نجمعها",
        body: [
          "معلومات الحساب: رقم الجوال، الاسم، اسم المستخدم، كلمة المرور (تُحفظ بصيغة مشفّرة فقط)، الشركة، الدور الوظيفي، والمدن التي تخدمها.",
          "محتوى الفحص: الصور ومقاطع الفيديو والصوت المسجّل مع الفيديو والملاحظات وإجابات النماذج والرموز الممسوحة والنصوص المستخرجة من الصور التي تلتقطها أو تدخلها أثناء الفحص.",
          "الموقع: عند سماحك بذلك، يُستخدم موقع جهازك أثناء العمل على الفحص لتحديد عنوان المشروع.",
          "بيانات الجهاز والاستخدام: معلومات تقنية أساسية مثل إصدار التطبيق ونوع الجهاز وسجلات الأخطاء اللازمة لاستمرار عمل الخدمة.",
        ],
      },
      {
        heading: "٢. كيف نستخدم معلوماتك",
        body: [
          "لإنشاء حسابك وحمايته، بما في ذلك إرسال رموز التحقق لمرة واحدة عبر الرسائل النصية.",
          "لتقديم خدمة الفحص: حفظ مشاريع الفحص والأصول والوسائط ومزامنتها ومشاركتها مع شركتك ومن تعمل معهم.",
          "لتمكين العمل دون اتصال ومزامنة عملك عند عودة الاتصال.",
          "لصيانة الخدمة وحمايتها وتحسينها والالتزام بالمتطلبات النظامية.",
        ],
      },
      {
        heading: "٣. أذونات الجهاز",
        body: [
          "الكاميرا والميكروفون: لالتقاط صور الفحص ومقاطع الفيديو مع الصوت.",
          "الصور والوسائط: لاختيار وسائط موجودة وحفظ الوسائط الملتقطة على جهازك.",
          "الموقع: لتسجيل مكان إجراء الفحص.",
          "يمكنك رفض أي إذن أو إلغاؤه من إعدادات جهازك، وقد لا تعمل بعض الميزات بدونه.",
        ],
      },
      {
        heading: "٤. مشاركة معلوماتك",
        body: [
          "نحن لا نبيع معلوماتك الشخصية.",
          "تكون بيانات الفحص متاحة للأعضاء المصرّح لهم في شركتك وللجهات التي تختار مشاركتها معهم.",
          "نستعين بمزوّدي خدمات موثوقين لتشغيل الخدمة مثل الاستضافة السحابية وقواعد البيانات وتخزين الوسائط وإرسال الرسائل النصية، ويعالجون البيانات نيابةً عنا فقط.",
          "قد نفصح عن المعلومات إذا تطلّب النظام ذلك أو لحماية حقوقنا ومستخدمينا.",
        ],
      },
      {
        heading: "٥. التخزين والأمان",
        body: [
          "تُخزَّن بياناتك على خوادم سحابية محمية وتُنقل باستخدام التشفير حيثما كان مدعومًا، وتُحفظ بيانات الدخول على جهازك في تخزين آمن.",
          "يتم حفظ بعض البيانات مؤقتًا على جهازك لتمكين العمل دون اتصال، وتُحذف عند تسجيل الخروج.",
          "لا توجد وسيلة تخزين أو نقل آمنة تمامًا، لكننا نتخذ إجراءات معقولة لحماية معلوماتك.",
        ],
      },
      {
        heading: "٦. الاحتفاظ بالبيانات",
        body: [
          "نحتفظ بمعلوماتك طوال مدة نشاط حسابك أو حسب الحاجة لتقديم الخدمة والوفاء بالمتطلبات النظامية أو المحاسبية أو التعاقدية.",
        ],
      },
      {
        heading: "٧. حقوقك",
        body: [
          "يمكنك طلب الوصول إلى معلوماتك الشخصية أو تصحيحها أو حذفها بالتواصل معنا عبر البيانات أدناه.",
          "يمكنك حذف حسابك في أي وقت من خيار \"حذف الحساب\" داخل التطبيق (شاشة تسجيل الدخول أو قائمة الملف الشخصي) أو عبر موقعنا على الرابط /delete-account، ويؤدي ذلك إلى حذف رقم جوالك واسمك واسم المستخدم ومدن الخدمة وكلمة المرور وجلسات تسجيل الدخول فورًا.",
          "المشاريع والمجلدات والأصول والوسائط وسجلات الفحص التي أنشأتها لصالح شركة هي ملك لتلك الشركة ويتم الاحتفاظ بها بعد حذف حسابك، ولن يظهر اسمك فيها.",
        ],
      },
      {
        heading: "٨. الأطفال",
        body: [
          "التطبيق مخصص للاستخدام المهني وغير موجّه للأطفال، ولا نجمع معلومات من الأطفال عن علم.",
        ],
      },
      {
        heading: "٩. التغييرات على هذه السياسة",
        body: [
          "قد نقوم بتحديث هذه السياسة من وقت لآخر، وتسري التغييرات عند نشرها هنا مع تحديث التاريخ أعلاه.",
        ],
      },
      {
        heading: "١٠. تواصل معنا",
        body: [
          `إذا كانت لديك أسئلة حول هذه السياسة أو بياناتك، تواصل معنا عبر ${PRIVACY_CONTACT_EMAIL}.`,
        ],
      },
    ],
  },
};
