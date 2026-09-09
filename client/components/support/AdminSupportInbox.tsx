import { formatDistanceToNow } from "date-fns";
import { Search } from "lucide-react";
import type { SupportConversation, SupportConversationStatus } from "@shared/api";

interface AdminSupportInboxProps {
  conversations: SupportConversation[];
  activeId: string | null;
  isLoading: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  searchQuery: string;
  statusFilter: SupportConversationStatus | "all";
  onSearchChange: (value: string) => void;
  onStatusFilterChange: (value: SupportConversationStatus | "all") => void;
  onSelect: (id: string) => void;
  onLoadMore: () => void;
}

const STATUS_OPTIONS: Array<{ value: SupportConversationStatus | "all"; label: string }> = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "pending", label: "Pending" },
  { value: "resolved", label: "Resolved" },
];

const STATUS_DOT: Record<SupportConversationStatus, string> = {
  open: "bg-blue-500",
  pending: "bg-amber-500",
  resolved: "bg-emerald-500",
};

const shortenWallet = (address: string) =>
  address.length > 14 ? `${address.slice(0, 6)}...${address.slice(-4)}` : address;

export default function AdminSupportInbox({
  conversations,
  activeId,
  isLoading,
  hasMore,
  isLoadingMore,
  searchQuery,
  statusFilter,
  onSearchChange,
  onStatusFilterChange,
  onSelect,
  onLoadMore,
}: AdminSupportInboxProps) {
  return (
    <div className="flex flex-col h-full">
      <div className="p-4 space-y-3 border-b border-[hsl(var(--border))]">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[hsl(var(--muted-foreground))]" />
          <input
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search wallet, subject, order..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-[hsl(var(--border))] focus:outline-none focus:border-[hsl(var(--primary))] transition-colors"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STATUS_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => onStatusFilterChange(option.value)}
              className={`px-3 py-1 text-[10px] font-bold uppercase tracking-wider border transition-colors ${
                statusFilter === option.value
                  ? "bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] border-[hsl(var(--primary))]"
                  : "bg-[hsl(var(--card))] text-[hsl(var(--muted-foreground))] border-[hsl(var(--border))] hover:border-[hsl(var(--primary))]"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[hsl(var(--border))]">
        {isLoading ? (
          <div className="py-16 text-center text-sm text-[hsl(var(--muted-foreground))]">Loading conversations...</div>
        ) : conversations.length === 0 ? (
          <div className="py-16 text-center text-sm text-[hsl(var(--muted-foreground))]">No conversations match these filters.</div>
        ) : (
          conversations.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              onClick={() => onSelect(conversation.id)}
              className={`w-full text-left px-4 py-3.5 transition-colors ${
                conversation.id === activeId ? "bg-[hsl(var(--muted))]" : "hover:bg-[hsl(var(--muted))]/60"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[conversation.status]}`} />
                  <p className="font-medium text-sm text-[hsl(var(--foreground))] truncate">
                    {conversation.subject || "Support conversation"}
                  </p>
                </div>
                {conversation.unreadCount ? (
                  <span className="shrink-0 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] text-[10px] font-bold">
                    {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
                  </span>
                ) : null}
              </div>
              <p className="text-[11px] font-mono text-[hsl(var(--muted-foreground))] truncate">{shortenWallet(conversation.walletAddress)}</p>
              {conversation.lastMessage && (
                <p className="text-xs text-[hsl(var(--muted-foreground))] truncate mt-1">
                  {conversation.lastMessage.senderType === "admin" ? "You: " : ""}
                  {conversation.lastMessage.message}
                </p>
              )}
              <div className="flex items-center justify-between mt-1.5 gap-2">
                {conversation.orderId ? (
                  <span className="text-[10px] font-mono text-[hsl(var(--muted-foreground))] truncate">Order {conversation.orderId}</span>
                ) : (
                  <span />
                )}
                <span className="text-[10px] text-[hsl(var(--muted-foreground))] shrink-0">
                  {formatDistanceToNow(new Date(conversation.updatedAt), { addSuffix: true })}
                </span>
              </div>
            </button>
          ))
        )}
        {!isLoading && hasMore && (
          <button
            type="button"
            onClick={onLoadMore}
            disabled={isLoadingMore}
            className="w-full py-3 text-[10px] font-bold uppercase tracking-widest text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] transition-colors disabled:opacity-50"
          >
            {isLoadingMore ? "Loading..." : "Load more"}
          </button>
        )}
      </div>
    </div>
  );
}
