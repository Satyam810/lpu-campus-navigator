import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';

// Every user-facing string goes through i18n (plan non-negotiable 7).
// English only in R1; Hindi ("hi") is added in R2.
void i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: 'en',
  fallbackLng: 'en',
  supportedLngs: ['en'],
  interpolation: { escapeValue: false }, // React already escapes output
  initAsync: false,
});

export { i18n };
