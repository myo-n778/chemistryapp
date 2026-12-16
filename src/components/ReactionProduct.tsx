import type { Compound, StructureData } from '../types';
import { StructureViewer } from './StructureViewer';

const carbonDioxide: StructureData = {
  atoms: [
    { id: 'left', element: 'O', x: -90, y: 0 },
    { id: 'center', element: 'C', x: 0, y: 0 },
    { id: 'right', element: 'O', x: 90, y: 0 },
  ],
  bonds: [
    { from: 'left', to: 'center', type: 'double' },
    { from: 'center', to: 'right', type: 'double' },
  ],
};

// 呈色には分子の図を割り当てない。無機の生成物は有機の出題数に含めない。
export function ReactionProduct({ value, compound, revealed }: {
  value: string;
  compound?: Compound;
  revealed: boolean;
}) {
  const observation = value.endsWith('色になる');
  const structure = compound?.structure ?? (value === '二酸化炭素' ? carbonDioxide : undefined);
  return (
    <div className="product-block">
      <span className="label">{observation ? '観察結果' : 'Product'}</span>
      <div className="name-box">{revealed ? value : <span className="placeholder">?</span>}</div>
      {!revealed && <div className="structure-placeholder">?</div>}
      {revealed && structure && <StructureViewer structure={structure} compoundName={value} size={200} />}
    </div>
  );
}
