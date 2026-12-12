import { useEffect } from 'react';
import { useI18n } from '../i18n/index.js';

/**
 * Transient status banner. Errors stay until dismissed; successes auto-clear.
 */
export default function Toast({ toast, onDismiss }) {
  const { t } = useI18n();
  useEffect(() => {
    if (!toast || toast.type === 'error') return undefined;
    const timer = setTimeout(onDismiss, 5000);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  return (
    <div
      className={`toast toast-${toast.type}`}
      role={toast.type === 'error' ? 'alert' : 'status'}
      aria-live="polite"
    >
      <span>{toast.message}</span>
      <button type="button" className="toast-close" onClick={onDismiss} aria-label={t('common.dismiss')}>
        &times;
      </button>
    </div>
  );
}
