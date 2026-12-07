import { Component, lazy, Suspense, useState, type ReactNode } from 'react';
import { ChevronDown, RotateCcw, Rotate3D } from 'lucide-react';
import type { ConnectorSearchHit } from '../../../shared/ipc';
import type { EndpointFilter } from '../../../shared/inventory';
import { connectorShape } from './connectorVisual';

const CableScene = lazy(async () => ({ default: (await import('./CableScene')).CableScene }));

class SceneBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function ConnectorIcon({ connector }: { connector?: ConnectorSearchHit }) {
  return <span className={`connector-icon shape-${connectorShape(connector)}`} aria-hidden="true"><i /></span>;
}

const genderLabel = { male: 'ذكر', female: 'أنثى', any: 'أي جنس' };

function EndCard({ label, filter, connector, onClick }: {
  label: string; filter: EndpointFilter | null; connector?: ConnectorSearchHit; onClick: () => void;
}) {
  return (
    <button type="button" className={`end-card ${connector ? 'end-selected' : ''}`}
      onClick={onClick} aria-label={label + (connector && filter ? '، ' + connector.nameAr + ' ' + genderLabel[filter.gender] : '')}>
      <span className="end-card-preview"><ConnectorIcon connector={connector} /></span>
      <span className="end-card-label">{label} <ChevronDown size={14} aria-hidden /></span>
      {connector && filter && <strong>{connector.nameAr} <small>{genderLabel[filter.gender]}</small></strong>}
    </button>
  );
}

export function CableBuilder({ mode, first, second, byId, onChoose }: {
  mode: 'both' | 'any'; first: EndpointFilter | null; second: EndpointFilter | null;
  byId: ReadonlyMap<string, ConnectorSearchHit>; onChoose: (side: 'a' | 'b') => void;
}) {
  const [angleKey, setAngleKey] = useState(0);
  const [sceneReady, setSceneReady] = useState(false);
  const a = first ? byId.get(first.id) : undefined;
  const b = mode === 'both' && second ? byId.get(second.id) : undefined;
  const fallback = <div className="flat-cable" aria-hidden="true"><i /><span /><i /></div>;
  const canRender3d = typeof WebGL2RenderingContext !== 'undefined';

  return (
    <div className="cable-stage">
      <div className="cable-stage-canvas" aria-label="معاينة الموصلات">
        {canRender3d ? <SceneBoundary key={angleKey} fallback={fallback}>
          <Suspense fallback={fallback}>
            <CableScene
              first={{ shape: connectorShape(a), gender: first?.gender ?? 'any', selected: Boolean(a) }}
              second={{ shape: connectorShape(b), gender: second?.gender ?? 'any', selected: Boolean(b) }}
              onFirst={() => onChoose('a')} onSecond={mode === 'both' ? () => onChoose('b') : undefined}
              onReady={() => setSceneReady(true)} fallback={fallback} />
          </Suspense>
        </SceneBoundary> : fallback}
      </div>
      <div className="stage-first"><EndCard label={mode === 'any' ? 'الموصل المطلوب' : 'الطرف الأول'}
        filter={first} connector={a} onClick={() => onChoose('a')} /></div>
      {mode === 'both' && <div className="stage-second"><EndCard label="الطرف الثاني"
        filter={second} connector={b} onClick={() => onChoose('b')} /></div>}
      {sceneReady && <div className="stage-tools">
        <span><Rotate3D size={14} aria-hidden /> اسحب لتدوير المعاينة</span>
        <button type="button" className="icon-button" aria-label="إعادة زاوية المعاينة" title="إعادة زاوية المعاينة"
          onClick={() => { setSceneReady(false); setAngleKey((angle) => angle + 1); }}><RotateCcw size={15} aria-hidden /></button>
      </div>}
    </div>
  );
}
