import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/index.js';

/**
 * Remove anything that could run script from HTML pasted into the editor.
 * The server sanitizes what is saved (the real defence), and the site's
 * Content-Security-Policy blocks inline script; this only keeps the editor
 * itself clean.
 */
function roughClean(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form').forEach((n) => n.remove());
  doc.body.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on') || ((name === 'href' || name === 'src') && val.startsWith('javascript:'))) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return doc.body.innerHTML;
}

/**
 * Small rich-text editor: a contenteditable area driven by
 * document.execCommand, with an "HTML" source toggle.
 * resetKey: change it to reload the editor from `value` (after a save).
 */
export default function HtmlEditor({ value, onChange, resetKey = 0, label }) {
  const { t } = useI18n();
  const [source, setSource] = useState(false);
  const [text, setText] = useState(value || '');
  const areaRef = useRef(null);
  const valueRef = useRef(value);
  valueRef.current = value;

  // Load the visual editor on mount, when leaving source mode, or on reset.
  useEffect(() => {
    if (!source && areaRef.current) areaRef.current.innerHTML = roughClean(valueRef.current);
    if (source) setText(valueRef.current || '');
  }, [source, resetKey]);

  function sync() {
    if (areaRef.current) onChange(areaRef.current.innerHTML);
  }

  function exec(command, arg) {
    if (!areaRef.current) return;
    areaRef.current.focus();
    document.execCommand(command, false, arg);
    sync();
  }

  function addLink() {
    const url = window.prompt(t('admin.html_link_prompt'), 'https://');
    if (url && url !== 'https://') exec('createLink', url.trim());
  }

  function addImage() {
    const url = window.prompt(t('admin.html_image_prompt'), 'https://');
    if (!url || url === 'https://') return;
    if (!/^https:\/\//i.test(url.trim())) {
      window.alert(t('admin.html_image_https'));
      return;
    }
    exec('insertImage', url.trim());
  }

  const buttons = [
    ['bold', t('admin.html_bold'), <strong key="b">B</strong>, () => exec('bold')],
    ['italic', t('admin.html_italic'), <em key="i">I</em>, () => exec('italic')],
    ['h2', t('admin.html_h2'), 'H2', () => exec('formatBlock', '<h2>')],
    ['h3', t('admin.html_h3'), 'H3', () => exec('formatBlock', '<h3>')],
    ['ul', t('admin.html_ul'), '\u2022\u2261', () => exec('insertUnorderedList')],
    ['ol', t('admin.html_ol'), '1.\u2261', () => exec('insertOrderedList')],
    ['link', t('admin.html_link'), '\u{1F517}', addLink],
    ['img', t('admin.html_image'), '\u{1F5BC}', addImage],
  ];

  return (
    <div className="html-editor">
      <div className="html-toolbar" role="toolbar" aria-label={t('admin.html_toolbar')}>
        {!source &&
          buttons.map(([key, title, content, action]) => (
            <button
              key={key}
              type="button"
              className="btn btn-ghost btn-small html-tool"
              title={title}
              aria-label={title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={action}
            >
              {content}
            </button>
          ))}
        <button
          type="button"
          className={`btn btn-small html-tool html-source-toggle ${source ? 'btn-primary' : 'btn-ghost'}`}
          aria-pressed={source}
          onClick={() => {
            if (source) onChange(text);
            setSource((s) => !s);
          }}
        >
          {t('admin.html_source')}
        </button>
      </div>

      {source ? (
        <textarea
          className="html-source"
          aria-label={label}
          value={text}
          rows={14}
          maxLength={20000}
          spellCheck="false"
          onChange={(e) => {
            setText(e.target.value);
            onChange(e.target.value);
          }}
        />
      ) : (
        <div
          ref={areaRef}
          className="html-area station-info"
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          tabIndex={0}
          onInput={sync}
          onBlur={sync}
        />
      )}
    </div>
  );
}
