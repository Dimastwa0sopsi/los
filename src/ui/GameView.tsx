import { useEffect, useRef, useState } from 'react';
import { Game, type HudState, type Panel } from '../game/game';
import { type Settings, resolveMobile } from '../game/config';
import { Hud, BigMap } from './Hud';
import { GamePanel } from './Panels';
import { MobileControls } from './MobileControls';
import { MobileCameraLook } from './MobileCameraLook';
import { OnlineJoin, ServerDownModal, type JoinLaunch } from './OnlineJoin';
import { OfflineWalkBar, OfflineWalkLogin } from './OfflineWalk';
import { watchGameServer, type ServerAvailability } from '../game/serverAvailability';
import { ChatBox } from './ChatBox';
import { CharacterEditor } from './CharacterEditor';
import { ListingPanel } from './ListingPanel';
import { CameraOverlay } from './Work';
import { TradePanel, TradeInvite, Passport, EmotePanel, PlantPanel } from './Extra';
import { SettingsPanel } from './MenuScreens';
import { RadioPanel } from './Radio';
import menuBg from '../assets/menu.jpg';

export function GameView({ settings, newGame, gender, nick = '', mode = 'solo', autoCredentials, skipIntro = false, onExit, onSettings, onRetry, onResetRetry, onWalk, onSolo, onServerBack }: {
  settings: Settings; newGame: boolean; gender: 'm' | 'f'; nick?: string; mode?: 'solo' | 'online' | 'walk';
  autoCredentials?: JoinLaunch['credentials']; skipIntro?: boolean;
  onExit: () => void; onSettings: (s: Settings) => void; onRetry: () => void; onResetRetry: () => void;
  onWalk: (launch?: JoinLaunch) => void; onSolo: () => void; onServerBack: (launch?: JoinLaunch) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [progress, setProgress] = useState({ p: 0, label: 'Запуск' });
  const [phase, setPhase] = useState<'loading' | 'intro' | 'play' | 'error'>('loading');
  const [error, setError] = useState('');
  const [hud, setHud] = useState<HudState | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  /** ошибка сети: null — нет, '' — «сервер отключен», иначе текст с сервера (бан) */
  const [netErr, setNetErr] = useState<string | null>(null);
  const initialJoin = autoCredentials ? { mode: 'online' as const, nick, gender, credentials: autoCredentials } : undefined;
  const lastJoin = useRef<JoinLaunch | undefined>(initialJoin);
  const walkJoin = useRef<JoinLaunch | undefined>(autoCredentials?.mode === 'login' ? initialJoin : undefined);
  const [walkConfigured, setWalkConfigured] = useState(!!walkJoin.current);
  const [walkLogin, setWalkLogin] = useState(false);
  const walkLoginRef = useRef(false);
  const [walkStatus, setWalkStatus] = useState<ServerAvailability>('offline');
  const [walkChecking, setWalkChecking] = useState(false);
  const walkReady = useRef(false);
  const monitor = useRef<ReturnType<typeof watchGameServer> | null>(null);
  const serverBack = useRef(onServerBack); serverBack.current = onServerBack;
  const lastProg = useRef(Date.now());
  const mobile = resolveMobile(settings);
  // Страховка: если браузер «прикинулся» ПК (планшет в режиме desktop, эмулятор),
  // но игрок реально тычет пальцем — включаем сенсорное управление сами.
  useEffect(() => {
    if (mobile || settings.control !== 'auto') return;
    const onTouch = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      window.removeEventListener('pointerdown', onTouch, true);
      onSettings({ ...settings, control: 'mobile' });
    };
    window.addEventListener('pointerdown', onTouch, true);
    return () => window.removeEventListener('pointerdown', onTouch, true);
  }, [mobile, settings, onSettings]);
  useEffect(() => {
    const el = host.current!;
    let alive = true;
    let inst: Game | null = null;
    const g = new Game(el, settings, {
      onProgress: (p, label) => { lastProg.current = Date.now(); if (alive) setProgress({ p, label }); },
      onHud: (h) => alive && setHud(h),
      onPanel: (p) => alive && setPanel(p),
      onToast: (text) => { if (!alive) return; const id = Math.random(); setToasts((t) => [...t.slice(-3), { id, text }]); setTimeout(() => alive && setToasts((t) => t.filter((x) => x.id !== id)), 4200); },
      onReady: () => {
        if (!alive) return;
        if (mode === 'walk') setPhase('play');
        else { setPhase('intro'); if (mode === 'online' && skipIntro) inst?.skipIntro(); }
      },
      onIntroEnd: () => {
        if (!alive) return;
        setPhase('play');
        if (mode === 'online' && inst) {
          if (autoCredentials?.mode === 'login') inst.enterOnline(nick, gender, false, false, autoCredentials);
          else inst.openPanel({ type: 'onlineJoin' });
        }
      },
      onOnlineExit: () => { if (alive) onExit(); },
      onError: (e) => { if (alive) { setError(e); setPhase('error'); } },
      // {type:'error'} с сервера (бан) или недоступный сервер — модальное окно поверх игры
      onNetError: (text) => {
        if (!alive) return;
        setNetErr(text ?? '');
        if (inst) { inst.input.enabled = false; inst.input.releaseAll(); }
      },
    });
    inst = g;
    setGame(g);
    g.init({ newGame, gender, onlineRequired: mode === 'online', offlineWalk: mode === 'walk' }).catch((e: unknown) => {
      console.error(e);
      // A failed first frame may already have scheduled RAF. Stop it now,
      // without persisting a partially initialized world.
      try { g.dispose(); } catch { /* preserve the original startup error */ }
      if (alive) { setError(e instanceof Error ? e.message : String(e)); setPhase('error'); }
    });
    const wd = setInterval(() => { if (phaseRef.current === 'loading' && Date.now() - lastProg.current > 30000) { setError('Загрузка мира остановилась (нет прогресса 30 секунд). Попробуйте снизить качество графики.'); setPhase('error'); } }, 2000);
    return () => { alive = false; clearInterval(wd); g.dispose(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const phaseRef = useRef(phase); phaseRef.current = phase;
  useEffect(() => {
    if (!game) return;
    game.settingsCb = onSettings;   // планшет меняет настройки через то же состояние, что и Esc
    game.updateSettings(settings);
  }, [settings, game, onSettings]);
  useEffect(() => {
    if (mode !== 'walk' || phase !== 'play') return;
    const watcher = watchGameServer({
      onCheck: () => {
        // A previous success is no longer authoritative while a new probe is
        // pending; wait for its result before leaving the temporary world.
        walkReady.current = false;
        setWalkChecking(true);
      },
      onResult: result => {
        setWalkChecking(false); setWalkStatus(result);
        walkReady.current = result === 'available';
        if (result !== 'available') return;
        // Пока пользователь вводит пароль, продолжаем проверки: сервер может
        // снова отключиться, и закрытие формы не должно опираться на старый статус.
        if (!walkLoginRef.current) { watcher.stop(); serverBack.current(walkJoin.current); }
      },
    });
    monitor.current = watcher;
    watcher.check(); // Сервер мог включиться, пока загружался мир.
    return () => { watcher.stop(); if (monitor.current === watcher) monitor.current = null; };
  }, [mode, phase]);
  const close = () => game?.closePanel();
  const exitToMenu = async () => {
    if (!game) { onExit(); return; }
    if (game.online) {
      // leaveOnline waits for the server to acknowledge the final snapshot.
      try { await game.leaveOnline(); }
      catch { game.toast('Не удалось завершить онлайн-сохранение. Попробуйте ещё раз.'); return; }
      if (mode === 'solo' && !game.online) onExit();
      return;
    }
    if (mode === 'solo') {
      let saved = false;
      try { saved = game.save(); } catch { /* storage or snapshot error */ }
      if (!saved) { game.toast('Не удалось сохранить одиночный прогресс. Проверьте хранилище браузера.'); return; }
    }
    onExit();
  };
  const openWalkLogin = () => {
    walkLoginRef.current = true; setWalkLogin(true);
    game?.stopOfflineWalkCar();
    if (game?.input) { game.input.enabled = false; game.input.releaseAll(); game.input.unlock(); }
  };
  const closeWalkLogin = (launch: JoinLaunch | undefined = walkJoin.current) => {
    walkLoginRef.current = false; setWalkLogin(false);
    if (game?.input) { game.input.enabled = !game.panel; game.input.releaseAll(); }
    if (walkReady.current) { monitor.current?.stop(); serverBack.current(launch); }
  };
  return (
    <div className="lg-game">
      <div ref={host} className="lg-canvas-host" />
      {phase === 'loading' && (
        <div className="lg-loading" style={{ backgroundImage: `url(${menuBg})` }}>
          <div className="lg-load-box">
            <h2>ЛОС-ГОРОД</h2>
            <div className="lg-progress"><i style={{ width: `${Math.round(progress.p * 100)}%` }} /></div>
            <p>{progress.label} · {Math.round(progress.p * 100)}%</p>
            {mode === 'online' && <p className="text-xs opacity-70 mt-2">Подключение к серверу: {nick}</p>}
            {mode === 'walk' && <p className="text-xs opacity-70 mt-2">Офлайн-прогулка · без сохранения прогресса</p>}
          </div>
        </div>
      )}
      {phase === 'error' && (
        <div className="lg-loading"><div className="lg-load-box">
          <h2>Не удалось запустить мир</h2><p className="my-2">{error}</p>
          <div className="flex flex-wrap gap-2 justify-center mt-3">
            <button className="lg-btn lg-btn-main" onClick={onRetry}>Повторить</button>
            {mode === 'solo' && <button className="lg-btn" onClick={onResetRetry}>Сбросить сохранение и повторить</button>}
            <button className="lg-btn" onClick={onExit}>В меню</button>
          </div>
        </div></div>
      )}
      {phase === 'intro' && <button className="lg-skip" onClick={() => game?.skipIntro()}>Пропустить ⏭</button>}
      {phase === 'play' && mode === 'online' && !panel && !hud?.online && netErr === null && <div className="lg-modal-back"><div className="lg-modal"><div className="lg-modal-body"><p>Подключение к серверу…</p><button className="lg-btn" onClick={onExit}>← В меню</button></div></div></div>}
      {game && hud && phase === 'play' && !hud.cutscene && !hud.editor && !hud.camera && <Hud g={game} hud={hud} mobile={mobile} offlineWalk={mode === 'walk'} />}
      {game && hud && phase === 'play' && !hud.cutscene && hud.camera && !panel && <CameraOverlay g={game} mode={hud.camera.mode} />}
      {hud && !hud.cutscene && hud.flash > 0 && <div className="cam-flash" />}
      {game && hud && phase === 'play' && !hud.cutscene && mobile && !panel && !walkLogin && !hud.camera && <MobileControls g={game} hud={hud} />}
      {game && hud && phase === 'play' && !hud.cutscene && mobile && !panel && hud.camera && <MobileCameraLook g={game} />}
      {game && hud && phase === 'play' && !hud.editor && mode !== 'walk' && <div hidden={!!hud.cutscene}><ChatBox g={game} mobile={mobile} online={!!hud.online} /></div>}
      {mode === 'walk' && phase === 'play' && !panel && !walkLogin && <OfflineWalkBar status={walkStatus} checking={walkChecking} configured={walkConfigured}
        onCheck={() => { monitor.current?.check(); }}
        onMenu={() => { monitor.current?.stop(); onExit(); }}
        onReset={() => game?.resetOfflineWalk()}
        onLogin={openWalkLogin} />}
      {mode === 'walk' && walkLogin && <OfflineWalkLogin initialNick={walkJoin.current?.nick ?? nick} gender={walkJoin.current?.gender ?? gender} ready={walkStatus === 'available' && !walkChecking} configured={walkConfigured}
        onSave={l => { walkJoin.current = l; setWalkConfigured(true); closeWalkLogin(l); }}
        onClear={() => { walkJoin.current = undefined; setWalkConfigured(false); closeWalkLogin(); }}
        onCancel={() => closeWalkLogin()} />}
      <div className="lg-toasts">{toasts.map((t) => <div key={t.id} className="lg-toast">{t.text}</div>)}</div>
      {game && panel && panel.type === 'settings' && <SettingsPanel value={settings} onChange={onSettings} onClose={close} inGame onExit={() => { void exitToMenu(); }} onHelp={() => game.openPanel({ type: 'help' })} />}
      {game && panel && panel.type === 'map' && <BigMap g={game} mode={panel.mode} close={close} />}
      {game && panel && panel.type === 'onlineJoin' && (
        <OnlineJoin variant="panel" g={game} initial={{ nick: game.state.nick ?? nick, gender: game.state.look.gender }}
          onClose={() => { if (mode === 'online' && !game.online) onExit(); else close(); }}
          onMenu={() => { if (mode === 'online' && !game.online) onExit(); else close(); }}
          onLaunch={(l) => {
            close();
            if (l.mode === 'solo') {
              if (game.online) void game.leaveOnline().catch(() => game.toast('Не удалось завершить онлайн-сохранение. Попробуйте ещё раз.'));
              return;
            }
            lastJoin.current = l;
            game.enterOnline(l.nick, l.gender, false, false, l.credentials);
          }} />
      )}
      {game && panel && panel.type === 'radio' && <RadioPanel g={game} close={close} listenOnly={!!panel.listenOnly} />}
      {game && panel && panel.type === 'trade' && <TradePanel g={game} />}
      {game && panel && panel.type === 'tradeInvite' && <TradeInvite g={game} close={close} />}
      {game && panel && panel.type === 'passport' && <Passport g={game} close={close} />}
      {game && panel && panel.type === 'emotes' && <EmotePanel g={game} close={close} dance={panel.dance} />}
      {game && panel && panel.type === 'plant' && <PlantPanel g={game} k={panel.key} basement={panel.basement} close={close} />}
      {game && panel && panel.type === 'editor' && <CharacterEditor g={game} fresh={panel.fresh} />}
      {game && panel && panel.type === 'listing' && <ListingPanel g={game} uid={panel.uid} slot={panel.slot} close={close} />}
      {game && panel && !['settings', 'map', 'onlineJoin', 'editor', 'listing', 'trade', 'tradeInvite', 'passport', 'emotes', 'plant', 'radio'].includes(panel.type) && <GamePanel key={panel.type + JSON.stringify(panel)} g={game} panel={panel} close={close} />}
      {netErr !== null && (
        <ServerDownModal
          text={netErr || undefined}
          warning={game?.online ? 'После потери связи сохраняется только подтверждённый сервером прогресс.' : undefined}
          onMenu={() => {
            if (game?.online && !window.confirm('Неподтверждённый онлайн-прогресс может потеряться. Выйти в меню?')) return;
            setNetErr(null);
            if (mode === 'solo' && game && !game.online) { game.fallbackOffline(); void exitToMenu(); }
            else onExit();
          }}
          retryLabel={game?.net?.saveConflict ? '🔄 Перезагрузить для восстановления' : netErr && !game?.online ? '🔑 Изменить данные входа' : undefined}
          onRetry={game?.net ? () => {
            if (game.net?.saveConflict) { window.location.reload(); return; }
            setNetErr(null);
            if (netErr && !game.online) { game.cancelPendingOnline(); game.openPanel({ type: 'onlineJoin' }); }
            else { game.input.enabled = !game.bankBusy && !game.panel; game.input.releaseAll(); game.net?.retryLogin(); }
          } : undefined}
          onWalk={mode === 'online' ? () => {
            if (game?.online && !window.confirm('Неподтверждённый онлайн-прогресс может потеряться. Начать отдельную офлайн-прогулку?')) return;
            const last = lastJoin.current;
            // Регистрацию с неизвестным результатом нельзя автоматически повторять.
            // После успешного входа регистрационные данные годятся для обычного login.
            const credentials = !netErr && last?.credentials && (last.credentials.mode === 'login' || game?.online)
              ? { mode: 'login' as const, password: last.credentials.password } : undefined;
            onWalk({ mode: 'online', nick: last?.nick ?? nick, gender: last?.gender ?? gender, credentials });
          } : undefined}
          onSolo={() => {
            if (game?.online && !window.confirm('Неподтверждённый онлайн-прогресс может потеряться. Перейти в одиночную игру?')) return;
            if (mode === 'solo' && game && !game.online) { setNetErr(null); game.fallbackOffline(); }
            else onSolo();
          }}
        />
      )}
    </div>
  );
}
