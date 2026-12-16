import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface Figure {
  label: string;
  diagram: ReactNode;
}

// The parent passes only diagrams already visible on the question. Never
// expose a hidden product or the names of choices through the magnifier.
export function FigureViewer({ figures }: { figures: Figure[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number }>();
  const title = useId();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);

  useLayoutEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal();
    const view = viewport.current;
    if (view) {
      view.scrollLeft = (view.scrollWidth - view.clientWidth) / 2;
      view.scrollTop = (view.scrollHeight - view.clientHeight) / 2;
    }
  }, [open, index, zoom]);

  if (!figures.length) return null;
  return <>
    <button type="button" className="figure-open" title="図を拡大" aria-label="図を拡大" aria-haspopup="dialog" onClick={() => {
      setIndex(0);
      setZoom(1);
      setOpen(true);
    }}>
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" aria-hidden="true"><circle cx="8.5" cy="8.5" r="6"/><path d="m13 13 5 5M6 8.5h5M8.5 6v5"/></svg>
      図を拡大
    </button>
    {open && <dialog ref={dialog} className="figure-dialog" aria-labelledby={title} onClose={() => setOpen(false)}>
      <header>
        <strong id={title}>構造式</strong>
        <button type="button" onClick={() => dialog.current?.close()}>閉じる</button>
      </header>
      {figures.length > 1 && <div className="figure-tabs" role="group" aria-label="表示する図">
        {figures.map((figure, i) => <button key={figure.label} type="button" aria-pressed={i === index}
          onClick={() => { setIndex(i); setZoom(1); }}>{figure.label}</button>)}
      </div>}
      <div className="figure-window" ref={viewport} tabIndex={0} role="region" aria-label={figures[index].label}
        onPointerDown={e => {
          if (e.pointerType !== 'mouse' || zoom === 1 || e.button !== 0) return;
          const view = e.currentTarget;
          drag.current = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop };
          view.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          const start = drag.current;
          if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          e.currentTarget.scrollLeft = start.left + start.x - e.clientX;
          e.currentTarget.scrollTop = start.top + start.y - e.clientY;
        }}
        onLostPointerCapture={() => { drag.current = undefined; }}>
        <div className="figure-scale" style={{ width: zoom * 100 + '%', height: zoom * 100 + '%' }}>
          {figures[index].diagram}
        </div>
      </div>
      <div className="figure-zoom">
        <button type="button" aria-label="図を縮小" disabled={zoom <= 1} onClick={() => setZoom(z => z - .5)}>−</button>
        <output>{zoom * 100}%</output>
        <button type="button" aria-label="図を拡大する" disabled={zoom >= 5} onClick={() => setZoom(z => z + .5)}>＋</button>
        <button type="button" onClick={() => setZoom(1)}>自動</button>
      </div>
    </dialog>}
  </>;
}
