import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErpButton, ErpIcon, ErpInput, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';

type CollabTab = 'AI' | 'CHAT';

export function CollabAiPage() {
  const [tab, setTab] = useState<CollabTab>('AI');
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);

  const aiStatusQ = useQuery({
    queryKey: ['ai', 'status'],
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>>('/api/ai/status', { signal })).data,
  });

  const dirQ = useQuery({
    queryKey: ['chat', 'directory'],
    enabled: tab === 'CHAT',
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>[]>('/api/chat/directory', { signal })).data ?? [],
  });

  const chatMut = useMutation({
    mutationFn: async (text: string) =>
      apiRequest<Record<string, unknown>>('/api/ai/chat', { method: 'POST', body: { message: text, prompt: text } }),
    onSuccess: (res, text) => {
      const reply = String(res.data?.reply ?? res.data?.response ?? res.data?.message ?? JSON.stringify(res.data));
      setMessages((prev) => [...prev, { role: 'user', text }, { role: 'assistant', text: reply }]);
      setPrompt('');
    },
  });

  return (
    <WorkspaceSplitTemplate
      title="Team Chat & AI Assistant"
      subtitle="Live collaboration via /api/chat/* and /api/ai/*"
      icon="ai"
      listPane={
        <div className="flex flex-col gap-1.5">
          <ErpButton roleVariant={tab === 'AI' ? 'primary' : 'ghost'} size="sm" icon="ai" className="w-full justify-start" onClick={() => setTab('AI')}>AI Assistant</ErpButton>
          <ErpButton roleVariant={tab === 'CHAT' ? 'primary' : 'ghost'} size="sm" icon="chat" className="w-full justify-start" onClick={() => setTab('CHAT')}>Team Directory</ErpButton>
        </div>
      }
      editorPane={
        tab === 'AI' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold"><ErpIcon name="ai" size={16} /><span>Jasvi ERP AI Copilot</span></div>
              <StatusBadge status={String(aiStatusQ.data?.mode ?? aiStatusQ.data?.status ?? 'LIVE')} tone="primary" />
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto">
              {messages.length === 0 ? (
                <p className="text-xs erp-fg-neutral m-0">Ask a question against your live ERP assistant backend.</p>
              ) : (
                messages.map((m, i) => (
                  <div key={i} className={`erp-card p-3 text-xs ${m.role === 'user' ? 'erp-tone-primary' : ''}`}>
                    <strong className="uppercase">{m.role}: </strong>
                    <span className="whitespace-pre-wrap">{m.text}</span>
                  </div>
                ))
              )}
            </div>
            <form className="space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (prompt.trim()) chatMut.mutate(prompt.trim()); }}>
              <FormField label="Message" icon="chat" htmlFor="ai-msg">
                <ErpTextarea id="ai-msg" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Ask about invoices, GST, stock..." />
              </FormField>
              <ErpButton type="submit" roleVariant="primary" icon="send" disabled={chatMut.isPending || !prompt.trim()}>
                {chatMut.isPending ? 'Sending...' : 'Send to AI'}
              </ErpButton>
            </form>
          </div>
        ) : (
          <div className="space-y-2">
            <strong className="text-sm">Team Directory ({dirQ.data?.length ?? 0})</strong>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {(dirQ.data ?? []).map((u, i) => (
                <div key={String(u.id ?? u.username ?? i)} className="erp-card p-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold">{String(u.fullName ?? u.displayName ?? u.username ?? i)}</div>
                    <div className="erp-fg-neutral erp-mono">{String(u.role ?? '')}</div>
                  </div>
                  <StatusBadge status={u.online ? 'ONLINE' : 'OFFLINE'} tone={u.online ? 'success' : 'neutral'} />
                </div>
              ))}
            </div>
            <ErpInput placeholder="Real-time channel composer connects via /api/chat/stream" disabled />
          </div>
        )
      }
    />
  );
}
