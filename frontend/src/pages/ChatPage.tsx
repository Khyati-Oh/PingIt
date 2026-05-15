import {
  ChangeEvent,
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type UIEvent,
} from 'react';
import type { Socket } from 'socket.io-client';
import { useAuth } from '../context/AuthContext';
import {
  ApiUser,
  createRoom,
  fetchMessages,
  fetchRoomMessages,
  fetchRooms,
  fetchUsers,
  getApiBase,
  uploadAttachment,
  type ApiAttachment,
  type ApiMessage,
  type ApiRoom,
} from '../lib/api';
import { createAuthenticatedSocket } from '../lib/socket';
import {
  getNotificationPermission,
  isNotificationSupported,
  requestNotificationPermission,
  showDesktopNotification,
} from '../lib/notifications';

function fileUrl(relative: string) {
  return `${getApiBase()}${relative}`;
}

function normalizeMessage(m: ApiMessage): ApiMessage {
  return {
    ...m,
    readAt: m.readAt ?? null,
    attachment: m.attachment ?? null,
    roomId: m.roomId ?? null,
    to: m.to ?? null,
  };
}

function formatTime(iso: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

function getMessageSenderName(msg: ApiMessage, user: ApiUser | null, selected: ApiUser | null, activeRoom: ApiRoom | null, users: ApiUser[]) {
  if (msg.from === user?.id) return 'You';
  const inRoom = activeRoom?.members.find((m) => m.id === msg.from)?.username;
  if (inRoom) return inRoom;
  const selectedName = selected?.id === msg.from ? selected.username : undefined;
  if (selectedName) return selectedName;
  const userEntry = users.find((u) => u.id === msg.from);
  return userEntry?.username ?? 'Someone';
}

function shouldNotifyForDm(msg: ApiMessage, user: ApiUser | null, selected: ApiUser | null) {
  if (!user || msg.from === user.id) return false;
  if (!isNotificationSupported() || Notification.permission !== 'granted') return false;
  if (selected?.id === msg.from && document.visibilityState === 'visible') return false;
  return true;
}

function shouldNotifyForRoom(msg: ApiMessage, activeRoom: ApiRoom | null) {
  if (!msg.roomId) return false;
  if (!isNotificationSupported() || Notification.permission !== 'granted') return false;
  if (activeRoom?.id === msg.roomId && document.visibilityState === 'visible') return false;
  return true;
}

function notificationBody(msg: ApiMessage) {
  if (msg.body?.trim()) {
    return msg.body.length > 100 ? `${msg.body.slice(0, 97)}...` : msg.body;
  }
  if (msg.attachment) return 'Sent an attachment.';
  return 'New message received.';
}

export function ChatPage() {
  const { user, logout } = useAuth();
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [debouncedUserQuery, setDebouncedUserQuery] = useState('');
  const [selected, setSelected] = useState<ApiUser | null>(null);
  const [activeRoom, setActiveRoom] = useState<ApiRoom | null>(null);
  const [rooms, setRooms] = useState<ApiRoom[]>([]);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<'people' | 'groups'>('people');
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupMemberIds, setNewGroupMemberIds] = useState<Set<string>>(() => new Set());
  const [groupPickUsers, setGroupPickUsers] = useState<ApiUser[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [roomTyping, setRoomTyping] = useState(false);
  const [messages, setMessages] = useState<ApiMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [online, setOnline] = useState<Set<string>>(() => new Set());
  const [listError, setListError] = useState<string | null>(null);
  const [socketError, setSocketError] = useState<string | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<ApiAttachment | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermission | 'unsupported'>('default');
  const socketRef = useRef<Socket | null>(null);
  const usersRef = useRef<ApiUser[]>([]);
  const selectedRef = useRef<ApiUser | null>(null);
  const activeRoomRef = useRef<ApiRoom | null>(null);
  const listBottomRef = useRef<HTMLDivElement | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement | null>(null);
  const peerTypingClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const roomTypingClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);

  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedUserQuery(userQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [userQuery]);

  useEffect(() => {
    if (!isNotificationSupported()) {
      setNotificationPermission('unsupported');
      return;
    }
    setNotificationPermission(getNotificationPermission());
  }, []);

  useEffect(() => {
    usersRef.current = users;
  }, [users]);

  const enableNotifications = useCallback(async () => {
    if (!isNotificationSupported()) {
      setNotificationPermission('unsupported');
      return;
    }
    const permission = await requestNotificationPermission();
    setNotificationPermission(permission);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchUsers(debouncedUserQuery || undefined)
      .then((list) => {
        if (!cancelled) setUsers(list);
      })
      .catch((e) => {
        if (!cancelled) setListError(e instanceof Error ? e.message : 'Failed to load users');
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedUserQuery]);

  useEffect(() => {
    if (!showNewGroup || !user) return;
    let cancelled = false;
    fetchUsers()
      .then((list) => {
        if (!cancelled) setGroupPickUsers(list.filter((u) => u.id !== user.id));
      })
      .catch(() => {
        if (!cancelled) setGroupPickUsers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [showNewGroup, user]);

  useEffect(() => {
    let cancelled = false;
    fetchRooms()
      .then((list) => {
        if (!cancelled) {
          setRooms(list);
          setRoomsError(null);
        }
      })
      .catch((e) => {
        if (!cancelled) setRoomsError(e instanceof Error ? e.message : 'Failed to load groups');
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    if (activeRoom) {
      let cancelled = false;
      fetchRoomMessages(activeRoom.id, { limit: 50 })
        .then((page) => {
          if (!cancelled) {
            setMessages(page.messages.map(normalizeMessage));
            setHasMore(page.hasMore);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setMessages([]);
            setHasMore(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }
    if (selected) {
      let cancelled = false;
      fetchMessages(selected.id, { limit: 50 })
        .then((page) => {
          if (!cancelled) {
            setMessages(page.messages.map(normalizeMessage));
            setHasMore(page.hasMore);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setMessages([]);
            setHasMore(false);
          }
        });
      return () => {
        cancelled = true;
      };
    }
    setMessages([]);
    setHasMore(false);
  }, [selected, activeRoom, user]);

  const loadOlder = useCallback(async () => {
    if ((!selected && !activeRoom) || !messages.length || !hasMore || loadingOlder) return;
    const oldestId = messages[0].id;
    const el = messagesScrollRef.current;
    const prevHeight = el?.scrollHeight ?? 0;
    setLoadingOlder(true);
    try {
      const page = activeRoom
        ? await fetchRoomMessages(activeRoom.id, { before: oldestId, limit: 50 })
        : selected
          ? await fetchMessages(selected.id, { before: oldestId, limit: 50 })
          : null;
      if (!page) return;
      setMessages((prev) => {
        const next = [...page.messages.map(normalizeMessage), ...prev];
        const seen = new Set<string>();
        return next.filter((m) => {
          if (seen.has(m.id)) return false;
          seen.add(m.id);
          return true;
        });
      });
      setHasMore(page.hasMore);
      requestAnimationFrame(() => {
        const box = messagesScrollRef.current;
        if (box) box.scrollTop += box.scrollHeight - prevHeight;
      });
    } catch {
      /* keep existing messages */
    } finally {
      setLoadingOlder(false);
    }
  }, [selected, activeRoom, messages, hasMore, loadingOlder]);

  useEffect(() => {
    let socket: Socket;
    try {
      socket = createAuthenticatedSocket();
    } catch {
      setSocketError('Could not connect to chat.');
      return;
    }
    socketRef.current = socket;
    setSocketError(null);

    socket.on('connect_error', () => {
      setSocketError('Realtime connection failed. Is the server running?');
    });

    socket.on('connect', () => {
      setSocketError(null);
      const sel = selectedRef.current;
      const ar = activeRoomRef.current;
      if (sel && user && !ar) {
        window.setTimeout(() => {
          if (socket.connected) {
            socket.emit('dm:read', { withUserId: sel.id });
          }
        }, 200);
      }
    });

    socket.on('presence:sync', (payload: { onlineUserIds: string[] }) => {
      setOnline(new Set(payload.onlineUserIds));
    });

    socket.on('user:online', (payload: { userId: string }) => {
      setOnline((prev) => new Set(prev).add(payload.userId));
    });

    socket.on('user:offline', (payload: { userId: string }) => {
      setOnline((prev) => {
        const next = new Set(prev);
        next.delete(payload.userId);
        return next;
      });
    });

    socket.on('room:invite', (payload: { roomId: string; name?: string }) => {
      socket.emit('room:subscribe', { roomId: payload.roomId });
      if (isNotificationSupported() && Notification.permission === 'granted') {
        showDesktopNotification('Group Invite', {
          body: `You were added to: ${payload.name || 'Group chat'}`,
          tag: `room-invite-${payload.roomId}`,
        });
      }
      fetchRooms()
        .then(setRooms)
        .catch(() => {
          /* ignore */
        });
    });

    socket.on('dm:message', (msg: ApiMessage) => {
      if (!user) return;
      if (msg.roomId) return;
      const sel = selectedRef.current;
      const peer =
        sel &&
        msg.to &&
        ((msg.from === user.id && msg.to === sel.id) ||
          (msg.to === user.id && msg.from === sel.id));
      if (shouldNotifyForDm(msg, user, sel)) {
        showDesktopNotification(getMessageSenderName(msg, user, sel, activeRoomRef.current, usersRef.current), {
          body: notificationBody(msg),
          tag: `dm-${msg.id}`,
        });
      }
      if (peer) {
        const normalized = normalizeMessage({
          ...msg,
          readAt: msg.readAt ?? null,
          attachment: msg.attachment ?? null,
        });
        setMessages((prev) => {
          if (prev.some((m) => m.id === normalized.id)) return prev;
          return [...prev, normalized];
        });
      }
    });

    socket.on('room:message', (msg: ApiMessage) => {
      if (!user) return;
      const ar = activeRoomRef.current;
      if (shouldNotifyForRoom(msg, ar)) {
        showDesktopNotification(
          ar?.name ? `${ar.name} • ${getMessageSenderName(msg, user, selectedRef.current, ar, usersRef.current)}` : 'Room message',
          {
            body: notificationBody(msg),
            tag: `room-${msg.roomId}-${msg.id}`,
          }
        );
      }
      if (!msg.roomId || !ar || msg.roomId !== ar.id) return;
      const normalized = normalizeMessage({
        ...msg,
        readAt: msg.readAt ?? null,
        attachment: msg.attachment ?? null,
      });
      setMessages((prev) => {
        if (prev.some((m) => m.id === normalized.id)) return prev;
        return [...prev, normalized];
      });
    });

    socket.on(
      'dm:receipt',
      (payload: { messageIds: string[]; readAt: string; readBy: string }) => {
        if (!user) return;
        const sel = selectedRef.current;
        if (!sel || payload.readBy !== sel.id) return;
        const idSet = new Set(payload.messageIds);
        setMessages((prev) =>
          prev.map((m) =>
            m.to &&
            idSet.has(m.id) &&
            m.from === user.id &&
            m.to === sel.id
              ? { ...m, readAt: payload.readAt }
              : m
          )
        );
      }
    );

    socket.on('room:typing', (payload: { roomId: string; fromUserId: string; typing: boolean }) => {
      const ar = activeRoomRef.current;
      if (!ar || payload.roomId !== ar.id || payload.fromUserId === user?.id) return;
      if (roomTypingClearRef.current) clearTimeout(roomTypingClearRef.current);
      setRoomTyping(payload.typing);
      if (payload.typing) {
        roomTypingClearRef.current = setTimeout(() => setRoomTyping(false), 2800);
      }
    });

    socket.on('dm:typing', (payload: { fromUserId: string; typing: boolean }) => {
      const sel = selectedRef.current;
      if (!sel || payload.fromUserId !== sel.id) return;
      if (peerTypingClearRef.current) clearTimeout(peerTypingClearRef.current);
      setPeerTyping(payload.typing);
      if (payload.typing) {
        peerTypingClearRef.current = setTimeout(() => setPeerTyping(false), 2800);
      }
    });

    return () => {
      if (peerTypingClearRef.current) clearTimeout(peerTypingClearRef.current);
      if (roomTypingClearRef.current) clearTimeout(roomTypingClearRef.current);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [user]);

  useEffect(() => {
    const sock = socketRef.current;
    if (!sock?.connected) return;

    if (activeRoom) {
      if (!draft.trim()) {
        sock.emit('room:typing', { roomId: activeRoom.id, typing: false });
        return;
      }
      sock.emit('room:typing', { roomId: activeRoom.id, typing: true });
      const stopRoom = setTimeout(() => {
        sock.emit('room:typing', { roomId: activeRoom.id, typing: false });
      }, 1200);
      return () => {
        clearTimeout(stopRoom);
        if (sock.connected) {
          sock.emit('room:typing', { roomId: activeRoom.id, typing: false });
        }
      };
    }

    const sel = selected;
    if (!sel?.id) return;

    if (!draft.trim()) {
      sock.emit('dm:typing', { toUserId: sel.id, typing: false });
      return;
    }

    sock.emit('dm:typing', { toUserId: sel.id, typing: true });
    const stopDm = setTimeout(() => {
      sock.emit('dm:typing', { toUserId: sel.id, typing: false });
    }, 1200);

    return () => {
      clearTimeout(stopDm);
      if (sock.connected) {
        sock.emit('dm:typing', { toUserId: sel.id, typing: false });
      }
    };
  }, [draft, selected, activeRoom]);

  const lastMessageId = messages.at(-1)?.id;

  const peerLastInboundId = useMemo(() => {
    if (!selected || !user || activeRoom) return undefined;
    const inbound = messages.filter((m) => m.from === selected.id);
    return inbound.at(-1)?.id;
  }, [messages, selected, user, activeRoom]);

  useEffect(() => {
    const sock = socketRef.current;
    if (!selected?.id || !user?.id || !sock?.connected || activeRoom) return;
    const peerId = selected.id;
    const t = window.setTimeout(() => {
      sock.emit('dm:read', { withUserId: peerId });
    }, 350);
    return () => window.clearTimeout(t);
  }, [selected?.id, peerLastInboundId, user?.id, activeRoom]);

  useEffect(() => {
    listBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lastMessageId, selected, activeRoom]);

  const title = useMemo(() => {
    if (activeRoom) return activeRoom.name;
    if (selected) return selected.username;
    return 'Select a chat';
  }, [activeRoom, selected]);

  const memberLine = useMemo(() => {
    if (!activeRoom) return null;
    return activeRoom.members.map((m) => m.username).join(', ');
  }, [activeRoom]);

  function senderLabel(fromId: string) {
    const m = activeRoom?.members.find((x) => x.id === fromId);
    return m?.username ?? 'Member';
  }

  function onMessagesScroll(e: UIEvent<HTMLDivElement>) {
    const el = e.currentTarget;
    if (el.scrollTop > 120 || loadingOlder || !hasMore || (!selected && !activeRoom)) return;
    void loadOlder();
  }

  function pickUser(u: ApiUser) {
    setActiveRoom(null);
    setSelected(u);
    setDraft('');
    setPeerTyping(false);
    setRoomTyping(false);
    setPendingAttachment(null);
    setUploadError(null);
    setSidebarTab('people');
  }

  function pickRoom(r: ApiRoom) {
    setSelected(null);
    setActiveRoom(r);
    setDraft('');
    setPeerTyping(false);
    setRoomTyping(false);
    setPendingAttachment(null);
    setUploadError(null);
    setSidebarTab('groups');
    socketRef.current?.emit('room:subscribe', { roomId: r.id });
  }

  function toggleGroupMember(id: string) {
    setNewGroupMemberIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submitNewGroup() {
    const ids = [...newGroupMemberIds];
    if (ids.length === 0 || !user) return;
    setCreatingGroup(true);
    setRoomsError(null);
    try {
      const room = await createRoom({ name: newGroupName.trim() || undefined, memberIds: ids });
      setRooms((prev) => [room, ...prev.filter((x) => x.id !== room.id)]);
      setShowNewGroup(false);
      setNewGroupName('');
      setNewGroupMemberIds(new Set());
      pickRoom(room);
    } catch (e) {
      setRoomsError(e instanceof Error ? e.message : 'Could not create group');
    } finally {
      setCreatingGroup(false);
    }
  }

  async function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const att = await uploadAttachment(file);
      setPendingAttachment(att);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  function onSend(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if ((!text && !pendingAttachment) || !user) return;
    const sock = socketRef.current;
    if (!sock?.connected) return;
    if (!selected && !activeRoom) return;
    setDraft('');
    const att = pendingAttachment;
    setPendingAttachment(null);
    if (activeRoom) {
      sock.emit(
        'room:send',
        { roomId: activeRoom.id, body: text, attachment: att ?? undefined },
        (ack: { ok?: boolean }) => {
          if (ack && !ack.ok) {
            setDraft(text);
            if (att) setPendingAttachment(att);
          }
        }
      );
      return;
    }
    if (selected) {
      sock.emit(
        'dm:send',
        { toUserId: selected.id, body: text, attachment: att ?? undefined },
        (ack: { ok?: boolean }) => {
          if (ack && !ack.ok) {
            setDraft(text);
            if (att) setPendingAttachment(att);
          }
        }
      );
    }
  }

  if (!user) return null;

  return (
    <div className="mesh-bg flex min-h-full flex-col md:flex-row">
      <aside className="glass-panel m-3 flex max-h-[40vh] shrink-0 flex-col rounded-3xl md:max-h-none md:w-80 md:shrink-0">
        <div className="border-b border-white/10 p-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-sky-200/80">
                PingIt
              </p>
              <p className="mt-1 font-medium text-white">{user.username}</p>
              <p className="text-xs text-slate-400">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-white/10"
            >
              Log out
            </button>
          </div>
          {listError && <p className="mt-3 text-xs text-amber-200">{listError}</p>}
          {socketError && <p className="mt-2 text-xs text-red-200">{socketError}</p>}
          {isNotificationSupported() && notificationPermission === 'default' && (
            <button
              type="button"
              onClick={enableNotifications}
              className="mt-3 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 transition hover:bg-white/10"
            >
              Enable browser notifications
            </button>
          )}
          {isNotificationSupported() && notificationPermission === 'denied' && (
            <p className="mt-3 text-xs text-amber-200">
              Browser notifications are blocked. Enable them in your browser settings.
            </p>
          )}
          {notificationPermission === 'unsupported' && (
            <p className="mt-3 text-xs text-slate-400">
              Browser notifications are not supported by this browser.
            </p>
          )}
        </div>
        <div className="flex shrink-0 border-b border-white/10 p-1">
          <button
            type="button"
            onClick={() => setSidebarTab('people')}
            className={
              sidebarTab === 'people'
                ? 'flex-1 rounded-xl bg-white/15 py-2 text-sm font-medium text-white'
                : 'flex-1 rounded-xl py-2 text-sm font-medium text-slate-400 transition hover:text-slate-200'
            }
          >
            People
          </button>
          <button
            type="button"
            onClick={() => setSidebarTab('groups')}
            className={
              sidebarTab === 'groups'
                ? 'flex-1 rounded-xl bg-white/15 py-2 text-sm font-medium text-white'
                : 'flex-1 rounded-xl py-2 text-sm font-medium text-slate-400 transition hover:text-slate-200'
            }
          >
            Groups
          </button>
        </div>
        {sidebarTab === 'people' && (
          <>
            <div className="border-b border-white/10 px-3 pb-2 pt-2">
              <label htmlFor="user-search" className="sr-only">
                Search people
              </label>
              <input
                id="user-search"
                className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                placeholder="Search by name or email…"
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                autoComplete="off"
              />
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              <ul className="space-y-1">
                {users.map((u) => {
                  const isOn = online.has(u.id);
                  const active = selected?.id === u.id && !activeRoom;
                  return (
                    <li key={u.id}>
                      <button
                        type="button"
                        onClick={() => pickUser(u)}
                        className={
                          active
                            ? 'flex w-full items-center gap-3 rounded-2xl border border-sky-400/35 bg-sky-500/15 px-3 py-3 text-left transition'
                            : 'flex w-full items-center gap-3 rounded-2xl border border-transparent px-3 py-3 text-left transition hover:border-white/10 hover:bg-white/5'
                        }
                      >
                        <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-400/40 to-indigo-500/40 text-sm font-semibold text-white">
                          {u.username.slice(0, 1).toUpperCase()}
                          <span
                            className={
                              isOn
                                ? 'absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-slate-900 bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]'
                                : 'absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-slate-900 bg-slate-600'
                            }
                            title={isOn ? 'Online' : 'Offline'}
                          />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-100">{u.username}</span>
                          <span className="block truncate text-xs text-slate-500">{u.email}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {users.length === 0 && !listError && (
                <p className="px-3 py-6 text-center text-sm text-slate-500">
                  No matches. Try another search.
                </p>
              )}
            </div>
          </>
        )}
        {sidebarTab === 'groups' && (
          <div className="flex flex-1 flex-col overflow-hidden p-3">
            <button
              type="button"
              onClick={() => {
                setNewGroupMemberIds(new Set());
                setNewGroupName('');
                setShowNewGroup(true);
              }}
              className="mb-3 w-full rounded-xl border border-sky-400/30 bg-sky-500/15 py-2.5 text-sm font-medium text-sky-100 transition hover:bg-sky-500/25"
            >
              + New group
            </button>
            {roomsError && <p className="mb-2 text-xs text-amber-200">{roomsError}</p>}
            <ul className="flex-1 space-y-1 overflow-y-auto">
              {rooms.map((r) => {
                const active = activeRoom?.id === r.id;
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => pickRoom(r)}
                      className={
                        active
                          ? 'w-full rounded-2xl border border-violet-400/35 bg-violet-500/15 px-3 py-3 text-left'
                          : 'w-full rounded-2xl border border-transparent px-3 py-3 text-left transition hover:border-white/10 hover:bg-white/5'
                      }
                    >
                      <span className="block font-medium text-slate-100">{r.name}</span>
                      <span className="text-xs text-slate-500">{r.members.length} members</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {rooms.length === 0 && !roomsError && (
              <p className="py-6 text-center text-sm text-slate-500">
                No groups yet. Create one and add teammates.
              </p>
            )}
          </div>
        )}
      </aside>

      {showNewGroup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-group-title"
        >
          <div className="glass-panel max-h-[90vh] w-full max-w-md overflow-hidden rounded-3xl p-6">
            <h3 id="new-group-title" className="text-lg font-semibold text-white">
              New group
            </h3>
            <p className="mt-1 text-sm text-slate-400">Pick people to collaborate with.</p>
            <input
              className="glass-input mt-4 w-full rounded-xl px-3 py-2 text-sm"
              placeholder="Group name (optional)"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
            />
            <div className="mt-4 max-h-56 overflow-y-auto rounded-xl border border-white/10 p-2">
              {groupPickUsers.map((u) => {
                const checked = newGroupMemberIds.has(u.id);
                return (
                  <label
                    key={u.id}
                    className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/5"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleGroupMember(u.id)}
                      className="rounded border-white/20 bg-slate-900"
                    />
                    <span className="text-sm text-slate-200">{u.username}</span>
                  </label>
                );
              })}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewGroup(false)}
                className="rounded-xl border border-white/15 px-4 py-2 text-sm text-slate-300 hover:bg-white/5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={creatingGroup || newGroupMemberIds.size === 0}
                onClick={() => void submitNewGroup()}
                className="rounded-xl bg-gradient-to-r from-violet-500 to-sky-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {creatingGroup ? 'Creating…' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="glass-panel m-3 flex min-h-[50vh] flex-1 flex-col rounded-3xl md:min-h-0">
        <header className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          {activeRoom && memberLine && (
            <p className="mt-1 line-clamp-2 text-xs text-slate-400" title={memberLine}>
              {memberLine}
            </p>
          )}
          {activeRoom && (
            <p className="mt-1 text-xs text-slate-400">
              Group collaboration
              {roomTyping && (
                <span className="ml-2 inline-flex items-center gap-1.5 text-sky-300" aria-live="polite">
                  <span className="sr-only">Someone is typing</span>
                  <span className="inline-flex items-end gap-0.5 pb-0.5" aria-hidden>
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-duration:0.9s] [animation-delay:-0.28s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-duration:0.9s] [animation-delay:-0.14s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-duration:0.9s]" />
                  </span>
                  <span className="font-normal text-slate-400">typing</span>
                </span>
              )}
            </p>
          )}
          {selected && !activeRoom && (
            <p className="text-xs text-slate-400">
              {online.has(selected.id) ? (
                <span className="text-emerald-300">Online</span>
              ) : (
                <span>Offline</span>
              )}
              {peerTyping && (
                <span
                  className="ml-2 inline-flex items-center gap-1.5 text-sky-300"
                  aria-live="polite"
                >
                  <span className="sr-only">Partner is typing</span>
                  <span className="inline-flex items-end gap-0.5 pb-0.5" aria-hidden>
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-duration:0.9s] [animation-delay:-0.28s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-duration:0.9s] [animation-delay:-0.14s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-duration:0.9s]" />
                  </span>
                  <span className="font-normal text-slate-400">typing</span>
                </span>
              )}
            </p>
          )}
        </header>

        <div className="flex flex-1 flex-col overflow-hidden">
          <div
            ref={messagesScrollRef}
            role="log"
            aria-relevant="additions"
            aria-label="Conversation messages"
            onScroll={onMessagesScroll}
            className="flex-1 space-y-3 overflow-y-auto px-4 py-4 md:px-6"
          >
            {(selected || activeRoom) && loadingOlder && (
              <p className="text-center text-xs text-slate-500">Loading older messages…</p>
            )}
            {!selected && !activeRoom && (
              <p className="text-center text-sm text-slate-500">
                Choose someone under People or open a Group to collaborate. Scroll up to load
                older messages.
              </p>
            )}
            {(selected || activeRoom) &&
              messages.map((m) => {
                const mine = m.from === user.id;
                return (
                  <div key={m.id} className={mine ? 'flex justify-end' : 'flex justify-start'}>
                    <div
                      className={
                        mine
                          ? 'max-w-[85%] rounded-2xl rounded-br-md border border-sky-400/25 bg-gradient-to-br from-sky-500/30 to-indigo-600/25 px-4 py-2 shadow-lg shadow-sky-950/20'
                          : 'max-w-[85%] rounded-2xl rounded-bl-md border border-white/10 bg-white/5 px-4 py-2'
                      }
                    >
                      {activeRoom && !mine && (
                        <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                          {senderLabel(m.from)}
                        </p>
                      )}
                      {m.attachment?.kind === 'image' && (
                        <a
                          href={fileUrl(m.attachment.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mb-2 block overflow-hidden rounded-lg"
                        >
                          <img
                            src={fileUrl(m.attachment.url)}
                            alt={m.attachment.name}
                            className="max-h-64 w-full max-w-sm object-cover"
                            loading="lazy"
                          />
                        </a>
                      )}
                      {m.attachment?.kind === 'file' && (
                        <a
                          href={fileUrl(m.attachment.url)}
                          download={m.attachment.name}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mb-2 flex items-center gap-2 rounded-lg border border-white/15 bg-slate-950/40 px-3 py-2 text-sm text-sky-200 transition hover:bg-slate-900/60"
                        >
                          <span className="text-lg" aria-hidden>
                            📎
                          </span>
                          <span className="min-w-0 flex-1 truncate font-medium">{m.attachment.name}</span>
                          <span className="shrink-0 text-xs text-slate-500">Download</span>
                        </a>
                      )}
                      {m.body.trim() ? (
                        <p className="whitespace-pre-wrap text-sm text-slate-100">{m.body}</p>
                      ) : null}
                      <p
                        className={`mt-1 flex flex-wrap items-center gap-x-1.5 text-[10px] ${mine ? 'justify-end' : 'justify-start'} text-slate-400`}
                      >
                        <span>{formatTime(m.createdAt)}</span>
                        {mine && !activeRoom && m.to && (
                          <span
                            className={m.readAt ? 'font-medium text-sky-300' : 'text-slate-500'}
                            title={m.readAt ? `Read ${m.readAt}` : 'Delivered'}
                          >
                            {m.readAt ? 'Read' : 'Sent'}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })}
            <div ref={listBottomRef} />
          </div>

          <form
            onSubmit={onSend}
            className="border-t border-white/10 p-4 md:flex md:flex-col md:gap-3 md:px-6 md:py-4"
          >
            {uploadError && (
              <p className="text-xs text-red-200 md:order-first">{uploadError}</p>
            )}
            {pendingAttachment && (
              <div className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/35 p-3 md:order-2">
                {pendingAttachment.kind === 'image' ? (
                  <img
                    src={fileUrl(pendingAttachment.url)}
                    alt=""
                    className="h-16 w-16 shrink-0 rounded-lg object-cover"
                  />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-slate-800 text-2xl">
                    📎
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-100">{pendingAttachment.name}</p>
                  <p className="text-xs text-slate-500">
                    {pendingAttachment.kind === 'image' ? 'Image' : 'File'} · ready to send
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingAttachment(null)}
                  className="shrink-0 rounded-lg border border-white/15 px-2 py-1 text-xs text-slate-300 hover:bg-white/5"
                >
                  Remove
                </button>
              </div>
            )}
            <div className="flex flex-col gap-3 md:order-3 md:flex-row md:items-end">
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept="image/jpeg,image/png,image/gif,image/webp,.pdf,.txt,.zip,.doc,.docx"
                onChange={onFileChange}
              />
              <button
                type="button"
                disabled={(!selected && !activeRoom) || uploading}
                onClick={() => fileInputRef.current?.click()}
                className="glass-input shrink-0 rounded-2xl px-4 py-3 text-sm text-slate-200 transition hover:border-sky-400/40 disabled:opacity-50 md:mb-0"
              >
                {uploading ? 'Uploading…' : 'Attach'}
              </button>
              <input
                className="glass-input mb-0 w-full rounded-2xl px-4 py-3 text-sm md:flex-1"
                placeholder={
                  selected || activeRoom ? 'Message or caption…' : 'Select a chat first'
                }
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                disabled={!selected && !activeRoom}
              />
              <button
                type="submit"
                disabled={
                  (!selected && !activeRoom) ||
                  uploading ||
                  (!draft.trim() && !pendingAttachment)
                }
                className="w-full shrink-0 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-sky-900/30 transition hover:brightness-110 disabled:opacity-50 md:w-auto"
              >
                Send
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
