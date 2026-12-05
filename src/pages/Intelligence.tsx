import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, BarChart3, Box, ChartNoAxesCombined, MessageSquare, Plus, Sparkles, TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api, message, useQuery, type Data } from '../api';
import { Badge, Button, Empty, ErrorState, Loading, PageHeader, Panel, dateLabel } from '../components/ui';

const questions = [
  { icon: ChartNoAxesCombined, title: 'Sales today', text: 'What were today’s total sales?' },
  { icon: Box, title: 'Restock priorities', text: 'Which products should we consider restocking?' },
  { icon: TrendingUp, title: 'Compare months', text: 'Compare this month’s revenue with the previous month.' },
  { icon: BarChart3, title: 'Gross profit', text: 'What is our gross profit this month?' },
];
type Conversation = Data<'ai:history'>;

export default function Intelligence() {
  const sessions = useQuery('ai:sessions', {});
  const settings = useQuery('settings:read', {});
  const [chat, setChat] = useState<Conversation>();
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const scroll = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight; }, [chat, pending]);

  async function select(id?: string) {
    setError(''); setDraft('');
    if (!id) { setChat(undefined); input.current?.focus(); return; }
    setLoading(true);
    try { setChat(await api('ai:history', { id })); }
    catch (err) { setError(message(err)); }
    finally { setLoading(false); }
  }
  async function ask(question: string) {
    if (!question.trim() || pending || loading) return;
    setPending(question.trim()); setDraft(''); setError('');
    try { setChat(await api('ai:ask', { id: chat?.id, question })); sessions.refresh(); }
    catch (err) { setError(message(err)); setDraft(question); }
    finally { setPending(''); input.current?.focus(); }
  }
  function send(event: FormEvent) { event.preventDefault(); void ask(draft); }

  return <>
    <PageHeader title="NEXORA Intelligence" description="Ask about sales, inventory, expenses, and profitability." actions={settings.data && <Badge tone={settings.data.aiConfigured ? 'success' : 'indigo'}><Sparkles size={15} /> {settings.data.aiConfigured ? 'AI provider configured' : 'Offline analytics'}</Badge>} />
    <div className="assistant-layout">
      <Panel title="Conversations" actions={<Button onClick={() => void select()} disabled={Boolean(pending) || loading}><Plus size={16} /> New</Button>}>
        {sessions.error && <ErrorState error={sessions.error} retry={sessions.refresh} />}
        {sessions.loading && !sessions.data && <Loading />}
        {sessions.data?.length === 0 && <Empty title="No conversations yet" />}
        <div className="chat-sessions">{sessions.data?.map(session => <button key={session.id} aria-pressed={chat?.id === session.id} disabled={Boolean(pending) || loading} onClick={() => void select(session.id)}><MessageSquare size={16} /><span><strong>{session.title}</strong><small>{dateLabel(session.updatedAt)}</small></span></button>)}</div>
      </Panel>
      <Panel className="assistant-chat" title={chat?.title ?? 'New conversation'} subtitle={settings.data?.aiConfigured ? 'Answers use approved business data' : 'Answers use predefined business queries'}>
        <div className="chat-scroll" ref={scroll} aria-live="polite">
          {loading ? <Loading /> : !chat && !pending ? <div className="chat-welcome"><span className="assistant-emblem"><Sparkles size={28} /></span><h2>What would you like to know?</h2><div className="suggested-questions">{questions.map(({ icon: Icon, title, text }) => <button key={title} onClick={() => void ask(text)}><Icon size={19} /><span><strong>{title}</strong><small>{text}</small></span></button>)}</div></div>
            : chat?.messages.map(item => <div key={item.id} className={'chat-message ' + item.role}>{item.role === 'assistant' && <span className="chat-avatar"><Sparkles size={17} /></span>}<div><div className="chat-caption">{item.role === 'user' ? 'You' : item.source === 'online' ? 'NEXORA Intelligence · AI response' : 'NEXORA Intelligence · Offline analytics'}</div><p>{item.body}</p></div></div>)}
          {pending && <><div className="chat-message user"><div><div className="chat-caption">You</div><p>{pending}</p></div></div><div className="chat-message assistant"><span className="chat-avatar"><Sparkles size={17} /></span><p>Checking business records…</p></div></>}
        </div>
        {error && <ErrorState error={error} />}
        <form className="chat-composer" onSubmit={send}><textarea ref={input} aria-label="Ask a business question" placeholder="Ask about your business…" rows={2} maxLength={1200} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void ask(draft); }
        }} /><Button type="submit" variant="primary" aria-label="Send question" disabled={!draft.trim() || Boolean(pending) || loading}><ArrowUp size={19} /></Button></form>
        {settings.data && !settings.data.aiConfigured && <div className="chat-footnote">Offline analytics is active. <Link to="/settings" className="text-link">Configure an AI provider</Link></div>}
      </Panel>
    </div>
  </>;
}
