// Site facts in one place. A link that is still `null` renders as a muted "yakında" line — never as a dead "#".
export const SITE = Object.freeze({
  name: 'KAPtan',
  descriptor: 'Şirket bildirimlerini senin için okuyan yapay zekâ',
  description:
    'KAPtan, Borsa İstanbul şirketlerinin KAP bildirimlerini senin için okur: yapay zekâ kanıt toplar, yazılı kurallar karar verir, sen onaylarsın.',
  url: 'https://kaptan-seng429.vercel.app/',
  // The English page (/en/): same facts, its own words.
  en: Object.freeze({
    descriptor: 'The AI that reads company disclosures for you',
    description:
      'KAPtan reads the KAP disclosures of Borsa Istanbul companies for you: AI gathers the evidence, written rules decide, you approve.',
    path: 'en/',
  }),
  links: Object.freeze({
    githubUrl: 'https://github.com/cozalss/kaptan-seng429',
  }),
});
