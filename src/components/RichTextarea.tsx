import React, { useRef } from 'react';
import { Bold, Italic, List, ListOrdered } from 'lucide-react';
import { useI18n } from '../i18n';

// A text box with a small bar: bold, italic, bullets, numbered list. The text keeps simple marks
// (**bold**, *italic*, "- " and "1. " at the start of a line) that the report turns into the real thing.

const BULLET = /^\s*[-•●▪◦○■□–*]\s+/;
const NUMBER = /^\s*(?:\d{1,3}|[a-zA-Z])[.)]\s+/;

interface Props {
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
  className?: string;
}

export const RichTextarea: React.FC<Props> = ({ value, onChange, rows = 3, placeholder, className = '' }) => {
  const { t } = useI18n();
  const ref = useRef<HTMLTextAreaElement>(null);

  // Applies a change and puts the selection back where it belongs.
  const apply = (next: string, selStart: number, selEnd: number) => {
    onChange(next);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(selStart, selEnd);
    });
  };

  const wrap = (mark: string) => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const sel = value.slice(a, b);
    // Already marked: take the marks off.
    if (sel.startsWith(mark) && sel.endsWith(mark) && sel.length >= mark.length * 2) {
      const inner = sel.slice(mark.length, sel.length - mark.length);
      return apply(value.slice(0, a) + inner + value.slice(b), a, a + inner.length);
    }
    if (value.slice(a - mark.length, a) === mark && value.slice(b, b + mark.length) === mark) {
      return apply(value.slice(0, a - mark.length) + sel + value.slice(b + mark.length), a - mark.length, b - mark.length);
    }
    const text = sel || t('texto');
    apply(value.slice(0, a) + mark + text + mark + value.slice(b), a + mark.length, a + mark.length + text.length);
  };

  // Bullets / numbers on every line touched by the selection (or off, when they all have them).
  const list = (kind: 'ul' | 'ol') => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    const start = value.lastIndexOf('\n', a - 1) + 1;
    const endIdx = value.indexOf('\n', b);
    const end = endIdx === -1 ? value.length : endIdx;
    const lines = value.slice(start, end).split('\n');
    const has = (l: string) => (kind === 'ul' ? BULLET.test(l) : NUMBER.test(l));
    const allOn = lines.every(l => !l.trim() || has(l));
    let n = 0;
    const next = lines.map(l => {
      if (!l.trim()) return l;
      const bare = l.replace(BULLET, '').replace(NUMBER, '');
      if (allOn) return bare;
      return kind === 'ul' ? `- ${bare}` : `${++n}. ${bare}`;
    });
    const block = next.join('\n');
    apply(value.slice(0, start) + block + value.slice(end), start, start + block.length);
  };

  // Pasted text (from Word or a PDF): its bullets become "- ", and the lines a PDF breaks in two
  // (the next one starting in lower case) are joined again.
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const raw = e.clipboardData.getData('text/plain');
    if (!raw || !/\n/.test(raw)) return;
    e.preventDefault();
    const lines: string[] = [];
    raw
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .forEach(l => {
        const line = l.replace(/^\s*[•●▪◦○■□–]\s*/, '- ').replace(/\s+$/, '');
        if (!line.trim()) return lines.push('');
        const prev = lines[lines.length - 1];
        if (prev && prev.trim() && /^\s*([a-z]|\d+(?![.)]\s))/.test(line)) lines[lines.length - 1] = `${prev} ${line.trim()}`;
        else lines.push(line);
      });
    const text = lines.join('\n').replace(/\n{3,}/g, '\n\n');
    const el = e.currentTarget;
    const { selectionStart: a, selectionEnd: b } = el;
    apply(value.slice(0, a) + text + value.slice(b), a + text.length, a + text.length);
  };

  // Enter inside a list carries it on (an empty item ends it).
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    const el = e.currentTarget;
    const a = el.selectionStart;
    if (a !== el.selectionEnd) return;
    const start = value.lastIndexOf('\n', a - 1) + 1;
    const line = value.slice(start, a);
    const bullet = line.match(BULLET);
    const num = line.match(/^\s*(\d{1,3})([.)])\s+/);
    const prefix = bullet ? '- ' : num ? `${Number(num[1]) + 1}${num[2]} ` : '';
    if (!prefix) return;
    e.preventDefault();
    const body = line.replace(BULLET, '').replace(NUMBER, '');
    if (!body.trim()) return apply(value.slice(0, start) + value.slice(a), start, start);
    apply(value.slice(0, a) + '\n' + prefix + value.slice(a), a + 1 + prefix.length, a + 1 + prefix.length);
  };

  const btn = 'p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-white';
  // onMouseDown keeps the text box's selection while a button is pressed.
  const keep = (e: React.MouseEvent) => e.preventDefault();
  return (
    <div className={`rounded-lg border border-slate-200 bg-white focus-within:ring-2 focus-within:ring-slate-300 ${className}`}>
      <div className="flex items-center gap-0.5 px-1 py-0.5 border-b border-slate-100 bg-slate-50 rounded-t-lg">
        <button type="button" onMouseDown={keep} onClick={() => wrap('**')} title={t('Negrita')} className={btn}>
          <Bold className="w-3.5 h-3.5" />
        </button>
        <button type="button" onMouseDown={keep} onClick={() => wrap('*')} title={t('Cursiva')} className={btn}>
          <Italic className="w-3.5 h-3.5" />
        </button>
        <span className="w-px h-4 mx-1 bg-slate-200" />
        <button type="button" onMouseDown={keep} onClick={() => list('ul')} title={t('Viñetas')} className={btn}>
          <List className="w-3.5 h-3.5" />
        </button>
        <button type="button" onMouseDown={keep} onClick={() => list('ol')} title={t('Lista numerada')} className={btn}>
          <ListOrdered className="w-3.5 h-3.5" />
        </button>
      </div>
      <textarea
        ref={ref}
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        rows={rows}
        placeholder={placeholder}
        className="block w-full px-2.5 py-1.5 text-xs bg-transparent rounded-b-lg resize-y focus:outline-none"
      />
    </div>
  );
};
