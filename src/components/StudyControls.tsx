import { useEffect, useRef, type ReactNode } from 'react';

// Only a deliberate click on the background advances a graded question.
// A gesture used to read, pan, zoom, or operate a control must never count.
const interactive = 'button,a,select,input,textarea,details,dialog,[contenteditable],.ai-tutor,.learning-point,.structure-viewer,.question-text,.question-section,.question-header,.reaction-equation-area,.study-result';

export function StudyBoard({ children, onAdvance, className = 'quiz-content' }: {
  children: ReactNode;
  onAdvance?: () => void;
  className?: string;
}) {
  const previous = useRef<{ time: number; x: number; y: number }>();
  const touch = useRef(false);
  const canceled = useRef(false);
  const start = useRef<{ x: number; y: number }>();

  return <div className={className + ' study-board'}
    onPointerDown={event => {
      start.current = { x: event.clientX, y: event.clientY };
      touch.current = event.pointerType !== 'mouse';
      canceled.current = !event.isPrimary || event.button !== 0;
      if (canceled.current || (event.target as Element).closest(interactive)) previous.current = undefined;
    }}
    onPointerMove={event => {
      if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 10) {
        canceled.current = true;
        previous.current = undefined;
      }
    }}
    onPointerUp={() => { start.current = undefined; }}
    onPointerCancel={() => { start.current = undefined; canceled.current = true; previous.current = undefined; }}
    onClick={event => {
      if (!onAdvance || canceled.current || event.defaultPrevented ||
        (event.target as Element).closest(interactive) || !window.getSelection()?.isCollapsed ||
        (window.visualViewport?.scale ?? 1) > 1.01) return;
      if (touch.current) {
        const last = previous.current;
        const { timeStamp: time, clientX: x, clientY: y } = event;
        if (!last || time - last.time > 300 || Math.hypot(last.x - x, last.y - y) > 24) {
          previous.current = { time, x, y };
          return;
        }
      }
      previous.current = undefined;
      onAdvance();
    }}>
    {children}
  </div>;
}

// Mount this row only after grading. Nothing about the right answer is
// inserted into the ungraded document. The cards above never change tracks.
export function StudyResult({ correct, next, children, extra, inorganic = false }: {
  correct: boolean;
  next: () => void;
  children: ReactNode;
  extra?: ReactNode;
  inorganic?: boolean;
}) {
  useEffect(() => {
    const advance = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.ctrlKey ||
        event.altKey || event.metaKey || event.shiftKey ||
        !window.getSelection()?.isCollapsed || (window.visualViewport?.scale ?? 1) > 1.01 ||
        (event.key !== 'Enter' && event.key !== ' ') ||
        (event.target instanceof Element && event.target.closest(interactive)) ||
        document.querySelector('dialog[open],.quiz-summary-overlay')) return;
      event.preventDefault();
      next();
    };
    window.addEventListener('keydown', advance);
    return () => window.removeEventListener('keydown', advance);
  }, [next]);

  return <section className="study-result" aria-label="解答と解説">
    <div className="result-action-inline" role="status">
      <span className={correct ? 'result-correct' : 'result-incorrect'}>{correct ? '正解' : '不正解'}</span>
    </div>
    {extra}
    {children}
    <button type="button" className={inorganic ? 'next-button-inline' : 'next-button-mobile'} onClick={next}>Next</button>
  </section>;
}

export function StudyHeader({ title, score, onBack, onReset, current, total }: {
  title: string; score: ReactNode; onBack: () => void; onReset?: () => void;
  current: number; total: number;
}) {
  return <div className="quiz-header">
    <h1>{title}</h1>
    <span className="progress-text">問題 {current} / {total}</span>
    <div className="quiz-header-buttons">
      <button className="back-button" type="button" onClick={onBack}>return</button>
      {onReset && <button className="reset-button" type="button" onClick={onReset}>reset</button>}
    </div>
    {score}
    <div className="progress-bar-mini">
      <div className="progress-fill-mini" style={{ width: (current / total) * 100 + '%' }} />
    </div>
  </div>;
}
