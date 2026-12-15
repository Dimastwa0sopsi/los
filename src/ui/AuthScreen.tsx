// Стартовое меню: онлайн и полноценная одиночная игра — отдельные режимы.
// Временная офлайн-прогулка остаётся доступна при отсутствии сервера.
import menuBg from '../assets/menu.jpg';
import { type JoinLaunch } from './OnlineJoin';
import { currentAccount, updateAccount } from '../game/accounts';
import { APP_BUILD, versionShort } from '../version';

const NICK_KEY = 'losgorod_nick';
const GENDER_KEY = 'losgorod_gender';

function savedNick(): string {
  try { return localStorage.getItem(NICK_KEY) ?? ''; } catch { return ''; }
}

/** ник для игры: из аккаунта → сохранённый в браузере → случайный «Игрок123» */
function pickNick(): string {
  const acc = currentAccount();
  const nick = (acc?.nick || savedNick() || `Игрок${Math.floor(100 + Math.random() * 899)}`).slice(0, 16);
  try { localStorage.setItem(NICK_KEY, nick); } catch { /* приватный режим */ }
  return nick;
}

export function AuthScreen({ onLaunch, busy = false }: { onLaunch: (l: JoinLaunch) => void; busy?: boolean }) {
  const play = (mode: JoinLaunch['mode']) => {
    if (busy) return;
    const acc = currentAccount();
    let gender: 'm' | 'f' = 'm';
    try { gender = (localStorage.getItem(GENDER_KEY) === 'f' ? 'f' : 'm'); } catch { /* */ }
    if (acc) {
      gender = acc.gender;
      updateAccount(acc.login, { gender });
    }
    const nick = pickNick();
    try { localStorage.setItem(GENDER_KEY, gender); } catch { /* приватный режим */ }
    onLaunch({ mode, nick, gender });
  };

  return (
    <div className="auth-root">
      {/* фон меню — статичная картинка */}
      <div className="auth-photo" style={{ backgroundImage: `url(${menuBg})` }} />
      <div className="auth-veil" />

      <div className="auth-brand">
        <h1 className="lg-logo">ЛОС-ГОРОД</h1>
      </div>

      <div className="auth-side">
        <div className="auth-panel auth-panel-min">
          <div className="auth-mode-list">
            <button className="lg-btn lg-btn-main auth-play" onClick={() => play('online')} disabled={busy}>
              {busy ? '⏳ Проверяем сервер…' : '▶ Играть онлайн'}
            </button>
            <button className="lg-btn auth-solo" onClick={() => play('solo')} disabled={busy}>
              🎮 Одиночная игра
            </button>
            <p className="auth-mode-note">Без сервера · прогресс сохраняется в этом браузере</p>
            <p className="auth-mode-note">Офлайн-прогулка доступна, когда сервер недоступен</p>
          </div>
        </div>
      </div>

      {/* версия сборки внизу экрана: у каждого обновления свой номер */}
      <div className="auth-ver" title={`Сборка ${APP_BUILD}`}>
        <i />{versionShort()}<span>· сборка {APP_BUILD}</span>
      </div>
    </div>
  );
}
