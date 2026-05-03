"use client";

import { useCallback, useEffect, useState } from "react";
import { useDropzone } from "react-dropzone";
import toast from "react-hot-toast";
import { useDocumentStore } from "@/store";
import { documentsAPI } from "@/lib/api";
import { Document } from "@/types";
import { Upload, File, Trash2, RefreshCw, CheckCircle2, XCircle, Clock, Loader2 } from "lucide-react";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function StatusBadge({ status }: { status: Document["status"] }) {
  const cfg = {
    pending:    { color: "#a3a3a3", bg: "rgba(163,163,163,0.1)", Icon: Clock,       label: "Pending"    },
    processing: { color: "#fbbf24", bg: "rgba(251,191,36,0.1)",  Icon: Loader2,     label: "Processing" },
    ready:      { color: "#22c55e", bg: "rgba(34,197,94,0.1)",   Icon: CheckCircle2,label: "Ready"      },
    failed:     { color: "#ef4444", bg: "rgba(239,68,68,0.1)",   Icon: XCircle,     label: "Failed"     },
  }[status] || { color: "#999", bg: "transparent", Icon: Clock, label: status };

  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium"
      style={{ color: cfg.color, background: cfg.bg }}
    >
      <cfg.Icon size={10} className={status === "processing" ? "animate-spin" : ""} />
      {cfg.label}
    </span>
  );
}

export default function DocumentsPage() {
  const { documents, setDocuments, addDocument, updateDocument, removeDocument, isUploading, setUploading } = useDocumentStore();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pollingIds, setPollingIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    loadDocuments();
  }, []);

  // Poll processing documents
  useEffect(() => {
    const processing = documents.filter((d) => d.status === "processing" || d.status === "pending");
    if (processing.length === 0) return;

    const ids = new Set(processing.map((d) => d.id));
    setPollingIds(ids);

    const interval = setInterval(async () => {
      for (const doc of processing) {
        try {
          const res = await documentsAPI.get(doc.id);
          if (res.data.status !== doc.status) {
            updateDocument(doc.id, res.data);
            if (res.data.status === "ready") {
              toast.success(`"${res.data.original_filename}" is ready!`);
            } else if (res.data.status === "failed") {
              toast.error(`Failed to process "${res.data.original_filename}"`);
            }
          }
        } catch {
          // ignore
        }
      }
    }, 3000);

    return () => clearInterval(interval);
  }, [documents]);

  const loadDocuments = async () => {
    try {
      const res = await documentsAPI.list();
      setDocuments(res.data.documents);
    } catch {
      toast.error("Failed to load documents");
    }
  };

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    for (const file of acceptedFiles) {
      setUploading(true);
      try {
        const res = await documentsAPI.upload(file);
        addDocument(res.data);
        toast.success(`"${file.name}" uploaded — processing started`);
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || "Upload failed";
        toast.error(msg);
      } finally {
        setUploading(false);
      }
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "application/pdf": [".pdf"],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
      "text/plain": [".txt"],
      "text/csv": [".csv"],
    },
    maxSize: 50 * 1024 * 1024,
    disabled: isUploading,
  });

  const handleDelete = async (id: string, name: string) => {
    setDeletingId(id);
    try {
      await documentsAPI.delete(id);
      removeDocument(id);
      toast.success(`"${name}" deleted`);
    } catch {
      toast.error("Failed to delete document");
    } finally {
      setDeletingId(null);
    }
  };

  const fileTypeColors: Record<string, string> = {
    pdf: "#ef4444", docx: "#3b82f6", txt: "#a3a3a3", csv: "#22c55e",
  };

  return (
    <div className="h-full overflow-y-auto" style={{ background: "var(--background)" }}>
      <div className="max-w-4xl mx-auto p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-bold" style={{ color: "var(--text-primary)" }}>Documents</h1>
            <p className="text-sm mt-0.5" style={{ color: "var(--text-secondary)" }}>
              {documents.length} document{documents.length !== 1 ? "s" : ""} · Upload PDFs, DOCX, TXT, CSV
            </p>
          </div>
          <button
            onClick={loadDocuments}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm transition-all"
            style={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              color: "var(--text-secondary)",
            }}
          >
            <RefreshCw size={13} />
            Refresh
          </button>
        </div>

        {/* Drop zone */}
        <div
          {...getRootProps()}
          className="border-2 border-dashed rounded-2xl p-10 text-center cursor-pointer transition-all mb-6"
          style={{
            borderColor: isDragActive ? "var(--brand)" : "var(--border)",
            background: isDragActive ? "var(--brand-dim)" : "var(--card)",
          }}
        >
          <input {...getInputProps()} />
          <div
            className="w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-3"
            style={{ background: isDragActive ? "var(--brand)" : "var(--brand-dim)", border: "1px solid var(--brand)" }}
          >
            {isUploading ? (
              <Loader2 size={20} style={{ color: isDragActive ? "#fff" : "var(--brand)" }} className="animate-spin" />
            ) : (
              <Upload size={20} style={{ color: isDragActive ? "#fff" : "var(--brand)" }} />
            )}
          </div>
          <p className="font-medium text-sm" style={{ color: isDragActive ? "var(--brand)" : "var(--text-primary)" }}>
            {isDragActive ? "Drop files here" : "Drag & drop files or click to browse"}
          </p>
          <p className="text-xs mt-1.5" style={{ color: "var(--text-muted)" }}>
            PDF, DOCX, TXT, CSV · Max 50MB per file
          </p>
        </div>

        {/* Document list */}
        {documents.length === 0 ? (
          <div
            className="rounded-2xl p-12 text-center"
            style={{ background: "var(--card)", border: "1px solid var(--border)" }}
          >
            <File size={32} style={{ color: "var(--text-muted)", margin: "0 auto 12px" }} />
            <p className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
              No documents uploaded yet
            </p>
            <p className="text-xs mt-1" style={{ color: "var(--text-muted)" }}>
              Upload files above to start asking questions
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center gap-3 rounded-xl px-4 py-3.5 transition-all"
                style={{ background: "var(--card)", border: "1px solid var(--border)" }}
              >
                {/* File type icon */}
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold uppercase"
                  style={{
                    background: `${fileTypeColors[doc.file_type] || "#666"}22`,
                    color: fileTypeColors[doc.file_type] || "#666",
                    border: `1px solid ${fileTypeColors[doc.file_type] || "#666"}44`,
                  }}
                >
                  {doc.file_type}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate" style={{ color: "var(--text-primary)" }}>
                    {doc.original_filename}
                  </p>
                  <div className="flex items-center gap-3 mt-0.5">
                    <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                      {formatBytes(doc.file_size)}
                    </span>
                    {doc.status === "ready" && (
                      <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {doc.chunk_count} chunks
                      </span>
                    )}
                    {doc.error_message && (
                      <span className="text-xs truncate max-w-48" style={{ color: "var(--error)" }} title={doc.error_message}>
                        {doc.error_message}
                      </span>
                    )}
                  </div>
                </div>

                <StatusBadge status={doc.status} />

                <button
                  onClick={() => handleDelete(doc.id, doc.original_filename)}
                  disabled={deletingId === doc.id}
                  className="p-1.5 rounded-lg transition-all flex-shrink-0"
                  style={{ color: "var(--text-muted)" }}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLButtonElement).style.color = "var(--error)";
                    (e.currentTarget as HTMLButtonElement).style.background = "rgba(239,68,68,0.1)";
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLButtonElement).style.color = "var(--text-muted)";
                    (e.currentTarget as HTMLButtonElement).style.background = "transparent";
                  }}
                >
                  {deletingId === doc.id ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Trash2 size={14} />
                  )}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
