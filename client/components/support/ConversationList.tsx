import { useEffect, useState } from "react";
import { Plus, MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import type { SupportConversation } from "@shared/api";
import { getOrders } from "@/lib/storefront";
import type { StoreOrder } from "@/lib/storefront";
import { createSupportConversation } from "@/lib/support";
import ConversationItem from "./ConversationItem";

interface ConversationListProps {
  conversations: SupportConversation[];
  activeId: string | null;
  isLoading: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  walletAddress: string | null;
  onSelect: (id: string) => void;
  onCreated: (conversation: SupportConversation) => void;
  onLoadMore: () => void;
}

export default function ConversationList({
  conversations,
  activeId,
  isLoading,
  hasMore,
  isLoadingMore,
  walletAddress,
  onSelect,
  onCreated,
  onLoadMore,
}: ConversationListProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [initialMessage, setInitialMessage] = useState("");
  const [orderId, setOrderId] = useState("");
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!isDialogOpen || !walletAddress) {
      return;
    }

    let mounted = true;
    getOrders(walletAddress)
      .then((rows) => {
        if (mounted) {
          setOrders(rows);
        }
      })
      .catch(() => {
        if (mounted) {
          setOrders([]);
        }
      });

    return () => {
      mounted = false;
    };
  }, [isDialogOpen, walletAddress]);

  const resetForm = () => {
    setSubject("");
    setInitialMessage("");
    setOrderId("");
  };

  const handleCreate = async () => {
    if (!initialMessage.trim()) {
      toast.error("Please describe what you need help with.");
      return;
    }

    setIsCreating(true);
    try {
      const conversation = await createSupportConversation({
        subject: subject.trim() || undefined,
        orderId: orderId || undefined,
        message: initialMessage.trim(),
      });
      onCreated(conversation);
      resetForm();
      setIsDialogOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to start conversation");
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between p-4 border-b border-[hsl(var(--border))]">
        <h2 className="font-bold text-[hsl(var(--foreground))]">Conversations</h2>
        <Button size="sm" className="rounded-full gap-1.5" onClick={() => setIsDialogOpen(true)}>
          <Plus className="w-4 h-4" />
          New
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {isLoading ? (
          <div className="py-16 text-center text-sm text-[hsl(var(--muted-foreground))]">
            Loading conversations...
          </div>
        ) : conversations.length === 0 ? (
          <div className="py-16 text-center px-4">
            <MessageCircle className="w-10 h-10 text-[hsl(var(--muted-foreground))]/30 mx-auto mb-3" />
            <p className="text-sm text-[hsl(var(--muted-foreground))]">No conversations yet.</p>
            <p className="text-xs text-[hsl(var(--muted-foreground))] mt-1">
              Start one if you need help with an order or anything else.
            </p>
          </div>
        ) : (
          conversations.map((conversation) => (
            <ConversationItem
              key={conversation.id}
              conversation={conversation}
              isActive={conversation.id === activeId}
              onClick={() => onSelect(conversation.id)}
            />
          ))
        )}
        {!isLoading && hasMore && (
          <button
            type="button"
            onClick={onLoadMore}
            disabled={isLoadingMore}
            className="w-full py-2.5 text-xs font-medium text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))] transition-colors disabled:opacity-50"
          >
            {isLoadingMore ? "Loading..." : "Load more"}
          </button>
        )}
      </div>

      <Dialog
        open={isDialogOpen}
        onOpenChange={(open) => {
          setIsDialogOpen(open);
          if (!open) {
            resetForm();
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start a new conversation</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[hsl(var(--muted-foreground))]">Subject (optional)</label>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Question about my order"
                maxLength={200}
              />
            </div>
            {orders.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[hsl(var(--muted-foreground))]">
                  Link an order (optional)
                </label>
                <select
                  value={orderId}
                  onChange={(e) => setOrderId(e.target.value)}
                  className="w-full rounded-md border border-[hsl(var(--border))] bg-[hsl(var(--background))] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[hsl(var(--primary))]/20"
                >
                  <option value="">No order</option>
                  {orders.map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.itemName} — {order.id}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[hsl(var(--muted-foreground))]">How can we help?</label>
              <Textarea
                value={initialMessage}
                onChange={(e) => setInitialMessage(e.target.value)}
                placeholder="Describe your question or issue..."
                rows={4}
                maxLength={4000}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} disabled={isCreating}>
              Cancel
            </Button>
            <Button onClick={() => void handleCreate()} disabled={isCreating}>
              {isCreating ? "Starting..." : "Start conversation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
