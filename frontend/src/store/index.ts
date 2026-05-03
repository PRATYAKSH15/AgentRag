import { create } from "zustand";
import { persist } from "zustand/middleware";
import { User, Document, Conversation, Message, Citation, AgentStep } from "@/types";
import { clearTokens, setTokens } from "@/lib/api";

// ─── Auth Store ───────────────────────────────────────────────────────────────

interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  setUser: (user: User | null) => void;
  login: (user: User, accessToken: string, refreshToken: string) => void;
  logout: () => void;
  setLoading: (v: boolean) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      isAuthenticated: false,
      isLoading: false,

      setUser: (user) => set({ user, isAuthenticated: !!user }),

      login: (user, accessToken, refreshToken) => {
        setTokens(accessToken, refreshToken);
        set({ user, isAuthenticated: true });
      },

      logout: () => {
        clearTokens();
        set({ user: null, isAuthenticated: false });
      },

      setLoading: (v) => set({ isLoading: v }),
    }),
    {
      name: "auth-store",
      partialize: (state) => ({ user: state.user, isAuthenticated: state.isAuthenticated }),
    }
  )
);

// ─── Document Store ───────────────────────────────────────────────────────────

interface DocumentState {
  documents: Document[];
  selectedDocIds: string[];
  isUploading: boolean;
  isLoading: boolean;
  setDocuments: (docs: Document[]) => void;
  addDocument: (doc: Document) => void;
  updateDocument: (id: string, updates: Partial<Document>) => void;
  removeDocument: (id: string) => void;
  toggleDocSelection: (id: string) => void;
  clearSelection: () => void;
  setUploading: (v: boolean) => void;
  setLoading: (v: boolean) => void;
}

export const useDocumentStore = create<DocumentState>()((set, get) => ({
  documents: [],
  selectedDocIds: [],
  isUploading: false,
  isLoading: false,

  setDocuments: (docs) => set({ documents: docs }),

  addDocument: (doc) =>
    set((s) => ({ documents: [doc, ...s.documents] })),

  updateDocument: (id, updates) =>
    set((s) => ({
      documents: s.documents.map((d) => (d.id === id ? { ...d, ...updates } : d)),
    })),

  removeDocument: (id) =>
    set((s) => ({
      documents: s.documents.filter((d) => d.id !== id),
      selectedDocIds: s.selectedDocIds.filter((sid) => sid !== id),
    })),

  toggleDocSelection: (id) =>
    set((s) => ({
      selectedDocIds: s.selectedDocIds.includes(id)
        ? s.selectedDocIds.filter((sid) => sid !== id)
        : [...s.selectedDocIds, id],
    })),

  clearSelection: () => set({ selectedDocIds: [] }),

  setUploading: (v) => set({ isUploading: v }),
  setLoading: (v) => set({ isLoading: v }),
}));

// ─── Chat Store ───────────────────────────────────────────────────────────────

interface StreamMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
  agent_trace?: AgentStep[];
  isStreaming?: boolean;
  created_at: string;
}

interface ChatState {
  conversations: Conversation[];
  activeConversationId: string | null;
  messages: StreamMessage[];
  streamSteps: AgentStep[];
  streamCitations: Citation[];
  isStreaming: boolean;
  streamError: string | null;
  setConversations: (convs: Conversation[]) => void;
  addConversation: (conv: Conversation) => void;
  removeConversation: (id: string) => void;
  setActiveConversation: (id: string | null) => void;
  setMessages: (msgs: StreamMessage[]) => void;
  addMessage: (msg: StreamMessage) => void;
  updateLastMessage: (updates: Partial<StreamMessage>) => void;
  appendToLastMessage: (content: string) => void;
  startStream: () => void;
  addStep: (step: AgentStep) => void;
  addCitation: (citation: Citation) => void;
  endStream: () => void;
  setStreamError: (err: string | null) => void;
  clearChat: () => void;
}

export const useChatStore = create<ChatState>()((set, get) => ({
  conversations: [],
  activeConversationId: null,
  messages: [],
  streamSteps: [],
  streamCitations: [],
  isStreaming: false,
  streamError: null,

  setConversations: (convs) => set({ conversations: convs }),

  addConversation: (conv) =>
    set((s) => ({ conversations: [conv, ...s.conversations] })),

  removeConversation: (id) =>
    set((s) => ({
      conversations: s.conversations.filter((c) => c.id !== id),
      activeConversationId: s.activeConversationId === id ? null : s.activeConversationId,
    })),

  setActiveConversation: (id) => set({ activeConversationId: id }),

  setMessages: (msgs) => set({ messages: msgs }),

  addMessage: (msg) => set((s) => ({ messages: [...s.messages, msg] })),

  updateLastMessage: (updates) =>
    set((s) => {
      const msgs = [...s.messages];
      if (msgs.length > 0) msgs[msgs.length - 1] = { ...msgs[msgs.length - 1], ...updates };
      return { messages: msgs };
    }),

  appendToLastMessage: (content) =>
    set((s) => {
      const msgs = [...s.messages];
      if (msgs.length > 0) {
        msgs[msgs.length - 1] = {
          ...msgs[msgs.length - 1],
          content: msgs[msgs.length - 1].content + content,
        };
      }
      return { messages: msgs };
    }),

  startStream: () =>
    set({ isStreaming: true, streamSteps: [], streamCitations: [], streamError: null }),

  addStep: (step) =>
    set((s) => ({ streamSteps: [...s.streamSteps, step] })),

  addCitation: (citation) =>
    set((s) => ({ streamCitations: [...s.streamCitations, citation] })),

  endStream: () => set({ isStreaming: false }),

  setStreamError: (err) => set({ streamError: err, isStreaming: false }),

  clearChat: () =>
    set({
      messages: [],
      streamSteps: [],
      streamCitations: [],
      isStreaming: false,
      streamError: null,
    }),
}));
