// The organisations, departments and call reasons used by the demo.
// A real installation loads its own list from a file (see config/catalog.example.json).
// Officers pick a reason instead of typing one. This keeps private case details
// out of the call record and lets the app show the reason in both languages.

export const DEMO_CATALOG = {
  orgs: {
    'dubai-police': {
      en: 'Dubai Police', ar: 'شرطة دبي', hotline: '901',
      departments: {
        traffic: { en: 'Traffic', ar: 'المرور' },
        ecrime: { en: 'eCrime', ar: 'الجرائم الإلكترونية' },
        'lost-found': { en: 'Lost and Found', ar: 'المفقودات' },
      },
      reasons: {
        'accident-report': { en: 'Accident report follow-up', ar: 'متابعة بلاغ حادث' },
        'complaint-update': { en: 'Update on your complaint', ar: 'تحديث بشأن شكواك' },
        'item-found': { en: 'Your lost item was found', ar: 'تم العثور على غرضك المفقود' },
        appointment: { en: 'Your appointment', ar: 'موعدك' },
      },
    },
    'demo-bank': {
      en: 'Demo Bank', ar: 'البنك التجريبي', hotline: null,
      departments: { cards: { en: 'Card Services', ar: 'خدمات البطاقات' } },
      reasons: { 'card-query': { en: 'Question about a card payment', ar: 'استفسار عن عملية بالبطاقة' } },
    },
  },
  channels: {
    phone: { en: 'Phone call', ar: 'مكالمة هاتفية' },
    whatsapp: { en: 'WhatsApp', ar: 'واتساب' },
    video: { en: 'Video call', ar: 'مكالمة فيديو' },
  },
  mainHotline: '901',
};

const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;

export function checkCatalog(catalog) {
  const names = (list, where) => {
    if (!list || !Object.keys(list).length) throw new Error(`Catalog: ${where} is empty.`);
    for (const [id, v] of Object.entries(list)) {
      if (!ID.test(id)) throw new Error(`Catalog: "${id}" in ${where} must use lower-case letters, digits and hyphens.`);
      if (!v.en || !v.ar) throw new Error(`Catalog: "${id}" in ${where} needs both "en" and "ar".`);
    }
  };
  names(catalog.orgs, 'orgs');
  names(catalog.channels, 'channels');
  if (!catalog.mainHotline) throw new Error('Catalog: "mainHotline" is missing.');
  for (const [id, org] of Object.entries(catalog.orgs)) {
    names(org.departments, `${id}.departments`);
    names(org.reasons, `${id}.reasons`);
  }
  return catalog;
}
