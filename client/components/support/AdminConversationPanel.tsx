import { useEffect, useRef } from "react";
import { MessageCircle } from "lucide-react";
import type { SupportConversation, SupportConversationStatus, SupportMessage } from "@shared/api";
import MessageBubble from "./MessageBubble";
import MessageComposer from "./MessageComposer";

interface AdminConversationPanelProps {
  conversation: SupportConversation | null;
  messages: SupportMessage[];
  isLoading: boolean;
  hasMoreMessages: boolean;
  isLoadingMoreMessages: boolean;
  onSend: (message: string) => Promise<void>;
  onSendAttachment: (file: File, caption?: string) => Promise<void>;
  onStatusChange: (status: SupportConversationStatus) => Promise<void>;
  onLoadOlderMessages: () => void;
}

const STATUS_OPTIONS: SupportConversationStatus[] = ["open", "pending", "resolved"];

const shortenWallet = (address: string) =>
  address.length > 14 ? `${address.slice(0, 6)}...${address.slice(-4)}` : address;

export default function AdminConversationPanel({
  conversation,
  messages,
  isLoading,
  hasMoreMessages,
  isLoadingMoreMessages,
  onSend,
  onSendAttachment,
  onStatusChange,
  onLoadOlderMessages,
}: AdminConversationPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const prevFirstIdRef = useRef<string | null>(null);
  const prevLastIdRef = useRef<string | null>(null);
  const pendingScrollAdjustRef = useRef<number | null>(null);

  useEffect(() => {
    if (messages.length === 0) {
      prevFirstIdRef.current = null;
      prevLastIdRef.current = null;
      return;
    }

    const firstId = messages[0].id;
    const lastId = messages[messages.length - 1].id;
    const isPrepend = prevFirstIdRef.current !== null && firstId !== prevFirstIdRef.current && lastId === prevLastIdRef.current;

    if (isPrepend && containerRef.current && pendingScrollAdjustRef.current != null) {
      const container = containerRef.current;
      container.scrollTop += container.scrollHeight - pendingScrollAdjustRef.current;
      pendingScrollAdjustRef.current = null;
    } else {
      bottomRef.current?.scrollIntoView({ behavior: prevLastIdRef.current === null ? "auto" : "smooth" });
    }

    prevFirstIdRef.current = firstId;
    prevLastIdRef.current = lastId;
  }, [messages]);

  const handleLoadOlder = () => {
    if (containerRef.current) {
      pendingScrollAdjustRef.current = containerRef.current.scrollHeight;
    }
    onLoadOlderMessages();
  };

  if (!conversation) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-6">
        <MessageCircle className="w-12 h-12 text-[hsl(var(--muted-foreground))] mb-4" />
        <p className="text-[hsl(var(--muted-foreground))] text-sm">Select a conversation to view messages.</p>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full min-h-0">
      <div className="p-4 border-b border-[hsl(var(--border))] space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium text-sm text-[hsl(var(--foreground))] truncate">
              {conversation.subject || "Support conversation"}
            </p>
            <p className="text-[11px] font-mono text-[hsl(var(--muted-foreground))] mt-0.5">{shortenWallet(conversation.walletAddress)}</p>
            {conversation.orderId && (
              <p className="text-[10px] font-mono text-[hsl(var(--muted-foreground))] mt-0.5">Order {conversation.orderId}</p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => void onStatusChange(status)}
              disabled={conversation.status === status}
              className={`px-3 py-1 text-[10px] font-bold uppercase tracking-wider border transition-colors ${
                conversation.status === status
                  ? "bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] border-[hsl(var(--primary))] cursor-default"
                  : "bg-[hsl(var(--card))] text-[hsl(var(--muted-foreground))] border-[hsl(var(--border))] hover:border-[hsl(var(--primary))]"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      <div ref={containerRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-[hsl(var(--muted))]/30">
        {isLoading ? (
          <div className="py-16 text-center text-sm text-[hsl(var(--muted-foreground))]">Loading messages...</div>
        ) : messages.length === 0 ? (
          <div className="py-16 text-center text-sm text-[hsl(var(--muted-foreground))]">No messages yet.</div>
        ) : (
          <>
            {hasMoreMessages && (
              <div className="text-center pb-1">
                <button
                  type="button"
                  onClick={handleLoadOlder}
                  disabled={isLoadingMoreMessages}
                  className="text-xs font-medium text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] transition-colors disabled:opacity-50"
                >
                  {isLoadingMoreMessages ? "Loading..." : "Load older messages"}
                </button>
              </div>
            )}
            {messages.map((message) => (
              <MessageBubble key={message.id} message={message} viewerType="admin" />
            ))}
          </>
        )}
        <div ref={bottomRef} />
      </div>

      <MessageComposer onSend={onSend} onSendAttachment={onSendAttachment} placeholder="Reply to customer..." />
    </div>
  );
}
