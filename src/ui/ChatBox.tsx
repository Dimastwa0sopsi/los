import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Game } from '../game/game';

/** мини-окно чата: T — открыть, Enter — отправить. 50 команд: /help, /cmds, /pay, /give, /sellhouse … */
export function ChatBox({ g, mobile, online }: { g: Game; mobile: boolean; online: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [, tick] = useState(0);
  const inp = useRef<HTMLInputElement>(null);
  // A held opening key must not auto-repeat into the freshly focused input.
  const openingKey = useRef<string | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelCloseTimer = () => { if (closeTimer.current !== null) { clearTimeout(closeTimer.current); closeTimer.current = null; } };
  const list = useRef<HTMLDivElement>(null);
  const hist = useRef<string[]>([]); const hi = useRef(-1);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 400); return () => clearInterval(t); }, []);
  // открытие синхронно внутри жеста — иначе мобильные браузеры не показывают клавиатуру
  const openNow = (key?: string) => { if (g.bankBusy) return; cancelCloseTimer(); openingKey.current = key ?? null; flushSync(() => setOpen(true)); g.input.enabled = false; g.input.releaseAll(); inp.current?.focus(); };
  useEffect(() => {
    const release = (e: KeyboardEvent) => { if (openingKey.current === e.code) openingKey.current = null; };
    const blur = () => { openingKey.current = null; };
    window.addEventListener('keyup', release); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keyup', release); window.removeEventListener('blur', blur); cancelCloseTimer(); };
  }, []);
  useEffect(() => { g.chatFocus = openNow; return () => { g.chatFocus = null; }; });
  const msgs = g.chatLog();
  useEffect(() => { list.current?.scrollTo(0, 1e6); }, [msgs.length, open]);
  const close = () => { cancelCloseTimer(); openingKey.current = null; setOpen(false); setText(''); hi.current = -1; inp.current?.blur(); if (!g.panel && !g.bankBusy) { g.input.enabled = true; g.input.releaseAll(); } };
  const send = () => { const t = text.trim(); if (t) { g.chatSubmit(t); hist.current.unshift(t); hist.current = hist.current.slice(0, 20); } close(); };
  const now = Date.now();
  const shown = open ? msgs.slice(-50) : msgs.filter((m) => now - m.t < 14000).slice(-6);
  // Открытый чат занимает нижнюю часть экрана; вход — на панели управления.
  const style: React.CSSProperties | undefined = mobile
    ? open
      ? { top: 'auto', bottom: 'calc(8px + var(--safe-b))', left: 'calc(8px + var(--safe-l))', right: 'calc(8px + var(--safe-r))', width: 'auto', padding: 8, borderRadius: 16, background: 'rgba(10,12,18,.94)', border: '1px solid var(--line2)' }
      : undefined
    : undefined;
  return (
    <div className={`chat ${open ? 'open' : ''} ${mobile ? 'mob' : ''}`} style={style}
      onPointerDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      {(open || shown.length > 0) && (
        <div className="chat-list" ref={list} style={mobile ? { maxHeight: open ? '34vh' : '96px' } : undefined}>
          {shown.map((m, i) => (
            <div key={i} className={`chat-msg ${m.kind ?? ''} ${m.me ? 'mine' : ''}`} style={{ opacity: open ? 1 : Math.min(1, (14000 - (now - m.t)) / 2500) }}>
              {m.kind === 'me' ? <i style={{ color: m.color }}>* {m.name} {m.text}</i>
                : m.kind === 'news' ? <><span className="news-tag">📰 СМИ</span> <b>{m.name}:</b> {m.text}</>
                : m.kind === 'sys' ? <><span style={{ color: m.color }}>⚙ {m.text}</span></>
                : m.kind === 'weather' ? <><span className="wthr-tag">🌤 ПОГОДА</span> <span style={{ color: m.color }}>{m.text}</span></>
                : <><b style={{ color: m.color }}>{m.name}</b> {m.text}</>}
            </div>
          ))}
          {open && !msgs.length && <div className="chat-msg sys">{online ? 'Сообщений пока нет' : 'Сообщений пока нет — сводка погоды придёт первой'}</div>}
        </div>
      )}
      {open ? (
        <div className="chat-in">
          <input ref={inp} value={text} maxLength={220} enterKeyHint="send" autoComplete="off" placeholder={online ? 'Сообщение или /команда…' : 'Команда: /help · /mycars · /sellhouse'} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (openingKey.current === e.code) { e.preventDefault(); return; }
              if (e.key === 'Enter') send();
              if (e.key === 'Escape') close();
              if (e.key === 'ArrowUp' && hist.current.length) { hi.current = Math.min(hist.current.length - 1, hi.current + 1); setText(hist.current[hi.current]); e.preventDefault(); }
              if (e.key === 'ArrowDown') { hi.current = Math.max(-1, hi.current - 1); setText(hi.current >= 0 ? hist.current[hi.current] : ''); }
            }} onFocus={cancelCloseTimer} onBlur={() => { if (!mobile && !text) { cancelCloseTimer(); closeTimer.current = setTimeout(close, 120); } }} />
          <button onPointerDown={(e) => { e.preventDefault(); send(); }}>➤</button>
          {mobile && <button className="x" onPointerDown={(e) => { e.preventDefault(); close(); }}>✕</button>}
        </div>
      ) : null}
    </div>
  );
}
