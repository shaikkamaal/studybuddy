import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  MessageCircle, Plus, Trash2, Send, Loader2, Bot, User, Sparkles, Menu, AlertTriangle, Info,
} from 'lucide-react';
import Buddy from '../components/Buddy';
import { EmptyState, ConfirmDialog, useToast } from '../components/ui';
import api, { ApiError } from '../lib/api';
import type { ChatConversation, ChatMessage } from '../lib/types';

const SUGGESTIONS = [
  'What should I study today?',
  'Which exam should I prepare for first?',
  'Which subject needs more attention?',
  'How much did I study this week?',
  'Break down my hardest subject into small topics',
  "I missed today's session — reorganize my schedule",
];

export default function Chat() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [convListOpen, setConvListOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ChatConversation | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState('New conversation');
  const bottomRef = useRef<HTMLDivElement>(null);
  const promptSent = useRef(false);

  const loadConversations = useCallback(async () => {
    try { setConversations(await api<ChatConversation[]>('/chat/conversations')); } catch { /* keep quiet, messages still work */ }
  }, []);
  useEffect(() => { void loadConversations(); }, [loadConversations]);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setConvListOpen(false);
    setAiError(null);
    try {
      const res = await api<{ conversation: ChatConversation; messages: ChatMessage[] }>(`/chat/conversations/${id}/messages`);
      setMessages(res.messages);
      setActiveTitle(res.conversation.title);
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not load conversation.');
    }
  }, [toast]);

  const startNewChat = useCallback(() => {
    setActiveId(null);
    setMessages([]);
    setActiveTitle('New conversation');
    setAiError(null);
    setConvListOpen(false);
  }, []);

  const send = useCallback(async (raw: string) => {
    const content = raw.trim();
    if (!content || sending) return;
    setSending(true);
    setAiError(null);
    setMessages((m) => [...m, { id: `tmp-${Date.now()}`, role: 'user', content, created_at: new Date().toISOString() }]);
    setInput('');
    try {
      const res = await api<{ conversationId: string; reply: string; messages: ChatMessage[] }>('/chat/messages', {
        method: 'POST',
        body: { conversation_id: activeId ?? undefined, content },
      });
      setActiveId(res.conversationId);
      setMessages(res.messages);
      if (activeId === null) setActiveTitle(content.slice(0, 60));
      await loadConversations();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Buddy could not respond right now.';
      if (err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED') {
        // Persisted conversation id may exist; surface a clear configuration notice.
        const convId = (err.details as { conversationId?: string })?.conversationId;
        if (convId) setActiveId(convId);
        setAiError(message);
        await loadConversations();
      } else {
        setMessages((m) => [...m, { id: `err-${Date.now()}`, role: 'assistant', content: `⚠️ ${message}`, created_at: new Date().toISOString() }]);
      }
    } finally {
      setSending(false);
    }
  }, [activeId, loadConversations, sending]);

  // Deep-link: /chat?prompt=What should I study today?
  useEffect(() => {
    const p = searchParams.get('prompt');
    if (p && !promptSent.current) {
      promptSent.current = true;
      setSearchParams({}, { replace: true });
      void send(p);
    }
  }, [searchParams, send, setSearchParams]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, sending]);

  const deleteConversation = async (c: ChatConversation) => {
    try {
      await api(`/chat/conversations/${c.id}`, { method: 'DELETE' });
      toast('success', 'Conversation deleted.');
      if (c.id === activeId) startNewChat();
      await loadConversations();
    } catch (err) {
      toast('error', err instanceof ApiError ? err.message : 'Could not delete conversation.');
    }
  };

  const ConversationList = (
    <div className="flex h-full flex-col">
      <button className="btn-primary m-3 !py-2.5" onClick={startNewChat}><Plus size={18} /> New conversation</button>
      <div className="flex-1 overflow-y-auto nice-scroll px-3 pb-3">
        {conversations.length === 0 && <p className="px-2 py-6 text-center text-xs font-semibold text-muted">No conversations yet. Ask me anything about your studies!</p>}
        {conversations.map((c) => (
          <div key={c.id} className={`group mb-1.5 flex cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2 transition ${c.id === activeId ? 'border-primary-300 bg-primary-50' : 'border-transparent hover:bg-primary-50/60'}`}
            role="button" tabIndex={0} onClick={() => void openConversation(c.id)} onKeyDown={(e) => e.key === 'Enter' && void openConversation(c.id)}>
            <MessageCircle size={16} className="shrink-0 text-primary-400" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-extrabold text-ink">{c.title}</p>
              {c.last_message && <p className="truncate text-[10px] font-semibold text-muted">{c.last_message}</p>}
            </div>
            <button className="rounded-lg p-1 text-muted opacity-0 transition hover:text-rose-500 focus:opacity-100 group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); setConfirmDelete(c); }} aria-label="Delete conversation"><Trash2 size={15} /></button>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-8.5rem)] min-h-[480px] gap-4 lg:h-[calc(100dvh-5rem)]">
      {/* Desktop conversation rail */}
      <aside className="card hidden w-64 shrink-0 flex-col overflow-hidden lg:flex">{ConversationList}</aside>

      {/* Mobile conversation drawer */}
      {convListOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Conversations">
          <button className="absolute inset-0 bg-ink/45" onClick={() => setConvListOpen(false)} aria-label="Close" />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white shadow-pop">{ConversationList}</aside>
        </div>
      )}

      {/* Chat pane */}
      <div className="card flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex items-center gap-3 border-b border-primary-50 px-4 py-3">
          <button className="icon-btn lg:hidden" onClick={() => setConvListOpen(true)} aria-label="Conversations"><Menu size={20} /></button>
          <Buddy size={38} mood="happy" />
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-extrabold text-ink">{activeTitle}</p>
            <p className="text-[10px] font-bold uppercase tracking-widest text-mint-600">Buddy AI · your academic companion</p>
          </div>
          {aiError && <span className="ml-auto chip bg-amber-100 text-amber-800"><AlertTriangle size={12} /> AI offline</span>}
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto nice-scroll bg-gradient-to-b from-primary-50/30 to-transparent p-4 sm:p-5" aria-live="polite">
          {aiError && (
            <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-semibold text-amber-900">
              <Info size={17} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-extrabold">Buddy AI isn't configured on this server.</p>
                <p className="mt-0.5">{aiError}</p>
                <p className="mt-1">Your message was saved. Once the owner sets <code className="rounded bg-amber-100 px-1">GEMINI_API_KEY</code>, replies will come from the real model — nothing here is simulated.</p>
              </div>
            </div>
          )}
          {messages.length === 0 && !aiError && (
            <EmptyState icon={<Buddy size={80} mood="excited" />} title="Hi, I'm Buddy!"
              subtitle="Ask me about your schedule, exams, subjects or study strategy — I can see your real subjects, deadlines and plan."
              action={
                <div className="flex max-w-md flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => void send(s)} className="rounded-full border border-lavender-200 bg-lavender-50 px-3 py-1.5 text-left text-[11px] font-bold text-lavender-700 transition hover:border-lavender-400 hover:bg-lavender-100">{s}</button>
                  ))}
                </div>
              } />
          )}
          {messages.map((m) => {
            const mine = m.role === 'user';
            return (
              <div key={m.id} className={`flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
                <span className={`mb-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl ${mine ? 'bg-primary-100 text-primary-600' : 'bg-lavender-100 text-lavender-600'}`} aria-hidden>
                  {mine ? <User size={16} /> : <Bot size={17} />}
                </span>
                <div className={`max-w-[78%] whitespace-pre-wrap rounded-3xl px-4 py-2.5 text-[13.5px] font-medium leading-relaxed sm:max-w-[70%] ${mine ? 'rounded-br-md bg-primary-500 text-white' : 'rounded-bl-md border border-primary-100 bg-white text-ink shadow-sm'}`}>
                  {m.content}
                </div>
              </div>
            );
          })}
          {sending && (
            <div className="flex items-end gap-2">
              <span className="mb-1 flex h-8 w-8 items-center justify-center rounded-2xl bg-lavender-100 text-lavender-600"><Bot size={17} /></span>
              <div className="flex items-center gap-1.5 rounded-3xl rounded-bl-md border border-primary-100 bg-white px-4 py-3 shadow-sm" aria-label="Buddy is typing">
                {[0, 150, 300].map((d) => <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-lavender-400" style={{ animationDelay: `${d}ms` }} />)}
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Composer */}
        <form className="flex items-center gap-2 border-t border-primary-50 bg-white p-3" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
          <Sparkles size={19} className="ml-1 shrink-0 text-lavender-400" aria-hidden />
          <input className="input !rounded-full !border-0 !bg-primary-50/60 focus:!bg-white" placeholder="Ask Buddy…" value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} aria-label="Message Buddy" />
          <button type="submit" className="btn-lavender !rounded-full !p-3" disabled={sending || !input.trim()} aria-label="Send">
            {sending ? <Loader2 className="animate-spin" size={19} /> : <Send size={19} />}
          </button>
        </form>
      </div>

      {confirmDelete && <ConfirmDialog title="Delete conversation?" message={`"${confirmDelete.title}" and all its messages will be permanently deleted.`} confirmLabel="Delete" danger onClose={() => setConfirmDelete(null)} onConfirm={() => void deleteConversation(confirmDelete)} />}
    </div>
  );
}
