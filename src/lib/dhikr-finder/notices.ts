import type {
  INotice,
  TFinderLanguage,
  TNoticeCode,
} from "@/definitions/dhikr-finder";

// ───── SERVER-AUTHORED NOTICE COPY ──────────────────────────────

const NOTICES: Readonly<Record<TNoticeCode, Readonly<Record<TFinderLanguage, string>>>> = {
  no_match: {
    en: "No matching adhkar were found for your description. Try describing your situation with different words.",
    ar: "لم يتم العثور على أذكار مطابقة لوصفك. جرّب وصف حالتك بعبارات أخرى.",
  },
  out_of_scope: {
    en: "This finder only suggests authentic adhkar and supplications for your situation. It cannot answer religious rulings (fatwas), fiqh questions, or general chat.",
    ar: "يمكن لهذا الباحث اقتراح الأذكار والأدعية المناسبة لحالتك فقط، ولا يجيب عن الفتاوى أو الأحكام الفقهية أو المحادثات العامة.",
  },
  ruling_declined: {
    en: "This finder cannot issue religious rulings (fatwas). Please consult a qualified scholar for fiqh questions.",
    ar: "لا يُصدر هذا الباحث فتاوى أو أحكاماً فقهية. يُرجى سؤال أهل العلم المختصين في المسائل الفقهية.",
  },
  seek_support: {
    en: "If you are in immediate danger or feeling overwhelmed, please reach out to someone you trust, a local mental health professional, or emergency services right away.",
    ar: "إذا كنت في خطر فوري أو تشعر بضيق شديد يفوق طاقتك، يُرجى التواصل فوراً مع شخص تثق به أو مختص نفسي أو خدمات الطوارئ في بلدك.",
  },
  keyword_fallback: {
    en: "Smart matching is temporarily unavailable, so these verified adhkar come from keyword search without personalized explanations.",
    ar: "المطابقة الذكية غير متاحة مؤقتاً، لذلك عُرضت هذه الأذكار الموثّقة باستخدام البحث بالكلمات المفتاحية دون شرح مخصّص.",
  },
};

export function getNotice(code: TNoticeCode, language: TFinderLanguage): INotice {
  return {
    code,
    text: NOTICES[code][language],
  };
}
