import axios, { AxiosInstance, AxiosError } from "axios";
import { AuthTokens, User, Document, Conversation, ConversationDetail, ChatResponse, SearchResult, AgentStep, Citation } from "@/types";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
const API_PREFIX = "/api/v1";

// ─── Axios instance ───────────────────────────────────────────────────────────

const api: AxiosInstance = axios.create({
  baseURL: `${BASE_URL}${API_PREFIX}`,
  headers: { "Content-Type": "application/json" },
  timeout: 30000,
});

// Attach Bearer token to every request
api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Auto-refresh on 401
let isRefreshing = false;
let failedQueue: { resolve: (v: string) => void; reject: (e: unknown) => void }[] = [];

const processQueue = (error: unknown, token: string | null) => {
  failedQueue.forEach((p) => (error ? p.reject(error) : p.resolve(token!)));
  failedQueue = [];
};

api.interceptors.response.use(
  (res) => res,
  async (error: AxiosError) => {
    const originalRequest = error.config as typeof error.config & { _retry?: boolean };

    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise<string>((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers!.Authorization = `Bearer ${token}`;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const refreshToken = getRefreshToken();
      if (!refreshToken) {
        clearTokens();
        window.location.href = "/auth";
        return Promise.reject(error);
      }

      try {
        const { data } = await axios.post<AuthTokens>(
          `${BASE_URL}${API_PREFIX}/auth/refresh`,
          { refresh_token: refreshToken }
        );
        setTokens(data.access_token, data.refresh_token);
        processQueue(null, data.access_token);
        originalRequest.headers!.Authorization = `Bearer ${data.access_token}`;
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        clearTokens();
        window.location.href = "/auth";
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// ─── Token helpers ────────────────────────────────────────────────────────────

export const getAccessToken = () =>
  typeof window !== "undefined" ? localStorage.getItem("access_token") : null;

export const getRefreshToken = () =>
  typeof window !== "undefined" ? localStorage.getItem("refresh_token") : null;

export const setTokens = (access: string, refresh: string) => {
  localStorage.setItem("access_token", access);
  localStorage.setItem("refresh_token", refresh);
};

export const clearTokens = () => {
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
};

// ─── Auth API ─────────────────────────────────────────────────────────────────

export const authAPI = {
  signup: (email: string, full_name: string, password: string) =>
    api.post<AuthTokens>("/auth/signup", { email, full_name, password }),

  login: (email: string, password: string) =>
    api.post<AuthTokens>("/auth/login", { email, password }),

  me: () => api.get<User>("/auth/me"),

  updateMe: (full_name: string) => api.patch<User>("/auth/me", { full_name }),
};

// ─── Documents API ────────────────────────────────────────────────────────────

export const documentsAPI = {
  upload: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.post<Document>("/documents/upload", form, {
      headers: { "Content-Type": "multipart/form-data" },
    });
  },

  list: () => api.get<{ documents: Document[]; total: number }>("/documents"),

  get: (id: string) => api.get<Document>(`/documents/${id}`),

  delete: (id: string) => api.delete(`/documents/${id}`),
};

// ─── Chat API ─────────────────────────────────────────────────────────────────

export const chatAPI = {
  chat: (query: string, conversation_id?: string, document_ids?: string[]) =>
    api.post<ChatResponse>("/chat", { query, conversation_id, document_ids }),

  listConversations: () => api.get<Conversation[]>("/chat/conversations"),

  getConversation: (id: string) =>
    api.get<ConversationDetail>(`/chat/conversations/${id}`),

  deleteConversation: (id: string) =>
    api.delete(`/chat/conversations/${id}`),
};

// ─── Search API ───────────────────────────────────────────────────────────────

export const searchAPI = {
  search: (query: string, document_ids?: string[], top_k = 10) =>
    api.post<{ results: SearchResult[]; total: number; query: string }>("/search", {
      query,
      document_ids,
      top_k,
    }),
};

// ─── SSE Streaming ───────────────────────────────────────────────────────────

export interface StreamCallbacks {
  onStart?: (conversationId: string) => void;
  onStep?: (step: AgentStep) => void;
  onCitation?: (citation: Citation) => void;
  onAnswer?: (content: string) => void;
  onDone?: (data: { conversation_id?: string; citations_count?: number }) => void;
  onError?: (message: string) => void;
}

export async function streamChat(
  query: string,
  callbacks: StreamCallbacks,
  conversationId?: string,
  documentIds?: string[]
): Promise<void> {
  const token = getAccessToken();
  const body = JSON.stringify({
    query,
    conversation_id: conversationId,
    document_ids: documentIds,
  });

  const response = await fetch(`${BASE_URL}${API_PREFIX}/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body,
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ detail: "Stream request failed" }));
    callbacks.onError?.(err.detail || "Stream failed");
    return;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    callbacks.onError?.("No response body");
    return;
  }

  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";

      for (const part of parts) {
        if (!part.trim()) continue;

        const lines = part.trim().split("\n");
        let eventType = "";
        let dataStr = "";

        for (const line of lines) {
          if (line.startsWith("event: ")) eventType = line.slice(7);
          else if (line.startsWith("data: ")) dataStr = line.slice(6);
        }

        if (!eventType || !dataStr) continue;

        try {
          const data = JSON.parse(dataStr);
          switch (eventType) {
            case "start":
              callbacks.onStart?.(data.conversation_id);
              break;
            case "agent_step":
              callbacks.onStep?.(data as AgentStep);
              break;
            case "citation":
              callbacks.onCitation?.(data as Citation);
              break;
            case "answer":
              callbacks.onAnswer?.(data.content);
              break;
            case "done":
              callbacks.onDone?.(data);
              break;
            case "error":
              callbacks.onError?.(data.message);
              break;
          }
        } catch {
          // Skip malformed events
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export default api;
