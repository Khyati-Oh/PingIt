export function getApiBase() {
  return import.meta.env.VITE_API_URL ?? '';
}

const API_BASE = getApiBase();

export type ApiUser = { id: string; username: string; email: string };

export type ApiRoom = {
  id: string;
  name: string;
  members: ApiUser[];
  createdBy: string;
};

export function getToken(): string | null {
  return localStorage.getItem('pingit_token');
}

export function setToken(token: string) {
  localStorage.setItem('pingit_token', token);
}

export function clearToken() {
  localStorage.removeItem('pingit_token');
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const auth = token ?? getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      ...headers,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : 'Request failed';
    throw new Error(msg);
  }
  return data as T;
}

export async function register(body: {
  username: string;
  email: string;
  password: string;
}): Promise<{ token: string; user: ApiUser }> {
  return request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(body),
    token: null,
  });
}

export async function login(body: {
  email: string;
  password: string;
}): Promise<{ token: string; user: ApiUser }> {
  return request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(body),
    token: null,
  });
}

export async function fetchMe(): Promise<ApiUser> {
  return request('/api/auth/me');
}

export async function fetchUsers(search?: string): Promise<ApiUser[]> {
  const qs = search ? `?q=${encodeURIComponent(search)}` : '';
  return request(`/api/users${qs}`);
}

export async function fetchRooms(): Promise<ApiRoom[]> {
  return request('/api/rooms');
}

export async function createRoom(body: {
  name?: string;
  memberIds: string[];
}): Promise<ApiRoom> {
  return request('/api/rooms', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export type ApiAttachment = {
  url: string;
  mime: string;
  name: string;
  kind: 'image' | 'file';
};

export type ApiMessage = {
  id: string;
  from: string;
  to: string | null;
  roomId?: string | null;
  body: string;
  createdAt: string;
  readAt: string | null;
  attachment?: ApiAttachment | null;
};

export type MessagesPage = {
  messages: ApiMessage[];
  hasMore: boolean;
};

export async function fetchMessages(
  otherUserId: string,
  params?: { before?: string; limit?: number }
): Promise<MessagesPage> {
  const sp = new URLSearchParams();
  if (params?.before) sp.set('before', params.before);
  if (params?.limit != null) sp.set('limit', String(params.limit));
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  return request(`/api/messages/${otherUserId}${qs}`);
}

export async function fetchRoomMessages(
  roomId: string,
  params?: { before?: string; limit?: number }
): Promise<MessagesPage> {
  const sp = new URLSearchParams();
  if (params?.before) sp.set('before', params.before);
  if (params?.limit != null) sp.set('limit', String(params.limit));
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  return request(`/api/rooms/${roomId}/messages${qs}`);
}

export function getSocketUrl() {
  return API_BASE;
}

export async function uploadAttachment(file: File): Promise<ApiAttachment> {
  const auth = getToken();
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`${API_BASE}/api/upload`, {
    method: 'POST',
    headers: auth ? { Authorization: `Bearer ${auth}` } : {},
    body: fd,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : 'Upload failed';
    throw new Error(msg);
  }
  return data as ApiAttachment;
}
