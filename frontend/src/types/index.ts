export interface User {
  id: string;
  email: string;
  full_name: string;
  role: "user" | "admin";
  is_active: boolean;
  created_at: string;
}

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
  token_type: string;
}

export interface Document {
  id: string;
  filename: string;
  original_filename: string;
  file_type: string;
  file_size: number;
  status: "pending" | "processing" | "ready" | "failed";
  chunk_count: number;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface Citation {
  chunk_id: string;
  document_id: string;
  document_name: string;
  page_number: number | null;
  content_preview: string;
  relevance_score: number;
}

export interface AgentStep {
  agent: string;
  status: string;
  summary: string;
  duration_ms: number | null;
}

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[] | null;
  agent_trace: AgentStep[] | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationDetail extends Conversation {
  messages: Message[];
}

export interface ChatResponse {
  conversation_id: string;
  message: Message;
  citations: Citation[];
  agent_trace: AgentStep[];
}

export interface SearchResult {
  chunk_id: string;
  document_id: string;
  document_name: string;
  content: string;
  page_number: number | null;
  score: number;
  semantic_rank: number | null;
  keyword_rank: number | null;
}

// SSE event types for streaming
export interface SSEEvent {
  type: "start" | "agent_step" | "citation" | "answer" | "done" | "error";
  data: Record<string, unknown>;
}

export interface StreamState {
  conversationId: string | null;
  steps: AgentStep[];
  citations: Citation[];
  answer: string;
  isStreaming: boolean;
  error: string | null;
}
