import { useEffect, useRef, useState } from 'react';
import { PANE_TUPLES, Unit31Controller, mountUnit31 } from './unit31/engine';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<Unit31Controller | null>(null);
  const panesGroupRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState('');
  const [mode, setMode] = useState<'enter' | 'seal' | 'wall' | 'exit' | 'free'>('enter');
  const [showActions, setShowActions] = useState(false);
  const [cleared, setCleared] = useState<boolean[]>(() => PANE_TUPLES.map(() => false));

  useEffect(() => {
    const el = panesGroupRef.current;
    if (el) {
      el.inert = mode !== 'wall';
    }
  }, [mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;

    mountUnit31(canvas, {
      onStatus: setStatus,
      onModeChange: setMode,
      onShowActions: setShowActions,
      onPaneCleared: (idx) => {
        setCleared((prev) => {
          const next = [...prev];
          next[idx] = true;
          return next;
        });
      },
      onResetPanes: () => {
        setCleared(PANE_TUPLES.map(() => false));
      },
    }).then((ctrl) => {
      if (cancelled) {
        ctrl?.destroy();
      } else {
        controllerRef.current = ctrl;
      }
    });

    return () => {
      cancelled = true;
      controllerRef.current?.destroy();
      controllerRef.current = null;
    };
  }, []);

  return (
    <>
      <h1 className="sr">
        SECTOR_09. Found sealed in a wall. Suit intact. Nobody listed missing. Something is growing
        under the collar.
      </h1>

      <canvas ref={canvasRef} id="gl" aria-hidden="true" />

      <div ref={panesGroupRef} id="panes" className="sr" role="group" aria-label="Press a pane">
        {PANE_TUPLES.map(([name], i) => (
          <button
            key={name}
            type="button"
            disabled={cleared[i]}
            onClick={() => controllerRef.current?.pressPane(i)}
            onFocus={() => controllerRef.current?.hoverPane(i)}
            onBlur={() => controllerRef.current?.hoverPane(-1)}
          >
            {`Clear pane ${i + 1}: ${name}`}
          </button>
        ))}
      </div>

      <p id="status" className="sr" aria-live="polite">
        {status}
      </p>

      <div id="actions" hidden={!showActions}>
        <button
          id="seal"
          type="button"
          onClick={() => controllerRef.current?.sealBackIn()}
        >
          Seal him back in
        </button>
      </div>
    </>
  );
}
