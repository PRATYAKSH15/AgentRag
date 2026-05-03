"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import toast from "react-hot-toast";
import { useAuthStore, useChatStore, useDocumentStore } from "@/store";
import { chatAPI, documentsAPI } from "@/lib/api";
import { Conversation } from "@/types";
import {
  MessageSquare,
  FileText,
  Plus,
  Trash2,
  LogOut,
  User,
  ChevronRight,
} from "lucide-react";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, logout, isAuthenticated } = useAuthStore();
  const { conversations, setConversations, removeConversation, setActiveConversation, activeConversationId, clearChat } = useChatStore();
  const { setDocuments } = useDocumentStore();
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      router.replace("/auth");
      return;
    }
    loadConversations();
    loadDocuments();
  }, [isAuthenticated]);

  const loadConversations = async () => {
    try {
      const res = await chatAPI.listConversations();
      setConversations(res.data);
    } catch {
      // Silently fail
    }
  };

  const loadDocuments = async () => {
    try {
      const res = await documentsAPI.list();
      setDocuments(res.data.documents);
    } catch {
      // Silently fail
    }
  };

  const handleNewChat = () => {
    clearChat();
    setActiveConversation(null);
    router.push("/dashboard");
  };

  const handleSelectConversation = (conv: Conversation) => {
    setActiveConversation(conv.id);
    router.push("/dashboard");
  };

  const handleDeleteConversation = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await chatAPI.deleteConversation(id);
      removeConversation(id);
      if (activeConversationId === id) {
        clearChat();
        setActiveConversation(null);
      }
      toast.success("Conversation deleted");
    } catch {
      toast.error("Failed to delete");
    } finally {
      setDeletingId(null);
    }
  };

  const handleLogout = () => {
    logout();
    router.push("/auth");
    toast.success("Signed out");
  };

  if (!isAuthenticated) return null;

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: "var(--background)" }}>
      {/* Sidebar */}
      <aside
        className="w-64 flex flex-col h-full border-r"
        style={{ background: "var(--card)", borderColor: "var(--border)", flexShrink: 0 }}
      >
        {/* Logo */}
        <div className="flex items-center gap-2.5 px-4 py-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div
            className="flex items-center justify-center w-8 h-8 rounded-lg"
            style={{ background: "var(--brand-dim)", border: "1px solid var(--brand)" }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"
                stroke="var(--brand)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <span className="font-bold text-sm" style={{ color: "var(--text-primary)" }}>AgentRAG</span>
        </div>

        {/* New Chat */}
        <div className="p-3">
          <button
            onClick={handleNewChat}
            className="w-full flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-all"
            style={{
              background: "var(--brand-dim)",
              color: "var(--brand)",
              border: "1px solid rgba(92, 124, 250, 0.3)",
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = "rgba(92,124,250,0.2)";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLButtonElement).style.background = "var(--brand-dim)";
            }}
          >
            <Plus size={15} />
            New Chat
          </button>
        </div>

        {/* Nav */}
        <nav className="px-3 pb-2">
          <Link
            href="/dashboard/documents"
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-all"
            style={{
              color: pathname === "/dashboard/documents" ? "var(--text-primary)" : "var(--text-secondary)",
              background: pathname === "/dashboard/documents" ? "var(--card-hover)" : "transparent",
            }}
          >
            <FileText size={15} />
            Documents
          </Link>
        </nav>

        <div className="mx-3 border-t mb-2" style={{ borderColor: "var(--border)" }} />

        {/* Conversations */}
        <div className="flex-1 overflow-y-auto px-3 space-y-0.5">
          <p className="text-xs font-medium px-2 py-1.5" style={{ color: "var(--text-muted)" }}>
            Recent Chats
          </p>
          {conversations.length === 0 && (
            <p className="text-xs px-2 py-1" style={{ color: "var(--text-muted)" }}>
              No conversations yet
            </p>
          )}
          {conversations.map((conv) => (
            <div
              key={conv.id}
              onClick={() => handleSelectConversation(conv)}
              className="group flex items-center gap-1 rounded-lg px-2 py-2 cursor-pointer transition-all"
              style={{
                background: activeConversationId === conv.id ? "var(--brand-dim)" : "transparent",
                border: activeConversationId === conv.id ? "1px solid rgba(92,124,250,0.2)" : "1px solid transparent",
              }}
              onMouseEnter={(e) => {
                if (activeConversationId !== conv.id)
                  (e.currentTarget as HTMLDivElement).style.background = "var(--card-hover)";
              }}
              onMouseLeave={(e) => {
                if (activeConversationId !== conv.id)
                  (e.currentTarget as HTMLDivElement).style.background = "transparent";
              }}
            >
              <MessageSquare size={13} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
              <span
                className="flex-1 text-xs truncate"
                style={{ color: activeConversationId === conv.id ? "var(--brand)" : "var(--text-secondary)" }}
              >
                {conv.title}
              </span>
              <button
                onClick={(e) => handleDeleteConversation(e, conv.id)}
                disabled={deletingId === conv.id}
                className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded"
                style={{ color: "var(--text-muted)" }}
                onMouseEnter={(e) => ((e.currentTarget as HTMLButtonElement).style.color = "var(--error)")}
                onMouseLeave={(e) => ((e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)")}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>

        {/* User footer */}
        <div className="border-t p-3" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center gap-2.5">
            <div
              className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
              style={{ background: "var(--brand-dim)", color: "var(--brand)", border: "1px solid var(--brand)" }}
            >
              {user?.full_name?.[0]?.toUpperCase() || "U"}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium truncate" style={{ color: "var(--text-primary)" }}>
                {user?.full_name}
              </p>
              <p className="text-xs truncate" style={{ color: "var(--text-muted)" }}>
                {user?.email}
              </p>
            </div>
            <button
              onClick={handleLogout}
              className="p-1.5 rounded-lg transition-all"
              style={{ color: "var(--text-muted)" }}
              title="Sign out"
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLButtonElement).style.color = "var(--error)";
                (e.currentTarget as HTMLButtonElement).style.background = "rgba(239,68,68,0.1)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)";
                (e.currentTarget as HTMLButtonElement).style.background = "transparent";
              }}
            >
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 overflow-hidden">{children}</main>
    </div>
  );
}
