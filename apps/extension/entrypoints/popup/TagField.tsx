import { useId, useState } from 'react';
import type { TagKind } from '@vl/core';

interface Props {
  kind: TagKind;
  label: string;
  suggestions: string[];
  value: string[];
  onChange: (v: string[]) => void;
}

/** A tag input with suggestions from the library's existing tags of this kind. */
export function TagField({ kind, label, suggestions, value, onChange }: Props) {
  const id = useId();
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim();
    if (t && !value.includes(t) && t.length <= 60) onChange([...value, t]);
    setText('');
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="chips">
        {value.map((t) => (
          <button key={t} type="button" className="chip" onClick={() => onChange(value.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
            {t} ×
          </button>
        ))}
        <input
          id={id} list={`${id}-list`} value={text} placeholder={`Add ${kind}`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } }}
          onBlur={add}
        />
        <datalist id={`${id}-list`}>{suggestions.filter((s) => !value.includes(s)).map((s) => <option key={s} value={s} />)}</datalist>
      </div>
    </div>
  );
}
