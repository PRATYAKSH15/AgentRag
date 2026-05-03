"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import toast from "react-hot-toast";
import { useAuthStore, useChatStore, useDocumentStore } from "@/store";
import { chatAPI, streamChat } from "@/lib/api";
import { AgentStep, Citation, Message } from "@/types";
import {
  Send,
  ChevronDown,
  ChevronUp,
  FileText,
  Cpu,
  Search,
  PenLine,
  BarChart3,
  X,
  CheckSquare,
  Square,
} from "lucide-react";

// ─── Agent label config ───────────────────────────────────────────────────────

const AGENT_CONFIG: Record<string, { label: string; color: string; Icon: React.ComponentType<{ size?: number }> }> = {
  planner:   { label: "Planner",   color: "#a78bfa", Icon: BarChart3 },
  retriever: { label: "Retriever", color: "#34d399", Icon: Search    },
  analyst:   { label: "Analyst",   color: "#fbbf24", Icon: Cpu       },
  writer:    { label: "Writer",    color: "#60a5fa", Icon: PenLine   },
};

// ─── Sub-components ───────────────────────────────────────────────────────────

function AgentTrace({ steps }: { steps: AgentStep[] }) {
  const [open, setOpen] = useState(false);
  if (!steps.length) return null;
  return (
    <div className="mt-3 rounded-lg overflow-hidden" style={{ border: "1px solid var(--border)" }}>
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium"
        style={{ background: "var(--card)", color: "var(--text-secondary)" }}
      >
        <span className="flex items-center gap-1.5">
          <Cpu size={12} />
          Agent Trace ({steps.length} steps)
        </span>
        {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
      </button>
      {open && (
        <div className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
          {steps.map((step, i) => {
            const cfg = AGENT_CONFIG[step.agent] || { label: step.agent, color: "#999", Icon: Cpu };
            return (
              <div key={i} className="flex items-start gap-2.5 px-3 py-2.5" style={{ background: "var(--background)" }}>
                <cfg.Icon size={13} style={{ color: cfg.color, marginTop: 2, flexShrink: 0 }} />
                <div className="flex-1 min-w-0">
                  <span className="text-xs font-semibold" style={{ color: cfg.color }}>
                    {cfg.label}
                  </span>
                  <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    {step.summary}
                  </p>
                </div>
                {step.duration_ms != null && (
                  <span className="text-xs flex-shrink-0" style={{ color: "var(--text-muted)" }}>
                    {step.duration_ms}ms
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CitationBadge({ citation, index }: { citation: Citation; index: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative inline-block">
      <button
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium mr-1.5 mb-1.5 transition-all"
        style={{
          background: "var(--brand-dim)",
          color: "var(--brand)",
          border: "1px solid rgba(92,124,250,0.3)",
        }}
      >
        <FileText size={10} />
        {citation.document_name.split(".")[0].slice(0, 20)}
        {citation.page_number ? ` p.${citation.page_number}` : ""}
      </button>
      {open && (
        <div
          className="absolute bottom-full left-0 mb-2 w-72 rounded-lg p-3 shadow-2xl z-10 animate-fade-in"
          style={{ background: "var(--card)", border: "1px solid var(--border)" }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
              {citation.document_name}
              {citation.page_number ? ` — page ${citation.page_number}` : ""}
            </span>
            <button onClick={() => setOpen(false)}>
              <X size={12} style={{ color: "var(--text-muted)" }} />
            </button>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            {citation.content_preview}
          </p>
          <div className="mt-2 flex items-center gap-1">
            <span className="text-xs" style={{ color: "var(--text-muted)" }}>
              Relevance: {(citation.relevance_score * 100).toFixed(0)}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function MessageBubble({
  message,
  streamSteps,
  streamCitations,
  isStreaming,
}: {
  message: { id: string; role: string; content: string; citations?: Citation[]; agent_trace?: AgentStep[]; isStreaming?: boolean };
  streamSteps?: AgentStep[];
  streamCitations?: Citation[];
  isStreaming?: boolean;
}) {
  const isUser = message.role === "user";
  const citations = message.citations || (message.isStreaming ? streamCitations : []) || [];
  const steps = message.agent_trace || (message.isStreaming ? streamSteps : []) || [];

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"} mb-6 animate-slide-up`}>
      {!isUser && (
        <div
          className="w-7 h-7 rounded-full flex items-center justify-center mr-2.5 mt-0.5 flex-shrink-0"
          style={{ background: "var(--brand-dim)", border: "1px solid var(--brand)" }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none">
            <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"
              stroke="var(--brand)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      )}

      <div className={`max-w-[78%] ${isUser ? "text-right" : ""}`}>
        <div
          className="inline-block rounded-2xl px-4 py-3 text-left"
          style={
            isUser
              ? { background: "var(--brand)", color: "#fff", borderRadius: "18px 18px 4px 18px" }
              : { background: "var(--card)", border: "1px solid var(--border)", borderRadius: "4px 18px 18px 18px" }
          }
        >
          {isUser ? (
            <p className="text-sm leading-relaxed">{message.content}</p>
          ) : (
            <div className="prose-dark">
              {message.content ? (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
              ) : message.isStreaming && isStreaming ? (
                <div className="typing-dots"><span /><span /><span /></div>
              ) : null}
            </div>
          )}
        </div>

        {/* Citations */}
        {citations.length > 0 && (
          <div className="mt-2 flex flex-wrap">
            {citations.map((c, i) => (
              <CitationBadge key={c.chunk_id} citation={c} index={i} />
            ))}
          </div>
        )}

        {/* Agent trace */}
        {steps.length > 0 && !isUser && (
          <AgentTrace steps={steps} />
        )}
      </div>
    </div>
  );
}

// ─── Doc selector ─────────────────────────────────────────────────────────────

function DocSelector({ onClose }: { onClose: () => void }) {
  const { documents, selectedDocIds, toggleDocSelection, clearSelection } = useDocumentStore();
  const ready = documents.filter((d) => d.status === "ready");

  return (
    <div
      className="absolute bottom-full left-0 mb-2 w-72 rounded-xl overflow-hidden shadow-2xl z-20 animate-slide-up"
      style={{ background: "var(--card)", border: "1px solid var(--border)" }}
    >
      <div className="flex items-center justify-between px-3 py-2.5 border-b" style={{ borderColor: "var(--border)" }}>
        <span className="text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
          Filter by Documents
        </span>
        <div className="flex items-center gap-2">
          {selectedDocIds.length > 0 && (
            <button onClick={clearSelection} className="text-xs" style={{ color: "var(--text-muted)" }}>
              Clear
            </button>
          )}
          <button onClick={onClose}><X size={13} style={{ color: "var(--text-muted)" }} /></button>
        </div>
      </div>
      <div className="max-h-48 overflow-y-auto p-1.5">
        {ready.length === 0 && (
          <p className="text-xs text-center py-4" style={{ color: "var(--text-muted)" }}>
            No ready documents
          </p>
        )}
        {ready.map((doc) => {
          const selected = selectedDocIds.includes(doc.id);
          return (
            <button
              key={doc.id}
              onClick={() => toggleDocSelection(doc.id)}
              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-all"
              style={{
                background: selected ? "var(--brand-dim)" : "transparent",
              }}
              onMouseEnter={(e) => {
                if (!selected) (e.currentTarget as HTMLButtonElement).style.background = "var(--card-hover)";
              }}
              onMouseLeave={(e) => {
                if (!selected) (e.currentTarget as HTMLButtonElement).style.background = "transparent";
              }}
            >
              {selected ? (
                <CheckSquare size={13} style={{ color: "var(--brand)", flexShrink: 0 }} />
              ) : (
                <Square size={13} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
              )}
              <span className="text-xs truncate" style={{ color: selected ? "var(--brand)" : "var(--text-secondary)" }}>
                {doc.original_filename}
              </span>
              <span className="text-xs ml-auto flex-shrink-0" style={{ color: "var(--text-muted)" }}>
                {doc.chunk_count}c
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main chat page ───────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { user } = useAuthStore();
  const {
    messages, addMessage, updateLastMessage, appendToLastMessage,
    isStreaming, startStream, endStream, setStreamError,
    addStep, addCitation, streamSteps, streamCitations,
    activeConversationId, setActiveConversation,
    setMessages, clearChat, addConversation, conversations,
  } = useChatStore();
  const { selectedDocIds } = useDocumentStore();

  const [query, setQuery] = useState("");
  const [showDocPicker, setShowDocPicker] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Load conversation messages when activeConversationId changes
  useEffect(() => {
    if (!activeConversationId) {
      clearChat();
      return;
    }
    loadConversationMessages(activeConversationId);
  }, [activeConversationId]);

  const loadConversationMessages = async (id: string) => {
    setLoadingConv(true);
    try {
      const res = await chatAPI.getConversation(id);
      setMessages(
        res.data.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          citations: m.citations ?? undefined,
          agent_trace: m.agent_trace ?? undefined,
          created_at: m.created_at,
        }))
      );
    } catch {
      toast.error("Failed to load conversation");
    } finally {
      setLoadingConv(false);
    }
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  const handleSend = async () => {
    const trimmed = query.trim();
    if (!trimmed || isStreaming) return;
    setQuery("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    // Add user message
    const userMsgId = `user-${Date.now()}`;
    addMessage({ id: userMsgId, role: "user", content: trimmed, created_at: new Date().toISOString() });

    // Add placeholder assistant message
    const assistantMsgId = `assistant-${Date.now()}`;
    addMessage({ id: assistantMsgId, role: "assistant", content: "", isStreaming: true, created_at: new Date().toISOString() });

    startStream();

    let convId = activeConversationId || undefined;

    await streamChat(
      trimmed,
      {
        onStart: (id) => {
          convId = id;
          setActiveConversation(id);
          // Add to conversations list if new
          if (!conversations.find((c) => c.id === id)) {
            addConversation({ id, title: trimmed.slice(0, 80), created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
          }
        },
        onStep: (step) => addStep(step),
        onCitation: (citation) => addCitation(citation),
        onAnswer: (content) => {
          updateLastMessage({ content, isStreaming: false });
        },
        onDone: () => {
          // Read fresh Zustand state to avoid stale closure
          const { streamCitations: citations, streamSteps: steps } = useChatStore.getState();
          updateLastMessage({
            citations: [...citations],
            agent_trace: [...steps],
            isStreaming: false,
          });
          endStream();
        },
        onError: (msg) => {
          updateLastMessage({ content: `Error: ${msg}`, isStreaming: false });
          setStreamError(msg);
          toast.error(msg);
        },
      },
      convId,
      selectedDocIds.length > 0 ? selectedDocIds : undefined
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setQuery(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px";
  };

  const isEmpty = messages.length === 0 && !loadingConv;

  return (
    <div className="flex flex-col h-full" style={{ background: "var(--background)" }}>
      {/* Header */}
      <div
        className="flex items-center justify-between px-6 py-3.5 border-b"
        style={{ borderColor: "var(--border)" }}
      >
        <div>
          <h1 className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
            {activeConversationId
              ? conversations.find((c) => c.id === activeConversationId)?.title || "Chat"
              : "New Chat"}
          </h1>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
            Multi-agent RAG with Gemini 2.0 Flash
          </p>
        </div>
        {selectedDocIds.length > 0 && (
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs"
            style={{ background: "var(--brand-dim)", color: "var(--brand)", border: "1px solid rgba(92,124,250,0.3)" }}
          >
            <FileText size={11} />
            {selectedDocIds.length} doc{selectedDocIds.length !== 1 ? "s" : ""} selected
          </div>
        )}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        {loadingConv ? (
          <div className="flex justify-center py-8">
            <div className="typing-dots"><span /><span /><span /></div>
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center justify-center h-full text-center max-w-md mx-auto">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4"
              style={{ background: "var(--brand-dim)", border: "1px solid var(--brand)" }}
            >
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"
                  stroke="var(--brand)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <h2 className="text-xl font-bold mb-2" style={{ color: "var(--text-primary)" }}>
              Ask about your documents
            </h2>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Upload documents and let the AI research agent analyze them with semantic search and multi-agent reasoning.
            </p>
            <div className="mt-6 grid grid-cols-1 gap-2 w-full">
              {[
                "Summarize the key findings in my documents",
                "What are the main risks mentioned?",
                "Compare the approaches discussed",
              ].map((s) => (
                <button
                  key={s}
                  onClick={() => setQuery(s)}
                  className="text-left px-3 py-2.5 rounded-xl text-sm transition-all"
                  style={{
                    background: "var(--card)",
                    border: "1px solid var(--border)",
                    color: "var(--text-secondary)",
                  }}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--brand)";
                    (e.currentTarget as HTMLButtonElement).style.color = "var(--text-primary)";
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLButtonElement).style.borderColor = "var(--border)";
                    (e.currentTarget as HTMLButtonElement).style.color = "var(--text-secondary)";
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg) => (
              <MessageBubble
                key={msg.id}
                message={msg}
                streamSteps={streamSteps}
                streamCitations={streamCitations}
                isStreaming={isStreaming}
              />
            ))}
          </>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="px-4 pb-4 pt-2">
        <div
          className="relative rounded-2xl overflow-visible"
          style={{ background: "var(--card)", border: "1px solid var(--border)" }}
        >
          {showDocPicker && <DocSelector onClose={() => setShowDocPicker(false)} />}

          <textarea
            ref={textareaRef}
            value={query}
            onChange={handleTextareaInput}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question about your documents…"
            disabled={isStreaming}
            rows={1}
            className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-sm outline-none"
            style={{
              color: "var(--text-primary)",
              minHeight: "52px",
              maxHeight: "160px",
            }}
          />

          <div className="flex items-center justify-between px-3 pb-2.5">
            <button
              onClick={() => setShowDocPicker(!showDocPicker)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs transition-all"
              style={{
                background: selectedDocIds.length > 0 ? "var(--brand-dim)" : "transparent",
                color: selectedDocIds.length > 0 ? "var(--brand)" : "var(--text-muted)",
                border: selectedDocIds.length > 0 ? "1px solid rgba(92,124,250,0.3)" : "1px solid transparent",
              }}
            >
              <FileText size={12} />
              {selectedDocIds.length > 0 ? `${selectedDocIds.length} selected` : "Select docs"}
            </button>

            <div className="flex items-center gap-2">
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                Enter to send · Shift+Enter for newline
              </span>
              <button
                onClick={handleSend}
                disabled={isStreaming || !query.trim()}
                className="flex items-center justify-center w-8 h-8 rounded-xl transition-all"
                style={{
                  background: isStreaming || !query.trim() ? "var(--border)" : "var(--brand)",
                  color: isStreaming || !query.trim() ? "var(--text-muted)" : "#fff",
                  cursor: isStreaming || !query.trim() ? "not-allowed" : "pointer",
                }}
              >
                <Send size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
