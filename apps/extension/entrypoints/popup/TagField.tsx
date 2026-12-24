import { useId, useState } from 'react';
import { X } from 'lucide-react';
import type { TagKind } from '@vl/core';

interface Props { kind: TagKind; label: string; suggestions: string[]; value: string[]; onChange: (v: string[]) => void }

/** A tag input with suggestions from the library's existing tags of this kind. */
export function TagField({ kind, label, suggestions, value, onChange }: Props) {
  const id = useId();
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim().toLowerCase();
    if (t && !value.includes(t) && t.length <= 60) onChange([...value, t]);
    setText('');
  };
  return (
    <div className="tag-row">
      <label className="label" htmlFor={id}>{label}</label>
      <div className="tagbox">
        {value.map((t) => (
          <span key={t} className="chip">{t}<button type="button" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove ${t}`}><X size={11} /></button></span>
        ))}
        <input id={id} list={`${id}-list`} value={text} placeholder={value.length ? '' : `Add ${kind}`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)); }}
          onBlur={add} />
        <datalist id={`${id}-list`}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
      </div>
    </div>
  );
}
