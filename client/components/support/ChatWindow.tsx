import { useEffect, useRef } from "react";
import { ArrowLeft, CheckCircle2, MessageCircle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SupportConversation, SupportMessage } from "@shared/api";
import MessageBubble from "./MessageBubble";
import MessageComposer from "./MessageComposer";

interface ChatWindowProps {
  conversation: SupportConversation | null;
  messages: SupportMessage[];
  isLoading: boolean;
  hasMoreMessages: boolean;
  isLoadingMoreMessages: boolean;
  onSend: (message: string) => Promise<void>;
  onSendAttachment: (file: File, caption?: string) => Promise<void>;
  onStatusChange: (status: "open" | "resolved") => Promise<void>;
  onLoadOlderMessages: () => void;
  onBack?: () => void;
}

export default function ChatWindow({
  conversation,
  messages,
  isLoading,
  hasMoreMessages,
  isLoadingMoreMessages,
  onSend,
  onSendAttachment,
  onStatusChange,
  onLoadOlderMessages,
  onBack,
}: ChatWindowProps) {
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
    // "Load older" prepends older messages at the top without changing the
    // newest (last) message — in that case, keep the viewport anchored to
    // what the user was looking at instead of jumping to the bottom.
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
        <MessageCircle className="w-12 h-12 text-[hsl(var(--muted-foreground))]/30 mb-4" />
        <p className="text-[hsl(var(--muted-foreground))]">Select a conversation to view messages.</p>
      </div>
    );
  }

  const isResolved = conversation.status === "resolved";

  return (
    <div className="flex-1 flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-3 p-4 border-b border-[hsl(var(--border))]">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="md:hidden p-1.5 -ml-1.5 rounded-lg hover:bg-[hsl(var(--muted))] text-[hsl(var(--foreground))]"
              aria-label="Back to conversations"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <p className="font-medium text-sm text-[hsl(var(--foreground))] truncate">
              {conversation.subject || "Support conversation"}
            </p>
            {conversation.orderId && (
              <p className="text-[10px] font-mono text-[hsl(var(--muted-foreground))] truncate">
                Order {conversation.orderId}
              </p>
            )}
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5 shrink-0"
          onClick={() => void onStatusChange(isResolved ? "open" : "resolved")}
        >
          {isResolved ? (
            <>
              <RotateCcw className="w-3.5 h-3.5" />
              Reopen
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              Mark resolved
            </>
          )}
        </Button>
      </div>

      <div ref={containerRef} className="flex-1 overflow-y-auto p-4 space-y-3">
        {isLoading ? (
          <div className="py-16 text-center text-sm text-[hsl(var(--muted-foreground))]">Loading messages...</div>
        ) : messages.length === 0 ? (
          <div className="py-16 text-center text-sm text-[hsl(var(--muted-foreground))]">
            No messages yet. Say hello!
          </div>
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
              <MessageBubble key={message.id} message={message} viewerType="customer" />
            ))}
          </>
        )}
        <div ref={bottomRef} />
      </div>

      <MessageComposer
        onSend={onSend}
        onSendAttachment={onSendAttachment}
        placeholder={isResolved ? "Conversation resolved — send a message to reopen it" : undefined}
      />
    </div>
  );
}
