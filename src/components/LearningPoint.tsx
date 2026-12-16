import { useState, type ReactNode } from 'react';
import { ChemicalText } from './ChemicalText';

interface Props { point?: string; reason?: string; extra?: ReactNode }

export function LearningPoint({ point, reason, extra }: Props) {
  const [review, setReview] = useState(false);
  if (!point && !reason && !extra) return null;
  const comparison = Boolean(reason && point && reason !== point);
  const body = comparison && !review ? reason : (point || reason);

  const heading = comparison ? <div className="point-switch" role="group" aria-label="解説の切り替え">
      <button type="button" aria-pressed={!review} onClick={() => setReview(false)}>{extra ? '誤答の理由' : '選んだ答えとの違い'}</button>
      <button type="button" aria-pressed={review} onClick={() => setReview(true)}>覚えるポイント</button>
    </div> : <strong>覚えるポイント</strong>;

  return <section className="learning-point">
    {extra ? <div className="point-heading">{heading}{extra}</div> : heading}
    <p aria-live="polite"><ChemicalText text={body || ''} /></p>
  </section>;
}
