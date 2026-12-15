import { useEffect, useRef, useState } from 'react';
import { GameView } from './ui/GameView';
import { ServerDownModal, type JoinLaunch } from './ui/OnlineJoin';
import { AuthScreen } from './ui/AuthScreen';
import { loadSettings, saveSettings, type Settings } from './game/config';
import { probeGameServer } from './game/serverAvailability';

type Screen = 'start' | 'game';
type Run = { key: number; newGame: boolean; gender: 'm' | 'f'; mode: 'solo' | 'online' | 'walk'; nick: string; credentials?: JoinLaunch['credentials']; skipIntro: boolean };
const NICK_KEY = 'losgorod_nick';

export default function App() {
  const [screen, setScreen] = useState<Screen>('start');
  const [settings, setSettings] = useState<Settings>(loadSettings());
  const [run, setRun] = useState<Run>({ key: 1, newGame: false, gender: 'm', mode: 'solo', nick: '', skipIntro: false });
  const [connection, setConnection] = useState<'idle' | 'checking' | 'down' | 'maintenance'>('idle');
  const attempt = useRef<AbortController | null>(null);
  const pending = useRef<JoinLaunch | null>(null);
  useEffect(() => () => { attempt.current?.abort(); }, []);
  const changeSettings = (s: Settings) => { setSettings(s); saveSettings(s); };

  const startGame = (l: JoinLaunch, mode: Run['mode'], skipIntro = false) => {
    attempt.current?.abort(); attempt.current = null; pending.current = null;
    setConnection('idle');
    if (mode !== 'walk') try { localStorage.setItem(NICK_KEY, l.nick); } catch { /* приватный режим */ }
    setRun(r => ({
      key: r.key + 1,
      // Движок сам отличает пустой одиночный слот от повреждённого.
      newGame: mode === 'walk',
      gender: l.gender,
      mode,
      nick: l.nick || `Игрок${Math.floor(100 + Math.random() * 899)}`,
      // Только в памяти вкладки, никогда не в localStorage и не в URL.
      credentials: mode === 'solo' ? undefined : l.credentials,
      skipIntro,
    }));
    setScreen('game');
  };
  const checkAndLaunch = (l: JoinLaunch) => {
    if (attempt.current) return;
    pending.current = l;
    const controller = new AbortController(); attempt.current = controller;
    setConnection('checking');
    void probeGameServer(undefined, controller.signal).then(result => {
      if (attempt.current !== controller || controller.signal.aborted) return;
      attempt.current = null;
      if (result === 'available') startGame(l, 'online');
      else setConnection(result === 'maintenance' ? 'maintenance' : 'down');
    }).catch(() => {
      if (attempt.current !== controller || controller.signal.aborted) return;
      attempt.current = null; setConnection('down');
    });
  };
  const launch = (l: JoinLaunch) => {
    if (l.mode === 'online') checkAndLaunch(l);
    else startGame(l, 'solo');
  };
  const cancelCheck = () => { attempt.current?.abort(); attempt.current = null; pending.current = null; setConnection('idle'); };
  const toMenu = () => { cancelCheck(); setRun(r => ({ ...r, credentials: undefined })); setScreen('start'); };

  return (
    <div className="lg-root">
      {screen === 'start' && import.meta.env.VITE_TEST_MODE === '1' && <div role="status" style={{position:'fixed',top:8,left:'50%',transform:'translateX(-50%)',zIndex:1000,background:'#9a3412',color:'white',padding:'6px 14px',borderRadius:8,fontWeight:700,pointerEvents:'none'}}>ТЕСТОВАЯ ВЕРСИЯ · отдельный сервер</div>}
      {screen === 'start' && <AuthScreen onLaunch={launch} busy={connection === 'checking'} />}
      {screen === 'start' && connection === 'checking' && <div className="lg-modal-back"><div className="lg-modal" role="status"><div className="lg-modal-body">
        <p>Проверяем соединение с сервером…</p>
        <button className="lg-btn w-full mt-2" onClick={cancelCheck}>← В меню</button>
      </div></div></div>}
      {screen === 'start' && (connection === 'down' || connection === 'maintenance') && <ServerDownModal
        text={connection === 'maintenance' ? 'На сервере техработы. Сейчас войти невозможно.' : undefined}
        onMenu={cancelCheck}
        onRetry={() => { if (pending.current) checkAndLaunch(pending.current); }}
        onWalk={() => { if (pending.current) startGame(pending.current, 'walk'); }}
        onSolo={() => { if (pending.current) startGame(pending.current, 'solo'); }} />}
      {screen === 'game' && (
        <GameView key={run.key} settings={settings} newGame={run.newGame} gender={run.gender}
          nick={run.nick} mode={run.mode} autoCredentials={run.credentials} skipIntro={run.skipIntro}
          onExit={toMenu} onSettings={changeSettings}
          onWalk={(l) => startGame(l ?? { mode: 'online', nick: run.nick, gender: run.gender }, 'walk')}
          onSolo={() => startGame({ mode: 'solo', nick: run.nick, gender: run.gender }, 'solo')}
          onServerBack={(l) => startGame(l ?? { mode: 'online', nick: run.nick, gender: run.gender }, 'online', true)}
          onRetry={() => setRun(r => ({ ...r, key: r.key + 1 }))}
          onResetRetry={() => {
            if (!window.confirm('Начать одиночную игру заново? При сохранении прежний одиночный прогресс на этом устройстве будет перезаписан.')) return;
            // Не удаляем старый слот заранее: если загрузка снова не удастся,
            // он останется нетронутым до первого успешного сохранения новой игры.
            setRun(r => ({ ...r, key: r.key + 1, newGame: true, mode: 'solo', credentials: undefined }));
          }} />
      )}
    </div>
  );
}
