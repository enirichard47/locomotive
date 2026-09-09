import { formatDistanceToNow } from "date-fns";
import type { SupportConversation } from "@shared/api";

interface ConversationItemProps {
  conversation: SupportConversation;
  isActive: boolean;
  onClick: () => void;
}

const STATUS_STYLES: Record<SupportConversation["status"], string> = {
  open: "text-blue-500 bg-blue-500/10",
  pending: "text-yellow-500 bg-yellow-500/10",
  resolved: "text-green-500 bg-green-500/10",
};

export default function ConversationItem({ conversation, isActive, onClick }: ConversationItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left px-4 py-3.5 rounded-xl border transition-all ${
        isActive
          ? "bg-[hsl(var(--primary))]/5 border-[hsl(var(--primary))]"
          : "bg-[hsl(var(--card))] border-[hsl(var(--border))] hover:border-[hsl(var(--primary))]/40"
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-1">
        <p className="font-medium text-sm text-[hsl(var(--foreground))] truncate">
          {conversation.subject || "Support conversation"}
        </p>
        {conversation.unreadCount ? (
          <span className="shrink-0 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] text-[10px] font-bold">
            {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
          </span>
        ) : null}
      </div>
      {conversation.lastMessage && (
        <p className="text-xs text-[hsl(var(--muted-foreground))] truncate mb-1.5">
          {conversation.lastMessage.senderType === "customer" ? "You: " : ""}
          {conversation.lastMessage.message}
        </p>
      )}
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${STATUS_STYLES[conversation.status]}`}
        >
          {conversation.status}
        </span>
        {conversation.orderId && (
          <span className="text-[10px] font-mono text-[hsl(var(--muted-foreground))] truncate">
            Order {conversation.orderId}
          </span>
        )}
      </div>
      <p className="text-[10px] text-[hsl(var(--muted-foreground))] mt-1.5">
        Updated {formatDistanceToNow(new Date(conversation.updatedAt), { addSuffix: true })}
      </p>
    </button>
  );
}
