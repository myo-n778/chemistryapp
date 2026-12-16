import React from 'react';
import { StructureData } from '../types';
import './StructureViewer.css';

interface StructureViewerProps {
  structure: StructureData;
  width?: number;
  height?: number;
  size?: number;
  compoundName?: string;
}

const colors: Record<string, string> = {
  C: '#ffa500', O: '#ffffff', H: '#87CEEB', N: '#1947d7', Cl: '#00ff00',
  Br: '#8b4513', F: '#90ee90', I: '#9400d3', Na: '#c0c0c0',
};
const radii: Record<string, number> = { C: 22, O: 20, N: 20, Cl: 24, Br: 26, I: 28, Na: 24, 'N⁺': 24, 'O⁻': 24, 'Na⁺': 29, '*': 0 };
const offsets = { single: [0], double: [-5, 5], triple: [-7, 0, 7] };

export const StructureViewer: React.FC<StructureViewerProps> = ({
  structure, width, height, size,
}) => {
  // 「*」は隣の繰り返し単位との接続位置。原子の丸や元素記号は描かない。
  const atoms = structure.atoms?.filter(a => a.element !== '*');
  if (!atoms?.length) return <div className="structure-viewer">構造式データがありません</div>;
  const endpoints = structure.atoms.filter(a => a.element === '*').sort((a, b) => a.x - b.x);
  const repeat = endpoints.length === 2;
  const byId = new Map(structure.atoms.map(a => [a.id, a]));
  const valence = new Map<string, number>();
  for (const bond of structure.bonds) {
    for (const id of [bond.from, bond.to]) {
      valence.set(id, (valence.get(id) || 0) + (offsets[bond.type]?.length || 0));
    }
  }
  // 芳香環で省略されている水素は CH として読めるようにする。
  const label = (a: StructureData['atoms'][number]) =>
    a.element === 'C' && valence.get(a.id) === 3 ? 'CH' : a.element;
  const radius = (el: string) => radii[el] ?? 18;
  const left = Math.min(...structure.atoms.map(a => a.x - radius(a.element)));
  const right = Math.max(...structure.atoms.map(a => a.x + radius(a.element)));
  const top = Math.min(...atoms.map(a => a.y - radius(a.element))) - (repeat ? 16 : 0);
  const bottom = Math.max(...atoms.map(a => a.y + radius(a.element))) + (repeat ? 16 : 0);
  if (![left, right, top, bottom].every(Number.isFinite)) {
    return <div className="structure-viewer">構造式データが無効です</div>;
  }
  const padding = 8;
  const viewBoxWidth = right - left + 2 * padding;
  const viewBoxHeight = bottom - top + 2 * padding + (repeat ? 32 : 0);
  const dense = viewBoxWidth > 405 || viewBoxHeight > 420 || atoms.length > 18;

  return (
    <div
      className={`structure-viewer${dense ? ' structure-dense' : ''}`}
      style={{
        width: width || size || undefined,
        height: height || size || undefined,
        maxWidth: width || size ? 'none' : undefined,
      }}
    >
      <svg
        viewBox={`${left - padding} ${top - padding} ${viewBoxWidth} ${viewBoxHeight}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {structure.bonds.map(({ from, to, type }) => {
          const p = byId.get(from);
          const q = byId.get(to);
          if (!p || !q) return null;
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const length = Math.hypot(dx, dy);
          if (!length) return null;
          // 線の端は原子の下へ入れる。二重・三重結合も円周で自然に切れる。
          return offsets[type]?.map(offset => {
            const x = -dy * offset / length;
            const y = dx * offset / length;
            return <line key={`${from}-${to}-${offset}`} x1={p.x + x} y1={p.y + y}
              x2={q.x + x} y2={q.y + y} stroke="#fff" strokeWidth={4} strokeLinecap="round" />;
          });
        })}
        {repeat && (
          <g>
            {endpoints.map(({ id, x }, i) => {
              const edge = x + (i ? -38 : 38);
              const tip = edge + (i ? -15 : 15);
              return <path key={id} d={`M ${tip} ${top} H ${edge} V ${bottom} H ${tip}`}
                fill="none" stroke="#fff" strokeWidth={4} />;
            })}
            <text x={right - 30} y={bottom + 24} fill="#fff" fontSize={34} fontStyle="italic">n</text>
          </g>
        )}
        {atoms.map(atom => {
          const base = atom.element.replace(/[⁺⁻]/g, '');
          const color = colors[base] ?? colors.H;
          return (
            <g key={atom.id} data-atom={base}>
              <circle cx={atom.x} cy={atom.y} r={radius(atom.element)}
                fill={color} stroke={color} strokeWidth={2} />
              <text x={atom.x} y={atom.y} textAnchor="middle" dominantBaseline="central"
                fontSize={label(atom).length > 1 ? 20 : 24}
                fill={['N', 'Br', 'I'].includes(base) ? '#fff' : '#2a1f1a'}
                fontWeight="bold" fontFamily="Arial, sans-serif">
                {label(atom)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
