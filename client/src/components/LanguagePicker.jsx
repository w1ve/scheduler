import { useI18n } from '../i18n/index.js';
import { LANGUAGES } from '../config.js';

/**
 * Site language picker. Hidden inside a club scheduler, where the club's
 * administrators choose the language for everyone.
 */
export default function LanguagePicker({ className = '' }) {
  const { lang, setLang, t, inClub } = useI18n();
  if (inClub) return null;
  return (
    <label className={`lang-picker ${className}`.trim()}>
      <span className="sr-only">{t('common.language')}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t('common.language')}>
        {LANGUAGES.map(([code, name]) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
