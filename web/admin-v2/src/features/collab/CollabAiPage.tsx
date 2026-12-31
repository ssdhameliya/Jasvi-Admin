import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpTextarea,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useToast } from '../../components/erp/ToastProvider';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDateTime } from '../../core/clock/businessClock';

type CollabTab = 'AI' | 'CHAT';

interface PresenceDto {
  userId: number;
  username?: string;
  fullName?: string;
  role?: string;
  status?: string;
  customNote?: string;
}

interface ChannelSummaryDto {
  id: number;
  channelType?: string;
  name?: string;
  unreadCount?: number;
  lastMessagePreview?: string;
  peerUserId?: number;
  peerStatus?: string;
}

interface ChatDirectoryResponse {
  selfPresence?: PresenceDto;
  users?: PresenceDto[];
  channels?: ChannelSummaryDto[];
  totalUnread?: number;
}

interface ChatMessageDto {
  id: number;
  channelId: number;
  senderId?: number;
  senderUsername?: string;
  senderName?: string;
  senderRole?: string;
  body?: string;
  reactions?: Record<string, number[]>;
  createdUtc?: string;
  editedUtc?: string;
  deleted?: boolean;
}

export function CollabAiPage() {
  const [tab, setTab] = useState<CollabTab>('AI');
  const [prompt, setPrompt] = useState('');
  const [aiMessages, setAiMessages] = useState<{ role: 'user' | 'assistant'; text: string }[]>([]);

  // Team Chat state
  const [activeChannelId, setActiveChannelId] = useState<number | null>(null);
  const [chatText, setChatText] = useState('');
  const [editingMsg, setEditingMsg] = useState<ChatMessageDto | null>(null);
  const [editText, setEditText] = useState('');
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupMembers, setGroupMembers] = useState<number[]>([]);
  const [presenceStatus, setPresenceStatus] = useState('ONLINE');

  const { session } = useAuth();
  const { pushToast } = useToast();
  const qc = useQueryClient();

  const aiStatusQ = useQuery({
    queryKey: ['ai', 'status'],
    queryFn: async ({ signal }) => (await apiRequest<Record<string, unknown>>('/api/ai/status', { signal })).data,
  });

  const dirQ = useQuery({
    queryKey: ['chat', 'directory'],
    enabled: tab === 'CHAT',
    refetchInterval: tab === 'CHAT' ? 10_000 : false,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ChatDirectoryResponse | PresenceDto[]>('/api/chat/directory', { signal });
      if (Array.isArray(res.data)) return { users: res.data, channels: [], totalUnread: 0 };
      return res.data ?? { users: [], channels: [], totalUnread: 0 };
    },
  });

  const msgsQ = useQuery({
    queryKey: ['chat', 'messages', activeChannelId],
    enabled: tab === 'CHAT' && Boolean(activeChannelId),
    refetchInterval: tab === 'CHAT' && Boolean(activeChannelId) ? 4_000 : false,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ChatMessageDto[]>(`/api/chat/channels/${activeChannelId}/messages?limit=60`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  // Presence heartbeat while on Team Chat tab
  useEffect(() => {
    if (tab !== 'CHAT') return;
    const tick = () => {
      void apiRequest('/api/chat/presence/heartbeat', { method: 'POST' }).catch(() => { /* ignore */ });
    };
    tick();
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [tab]);

  // Mark channel read when opening or receiving new messages
  useEffect(() => {
    const list = msgsQ.data ?? [];
    if (tab === 'CHAT' && activeChannelId && list.length > 0) {
      const lastId = list[list.length - 1]?.id;
      if (lastId) {
        void apiRequest(`/api/chat/channels/${activeChannelId}/read`, { method: 'POST', body: { lastReadMessageId: lastId } }).catch(() => { /* ignore */ });
      }
    }
  }, [tab, activeChannelId, msgsQ.data]);

  const aiMut = useMutation({
    mutationFn: async (text: string) =>
      apiRequest<Record<string, unknown>>('/api/ai/chat', { method: 'POST', body: { message: text, prompt: text } }),
    onSuccess: (res, text) => {
      const reply = String(res.data?.reply ?? res.data?.response ?? res.data?.message ?? JSON.stringify(res.data));
      setAiMessages((prev) => [...prev, { role: 'user', text }, { role: 'assistant', text: reply }]);
      setPrompt('');
    },
  });

  const openDirectMut = useMutation({
    mutationFn: async (peerUserId: number) =>
      apiRequest<ChannelSummaryDto>('/api/chat/channels/direct', { method: 'POST', body: { peerUserId } }),
    onSuccess: (res) => {
      if (res.data?.id) setActiveChannelId(res.data.id);
      void qc.invalidateQueries({ queryKey: ['chat', 'directory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Chat Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const createGroupMut = useMutation({
    mutationFn: async () =>
      apiRequest<ChannelSummaryDto>('/api/chat/channels/group', { method: 'POST', body: { name: groupName.trim(), memberIds: groupMembers } }),
    onSuccess: (res) => {
      if (res.data?.id) setActiveChannelId(res.data.id);
      setGroupOpen(false);
      setGroupName('');
      setGroupMembers([]);
      void qc.invalidateQueries({ queryKey: ['chat', 'directory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Group Create Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const sendMut = useMutation({
    mutationFn: async (body: string) =>
      apiRequest<ChatMessageDto>(`/api/chat/channels/${activeChannelId}/messages`, { method: 'POST', body: { body } }),
    onSuccess: () => {
      setChatText('');
      void qc.invalidateQueries({ queryKey: ['chat', 'messages', activeChannelId] });
      void qc.invalidateQueries({ queryKey: ['chat', 'directory'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Send Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const editMut = useMutation({
    mutationFn: async ({ id, body }: { id: number; body: string }) =>
      apiRequest(`/api/chat/messages/${id}`, { method: 'PUT', body: { body } }),
    onSuccess: () => {
      setEditingMsg(null);
      void qc.invalidateQueries({ queryKey: ['chat', 'messages', activeChannelId] });
    },
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/chat/messages/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['chat', 'messages', activeChannelId] }),
  });

  const reactMut = useMutation({
    mutationFn: async ({ id, emoji }: { id: number; emoji: string }) =>
      apiRequest(`/api/chat/messages/${id}/react`, { method: 'POST', body: { emoji } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['chat', 'messages', activeChannelId] }),
  });

  const presenceMut = useMutation({
    mutationFn: async (status: string) =>
      apiRequest('/api/chat/presence', { method: 'PUT', body: { status, customNote: '' } }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Presence Updated' });
      void qc.invalidateQueries({ queryKey: ['chat', 'directory'] });
    },
  });

  const dir = dirQ.data;
  const users = dir?.users ?? [];
  const channels = dir?.channels ?? [];
  const activeChannel = channels.find((c) => c.id === activeChannelId) ?? null;

  return (
    <>
      <WorkspaceSplitTemplate
        title="Team Chat & AI Assistant"
        subtitle="Live collaboration via /api/chat/* and /api/ai/*"
        icon="ai"
        listPane={
          <div className="flex flex-col gap-2">
            <ErpButton roleVariant={tab === 'AI' ? 'primary' : 'ghost'} size="sm" icon="ai" className="w-full justify-start" onClick={() => setTab('AI')}>AI Assistant</ErpButton>
            <ErpButton roleVariant={tab === 'CHAT' ? 'primary' : 'ghost'} size="sm" icon="chat" className="w-full justify-start" onClick={() => setTab('CHAT')}>
              Team Chat {dir?.totalUnread ? `(${dir.totalUnread})` : ''}
            </ErpButton>
            {tab === 'CHAT' ? (
              <div className="space-y-2 pt-2 text-xs">
                <ErpSelect value={presenceStatus} onChange={(e) => { setPresenceStatus(e.target.value); presenceMut.mutate(e.target.value); }}>
                  <option value="ONLINE">ONLINE</option>
                  <option value="AWAY">AWAY</option>
                  <option value="BUSY">BUSY</option>
                  <option value="OFFLINE">OFFLINE</option>
                </ErpSelect>
                <ErpButton size="sm" roleVariant="create" icon="create" className="w-full" onClick={() => setGroupOpen(true)}>New Group</ErpButton>
                <div className="font-bold erp-fg-neutral pt-1">Channels ({channels.length})</div>
                {channels.map((ch) => (
                  <ErpButton
                    key={ch.id}
                    size="sm"
                    roleVariant={activeChannelId === ch.id ? 'primary' : 'ghost'}
                    className="w-full justify-between"
                    onClick={() => setActiveChannelId(ch.id)}
                  >
                    <span>{ch.name || `#${ch.id}`}</span>
                    {ch.unreadCount ? <StatusBadge status={String(ch.unreadCount)} tone="warning" /> : null}
                  </ErpButton>
                ))}
                <div className="font-bold erp-fg-neutral pt-2">Directory ({users.length})</div>
                {users.map((u) => (
                  <ErpButton
                    key={u.userId}
                    size="sm"
                    roleVariant="ghost"
                    className="w-full justify-between"
                    onClick={() => openDirectMut.mutate(u.userId)}
                  >
                    <span>{u.fullName || u.username}</span>
                    <StatusBadge status={u.status || 'OFFLINE'} tone={(u.status ?? '').toUpperCase() === 'ONLINE' ? 'success' : 'neutral'} />
                  </ErpButton>
                ))}
              </div>
            ) : null}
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
                {aiMessages.length === 0 ? (
                  <p className="text-xs erp-fg-neutral m-0">Ask a question against your live ERP assistant backend.</p>
                ) : (
                  aiMessages.map((m, i) => (
                    <div key={i} className={`erp-card p-3 text-xs ${m.role === 'user' ? 'erp-tone-primary' : ''}`}>
                      <strong className="uppercase">{m.role}: </strong>
                      <span className="whitespace-pre-wrap">{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form className="space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (prompt.trim()) aiMut.mutate(prompt.trim()); }}>
                <FormField label="Message" icon="chat" htmlFor="ai-msg">
                  <ErpTextarea id="ai-msg" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Ask about invoices, GST, stock..." />
                </FormField>
                <ErpButton type="submit" roleVariant="primary" icon="send" disabled={aiMut.isPending || !prompt.trim()}>
                  {aiMut.isPending ? 'Sending...' : 'Send to AI'}
                </ErpButton>
              </form>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-sm">
                  <ErpIcon name="chat" size={16} />
                  <span>{activeChannel ? (activeChannel.name || `Channel #${activeChannel.id}`) : 'Select a colleague or channel'}</span>
                </div>
                {activeChannel?.peerStatus ? <StatusBadge status={activeChannel.peerStatus} tone={activeChannel.peerStatus === 'ONLINE' ? 'success' : 'neutral'} /> : null}
              </div>

              {activeChannelId ? (
                <>
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {(msgsQ.data ?? []).length === 0 ? (
                      <div className="erp-card p-3 text-xs erp-fg-neutral">No messages yet. Say hello!</div>
                    ) : (
                      (msgsQ.data ?? []).map((m) => {
                        const mine = (m.senderUsername ?? '').toLowerCase() === (session?.username ?? '').toLowerCase();
                        return (
                          <div key={m.id} className={`erp-card p-2.5 text-xs space-y-1 ${mine ? 'erp-tone-primary' : ''}`}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <strong>{m.senderName || m.senderUsername || 'User'}</strong>
                              <span className="erp-fg-neutral erp-mono">{m.createdUtc ? formatBusinessDateTime(m.createdUtc) : ''}{m.editedUtc ? ' • edited' : ''}</span>
                            </div>
                            <div className="whitespace-pre-wrap">{m.deleted ? '(Message deleted)' : m.body}</div>
                            {!m.deleted ? (
                              <div className="flex flex-wrap items-center gap-1 pt-1">
                                <ErpButton size="sm" roleVariant="ghost" onClick={() => reactMut.mutate({ id: m.id, emoji: '👍' })}>👍 {m.reactions?.['👍']?.length || ''}</ErpButton>
                                {mine ? (
                                  <>
                                    <ErpButton size="sm" roleVariant="ghost" icon="edit" onClick={() => { setEditingMsg(m); setEditText(m.body ?? ''); }}>Edit</ErpButton>
                                    <ErpButton size="sm" roleVariant="ghost" icon="delete" onClick={() => delMut.mutate(m.id)}>Delete</ErpButton>
                                  </>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        );
                      })
                    )}
                  </div>
                  <form className="flex gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); if (chatText.trim()) sendMut.mutate(chatText.trim()); }}>
                    <div className="flex-1">
                      <ErpInput value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Type a message..." />
                    </div>
                    <ErpButton type="submit" roleVariant="primary" icon="send" disabled={sendMut.isPending || !chatText.trim()}>Send</ErpButton>
                  </form>
                </>
              ) : (
                <div className="erp-card p-4 text-xs erp-fg-neutral">
                  Pick a teammate from the Directory on the left to start a direct chat, or click <strong>New Group</strong> to create a team channel.
                </div>
              )}
            </div>
          )
        }
      />

      <ModalFrame open={Boolean(editingMsg)} title="Edit Message" icon="edit" size="sm" onClose={() => setEditingMsg(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (editingMsg && editText.trim()) editMut.mutate({ id: editingMsg.id, body: editText.trim() }); }}>
          <ErpTextarea value={editText} onChange={(e) => setEditText(e.target.value)} />
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditingMsg(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save">Save</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={groupOpen} title="Create Group Channel" icon="chat" size="sm" onClose={() => setGroupOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => { e.preventDefault(); if (groupName.trim()) createGroupMut.mutate(); }}>
          <FormField label="Group Name" required htmlFor="grp-name"><ErpInput id="grp-name" value={groupName} onChange={(e) => setGroupName(e.target.value)} /></FormField>
          <div className="space-y-1">
            <div className="font-semibold">Members</div>
            <div className="flex flex-wrap gap-1.5">
              {users.map((u) => {
                const on = groupMembers.includes(u.userId);
                return (
                  <ErpButton key={u.userId} size="sm" roleVariant={on ? 'approve' : 'secondary'} onClick={() => setGroupMembers((prev) => (on ? prev.filter((x) => x !== u.userId) : [...prev, u.userId]))}>
                    {u.fullName || u.username}
                  </ErpButton>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setGroupOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" disabled={!groupName.trim() || createGroupMut.isPending}>Create</ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
