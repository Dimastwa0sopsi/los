import { useEffect, useState } from 'react';
import type { Game } from '../game/game';
import { checkText, NEWS_MAX } from '../game/moderation';
import { Modal } from './MenuScreens';
import { localNoticeList, postLocalNotice } from '../game/localNotices';
import type { InteriorNotice } from '../game/net';

const errors: Record<string, string> = {
  cooldown: 'Следующее объявление можно разместить через час после предыдущего.',
  full: 'На доске пока нет свободного места. Попробуйте позже.',
  muted: 'Публикация недоступна: администратор отключил чат.',
  slow: 'Подождите немного перед повторной отправкой.',
  invalid: 'Проверьте текст объявления.', storage: 'Не удалось сохранить объявление. Проверьте подключение и хранилище браузера.',
};

export function NoticePanel({ g, board, close }: {g:Game; board:string; close:()=>void}) {
  const [, update] = useState(0);
  const [text, setText] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [localPosts, setLocalPosts] = useState<InteriorNotice[]>([]);
  const net = g.net;
  useEffect(() => {
    if (!g.online || !net) return;
    const refresh = () => update(n => n + 1);
    net.onNotices=refresh; net.openNotices(board);
    const timer=window.setInterval(() => { refresh(); net.refreshNotices(); }, 5000);
    return () => { window.clearInterval(timer); if (net.onNotices===refresh) net.onNotices=null; net.closeNotices(board); };
  }, [board, g.online, net]);
  useEffect(() => {
    if (g.online) return;
    const refresh=()=>{try { setLocalPosts(localNoticeList(localStorage,board)); } catch { setLocalPosts([]); }};
    refresh(); const timer=window.setInterval(refresh,5000);
    return ()=>window.clearInterval(timer);
  }, [board,g.online]);
  useEffect(() => {
    if (!waiting) return;
    const timer=window.setTimeout(()=>{setWaiting(false);net?.refreshNotices();setError('Ответ сервера не получен. Проверьте доску перед повторной отправкой.');},10000);
    return ()=>window.clearTimeout(timer);
  }, [waiting,net]);
  useEffect(() => {
    if (!waiting || !net?.noticeResult) return;
    const result=net.noticeResult; setWaiting(false);
    if (result.ok) { setText(''); setError(''); setSuccess(true); }
    else { setSuccess(false); setError(errors[result.error ?? ''] ?? result.error ?? 'Не удалось разместить объявление.'); }
  }, [waiting, net?.noticeResult]);
  const ready=!g.online || (!!net?.sessionReady && !!net.noticesSupported);
  const posts=(g.online ? (net?.noticeBoard===board ? net.noticePosts : []) : localPosts).filter(p=>p.until>Date.now());
  const send=() => {
    const check=checkText(text,'news');
    if (!check.ok) { setError(check.error ?? 'Проверьте текст'); return; }
    setError(''); setSuccess(false);
    if (!g.online) {
      try {
        const result=postLocalNotice(localStorage,board,g.getState().nick || 'Вы',check.clean);
        if (!result.ok) {setError(errors[result.error ?? ''] ?? result.error ?? 'Не удалось разместить объявление.');return;}
        setText('');setSuccess(true);setLocalPosts(localNoticeList(localStorage,board));
      } catch {setError(errors.storage);}
      return;
    }
    if (!net?.postNotice(check.clean)) { setError('Нет подключения к доске.'); return; }
    setWaiting(true);
  };
  return <Modal title="📌 Доска объявлений" onClose={close} wide>
    <p className="tb-note">{g.online ? 'Объявление видно всем у этой доски 10 минут. Одно объявление на аккаунт в час, бесплатно.' : 'В одиночной игре объявления хранятся на этом устройстве 10 минут. Новое объявление — раз в час.'}</p>
    {g.online && !net?.sessionReady ? <p>Подключение к серверу…</p> : g.online && !net?.noticesSupported ? <p>Обновите сервер: общие доски пока не поддерживаются.</p> : <>
      <div className="lg-list" style={{maxHeight:'30vh',overflowY:'auto'}} aria-live="polite">
        {posts.length===0 && <p className="tb-note">На этой доске пока нет объявлений.</p>}
        {posts.map(p=><div className="ui-card" key={p.id} style={{marginBottom:8}}><b>{p.who}</b><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{p.text}</p><small>Ещё {Math.max(1,Math.ceil((p.until-Date.now())/60000))} мин.</small></div>)}
      </div>
      <label htmlFor="notice-text">Ваше объявление</label>
      <textarea id="notice-text" value={text} maxLength={NEWS_MAX} onChange={e=>setText(e.target.value)} rows={3} style={{width:'100%',color:'#111827',padding:8,borderRadius:8}} />
      <small>{text.length}/{NEWS_MAX} · без мата, ссылок и контактов</small>
      {error && <p role="alert" style={{color:'#fca5a5'}}>{error}</p>}
      {success && <p style={{color:'#86efac'}}>Объявление опубликовано.</p>}
      <div><button className="ui-btn main mt-2" disabled={!ready || waiting} onClick={send}>{waiting ? 'Отправляем…' : 'Разместить'}</button></div>
    </>}
  </Modal>;
}
