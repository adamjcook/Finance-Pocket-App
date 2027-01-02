import { useEffect, useRef, useState } from 'preact/hooks';
import { patchDevice, useApp } from '../model/store';
import { syncNow } from '../sync/relay';
import { workerReady } from '../integrations/t212';
import { currentFrames, type ApplyResult } from '../sync/apply';
import { QRLoop } from '../sync/send';
import { ScanPanel } from './components/ScanPanel';
import { myName, partnerName } from './names';
import { Icon } from './components/Icon';
import { APP_NAME } from '../appName';

type Mode = 'idle' | 'show' | 'scan' | 'merged';

export function Sync() {
  const app = useApp();
  const [mode, setMode] = useState<Mode>('idle');
  const [frameInfo, setFrameInfo] = useState<[number, number]>([0, 0]);
  const [result, setResult] = useState<ApplyResult | null>(null);
  const [speed, setSpeed] = useState(400);
  // Coarser codes for a camera that struggles (a laptop webcam, a soft focus).
  const [large, setLarge] = useState(false);
  // This phone has shown its data since Sync was opened, so the next scan can finish the job.
  const [shown, setShown] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loopRef = useRef<QRLoop | null>(null);
  const loopGen = useRef(0);

  const stopLoop = () => {
    loopRef.current?.stop();
    loopRef.current = null;
  };
  useEffect(() => stopLoop, []);

  const startLoop = async (bigger: boolean) => {
    const gen = ++loopGen.current;
    const frames = await currentFrames(bigger);
    // wait a tick for the canvas to mount
    requestAnimationFrame(() => {
      // a later tap of "Bigger codes" has already replaced this loop
      if (!canvasRef.current || gen !== loopGen.current) return;
      stopLoop();
      loopRef.current = new QRLoop(canvasRef.current, frames, (i, n) => setFrameInfo([i, n]), speed);
      loopRef.current.start();
    });
  };

  const startShow = async (afterMerge: ApplyResult | null) => {
    setResult(afterMerge);
    setShown(true);
    setMode('show');
    await startLoop(large);
  };

  /** Show the merged data back, unless they've already scanned this phone and have it all. */
  const scanned = (r: ApplyResult) => {
    if (!shown || !r.partnerHasAll) return void startShow(r);
    setResult(r);
    setMode('merged');
  };

  if (!app) return null;
  const { device } = app;
  // "Sam" rather than "your partner", once this phone knows whose it is.
  const partner = partnerName(app.state.settings, device.me);
  const me = myName(app.state.settings, device.me);
  const them = partner ?? 'your partner';
  const Them = partner ?? 'Your partner';

  if (mode === 'show') {
    return (
      <div>
        <header class="page-header" style="display:block">
          <h1>{result ? 'Now show this back' : `Show ${them}`}</h1>
          <p class="lede">
            {result
              ? `${Them} scans this to pick up what you both have.`
              : `${Them} taps “Scan ${me ? `${me}’s` : 'partner’s'} screen” and points their camera here.`}
          </p>
        </header>
        {result && (
          <div class="card" style="margin-bottom:14px">
            {(
              [
                ['New balances', result.summary.newSnapshots],
                ['Account changes', result.summary.accountsChanged],
                ['Bank switches', result.summary.aliasesChanged],
              ] as const
            ).map(
              ([label, count]) =>
                count > 0 && (
                  <div class="stat-line" key={label}>
                    {label} <strong>{count}</strong>
                  </div>
                ),
            )}
            <p class="small muted" style="margin:12px 0 10px">
              Once they’ve scanned, both phones should show this check code:
            </p>
            <div class="hash-code">{result.hash}</div>
          </div>
        )}
        <div class="qr-holder">
          <canvas ref={canvasRef} />
        </div>
        <p class="small faint num" style="text-align:center;margin-top:10px">
          Code {frameInfo[0] + 1} of {frameInfo[1]} · loops until {them} has them all
        </p>
        <div class="row" style="margin-top:16px">
          <button
            class="btn-big"
            style="flex:1"
            onClick={() => {
              const slower = speed >= 700 ? 400 : speed + 150;
              setSpeed(slower);
              loopRef.current?.setSpeed(slower);
            }}
          >
            {/* Says what tapping will do, not the speed it's at. */}
            {speed >= 700 ? 'Back to normal speed' : 'Slow down'}
          </button>
          <button
            class="btn-big"
            style="flex:1"
            onClick={() => {
              const bigger = !large;
              setLarge(bigger);
              void startLoop(bigger);
            }}
          >
            {/* Like the speed button: says what tapping will do. */}
            {large ? 'Smaller codes' : 'Bigger codes'}
          </button>
        </div>
        <button
          class="btn-big btn-primary"
          style="width:100%;margin-top:10px"
          onClick={() => {
            stopLoop();
            setMode(result ? 'merged' : 'scan');
          }}
        >
          {result ? `${partner ?? 'Partner'}’s got it` : `Now scan ${partner ?? 'partner'}’s screen`}
        </button>
        {!result && (
          <button
            class="btn-big btn-quiet"
            style="width:100%;margin-top:6px"
            onClick={() => {
              stopLoop();
              setMode('idle');
            }}
          >
            Cancel
          </button>
        )}
      </div>
    );
  }

  if (mode === 'scan') {
    return (
      <div>
        <header class="page-header" style="display:block">
          <h1>Scan</h1>
          <p class="lede">Point the camera at the code on {partner ? `${partner}’s` : 'your partner’s'} phone.</p>
        </header>
        <ScanPanel onComplete={scanned} onCancel={() => setMode('idle')} />
      </div>
    );
  }

  if (mode === 'merged') {
    return (
      <div style="text-align:center;padding-top:28px">
        <div class="success-mark">
          <Icon name="check" size={30} />
        </div>
        <h1>All synced up</h1>
        <p class="lede" style="margin:8px auto 22px;max-width:32ch">
          Both phones should show this check code. If they match, you’re looking at the same picture.
        </p>
        <div class="hash-code">{result?.hash}</div>
        <p class="small faint" style="margin:14px auto 26px;max-width:36ch">
          Codes don’t match? Just sync once more, either way round. It’s always safe to repeat.
        </p>
        <button class="btn-big btn-primary" onClick={() => setMode('idle')}>
          Done
        </button>
      </div>
    );
  }

  // Automatic sync needs the Worker (Settings › Connections) and a key the
  // phones swapped in a QR sync; then it's on unless switched off here.
  const relay = device.relay ?? null;
  const hasWorker = workerReady(app.state.settings.t212);
  const canAuto = hasWorker && !!relay?.key;
  const autoOn = canAuto && relay?.enabled !== false;
  const ago = (iso: string) => {
    const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };
  const autoStatus = !hasWorker
    ? 'Needs your Worker: set it up under Settings › Connections.'
    : !relay?.key
      ? 'Sync once by QR code below to link the two phones.'
      : !autoOn
        ? 'Off on this phone.'
        : relay.error
          ? relay.error
          : relay.checkedAt
            ? `On · checked ${ago(relay.checkedAt)}`
            : `On · checks when ${APP_NAME} opens`;

  // Until there's a Worker, automatic sync can't be switched on, so the way
  // that works today (QR) comes first and this sits below it as a pointer.
  const autoSection = (
    <>
      <section class="group">
        <h2 class="group-label">Automatic sync</h2>
        <div class="list">
          <div class="list-row">
            <div class="grow">
              <div class="row-title">On this phone</div>
              <div class="row-sub" style="white-space:normal" role="status">
                {autoStatus}
              </div>
            </div>
            <button
              class="switch"
              role="switch"
              aria-checked={autoOn}
              aria-label="Automatic sync on this phone"
              disabled={!canAuto}
              onClick={() =>
                void patchDevice({ relay: { ...relay!, enabled: !autoOn } }).then(() => {
                  if (!autoOn) void syncNow();
                })
              }
            />
          </div>
          {autoOn && (
            <div class="list-row">
              <button
                class="btn-sm grow"
                disabled={syncing}
                onClick={() => {
                  setSyncing(true);
                  void syncNow().finally(() => setSyncing(false));
                }}
              >
                {syncing ? 'Syncing…' : 'Sync now'}
              </button>
            </div>
          )}
        </div>
        {hasWorker && (
          <p class="group-footer">
            Encrypted before it leaves this phone. Your Worker can’t read it: the key only ever passes between your
            phones by QR code.
          </p>
        )}
      </section>
    </>
  );

  return (
    <div>
      <header class="page-header" style="display:block">
        <h1>Sync</h1>
        <p class="lede">
          {autoOn
            ? 'Your phones keep each other up to date. Use a QR code to link a new phone, or if they ever disagree.'
            : 'Sit together: one of you shows, the other scans, then you swap. No internet needed.'}
        </p>
      </header>

      {hasWorker && autoSection}

      <h2 class={`group-label ${hasWorker ? 'qr-label' : ''}`}>By QR code</h2>
      <div class="stack">
        <button class="action-tile primary" onClick={() => void startShow(null)}>
          <span class="tile-icon">
            <Icon name="qr" />
          </span>
          <span class="grow">
            <span class="tile-title">Show my data</span>
          </span>
          <Icon name="chevron" size={18} class="row-chevron" />
        </button>
        <button class="action-tile" onClick={() => setMode('scan')}>
          <span class="tile-icon">
            <Icon name="camera" />
          </span>
          <span class="grow">
            <span class="tile-title">Scan {partner ? `${partner}’s` : 'partner’s'} screen</span>
          </span>
          <Icon name="chevron" size={18} class="row-chevron" />
        </button>
      </div>

      {!hasWorker && autoSection}

      <section class="group" style="margin-top:28px">
        <h2 class="group-label">This phone</h2>
        <div class="list">
          <div class="list-row setting-row">
            <span>Last synced</span>
            <span class="muted">
              {device.lastSyncAt
                ? new Date(device.lastSyncAt).toLocaleString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : 'Never'}
            </span>
          </div>
          {device.lastSyncStateHash && (
            <div class="list-row setting-row">
              <span>Check code</span>
              <span class="muted check-code">{device.lastSyncStateHash}</span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
