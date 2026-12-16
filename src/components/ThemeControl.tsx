import { useLayoutEffect, useState } from 'react';
import { ThemeIcon } from './ThemeIcon';

const themes = [
  { id: 'classic', name: 'クラシック' },
  { id: 'white', name: 'ホワイト' },
  { id: 'navy', name: 'ネイビー' },
] as const;
const storageKey = 'chem.theme.v1';

function themeFor(id: string | null) {
  return themes.find(theme => theme.id === id) ?? themes[0];
}

function initialTheme() {
  try {
    return themeFor(localStorage.getItem(storageKey));
  } catch {
    return themes[0];
  }
}

// A local preference. Keeping this state outside App avoids re-creating the
// question set, answers, in-flight explanations or the score animation.
export function ThemeControl() {
  const [selected, setSelected] = useState(initialTheme);
  useLayoutEffect(() => {
    const html = document.documentElement;
    if (selected.id === 'classic') delete html.dataset.theme;
    else html.dataset.theme = selected.id;
  }, [selected]);

  return (
    <label className="theme-control" title="テーマを切り替える">
      <span className="theme-sample" aria-hidden="true" />
      <select aria-label="テーマ" value={selected.id} onChange={event => {
        const next = themeFor(event.currentTarget.value);
        setSelected(next);
        try { localStorage.setItem(storageKey, next.id); } catch { /* この画面では継続する。 */ }
      }}>
        {themes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
      <ThemeIcon name="down" />
    </label>
  );
}
