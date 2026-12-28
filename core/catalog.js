// Fixed lists of organisations, departments and call reasons.
// Officers pick from a list instead of typing. This keeps private case details
// out of the call record and lets the app show the reason in several languages.

export const ORGS = {
  'dubai-police': {
    en: 'Dubai Police', ar: 'شرطة دبي',
    departments: {
      traffic: { en: 'Traffic', ar: 'المرور' },
      ecrime: { en: 'eCrime', ar: 'الجرائم الإلكترونية' },
      'lost-found': { en: 'Lost and Found', ar: 'المفقودات' },
    },
  },
  'demo-bank': {
    en: 'Demo Bank', ar: 'البنك التجريبي',
    departments: { cards: { en: 'Card Services', ar: 'خدمات البطاقات' } },
  },
};

export const REASONS = {
  'accident-report': { en: 'Accident report follow-up', ar: 'متابعة بلاغ حادث' },
  'complaint-update': { en: 'Update on your complaint', ar: 'تحديث بشأن شكواك' },
  'item-found': { en: 'Your lost item was found', ar: 'تم العثور على غرضك المفقود' },
  'card-query': { en: 'Question about a card payment', ar: 'استفسار عن عملية بالبطاقة' },
};

export const CHANNELS = {
  phone: { en: 'Phone call', ar: 'مكالمة هاتفية' },
  whatsapp: { en: 'WhatsApp', ar: 'واتساب' },
  video: { en: 'Video call', ar: 'مكالمة فيديو' },
};
