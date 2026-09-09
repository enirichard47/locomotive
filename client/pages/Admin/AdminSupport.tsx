import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import AdminHeader from "@/components/AdminHeader";
import Footer from "@/components/Footer";
import ConnectWallet from "@/components/ConnectWallet";
import { useWallet } from "@/contexts/WalletContext";
import type { SupportConversation, SupportConversationStatus, SupportMessage } from "@shared/api";
import {
  adminSendSupportMessage,
  adminUpdateSupportConversationStatus,
  adminUploadSupportAttachment,
  getAdminSupportConversations,
  getSupportMessages,
  markSupportMessageRead,
} from "@/lib/support";
import { subscribeToAdminInbox } from "@/lib/support-realtime";
import AdminSupportInbox from "@/components/support/AdminSupportInbox";
import AdminConversationPanel from "@/components/support/AdminConversationPanel";

export default function AdminSupport() {
  const { isConnected, isAdmin } = useWallet();
  const [searchParams, setSearchParams] = useSearchParams();
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState(true);
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  const [isLoadingMoreConversations, setIsLoadingMoreConversations] = useState(false);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [isLoadingMoreMessages, setIsLoadingMoreMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<SupportConversationStatus | "all">("all");

  const activeId = searchParams.get("conversation");
  const activeConversation = conversations.find((c) => c.id === activeId) || null;

  const selectConversation = useCallback(
    (id: string | null) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (id) {
            next.set("conversation", id);
          } else {
            next.delete("conversation");
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const refreshConversations = useCallback(async () => {
    setIsLoadingConversations(true);
    try {
      const { conversations: rows, hasMore } = await getAdminSupportConversations({
        status: statusFilter,
        search: searchQuery,
      });
      setConversations(rows);
      setHasMoreConversations(hasMore);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load conversations");
    } finally {
      setIsLoadingConversations(false);
    }
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    if (!isConnected || !isAdmin) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      void refreshConversations();
    }, 250);

    return () => window.clearTimeout(timeoutId);
  }, [isConnected, isAdmin, refreshConversations]);

  const handleLoadMoreConversations = async () => {
    const last = conversations[conversations.length - 1];
    if (!last || isLoadingMoreConversations) {
      return;
    }

    setIsLoadingMoreConversations(true);
    try {
      const { conversations: rows, hasMore } = await getAdminSupportConversations({
        status: statusFilter,
        search: searchQuery,
        before: last.updatedAt,
      });
      setConversations((prev) => [...prev, ...rows]);
      setHasMoreConversations(hasMore);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load more conversations");
    } finally {
      setIsLoadingMoreConversations(false);
    }
  };

  useEffect(() => {
    if (!activeId) {
      setMessages([]);
      setHasMoreMessages(false);
      return;
    }

    let mounted = true;

    const loadMessages = async () => {
      setIsLoadingMessages(true);
      try {
        const { messages: rows, hasMore } = await getSupportMessages(activeId);
        if (!mounted) {
          return;
        }
        setMessages(rows);
        setHasMoreMessages(hasMore);

        const unreadCustomerMessages = rows.filter((m) => m.senderType === "customer" && !m.readAt);
        if (unreadCustomerMessages.length > 0) {
          void Promise.all(unreadCustomerMessages.map((m) => markSupportMessageRead(m.id))).then(() => {
            setConversations((prev) => prev.map((c) => (c.id === activeId ? { ...c, unreadCount: 0 } : c)));
          }).catch(() => {});
        }
      } catch (error) {
        if (mounted) {
          toast.error(error instanceof Error ? error.message : "Failed to load messages");
        }
      } finally {
        if (mounted) {
          setIsLoadingMessages(false);
        }
      }
    };

    loadMessages();
    return () => {
      mounted = false;
    };
  }, [activeId]);

  const handleLoadOlderMessages = async () => {
    if (!activeId || messages.length === 0 || isLoadingMoreMessages) {
      return;
    }

    setIsLoadingMoreMessages(true);
    try {
      const { messages: rows, hasMore } = await getSupportMessages(activeId, { before: messages[0].createdAt });
      setMessages((prev) => [...rows, ...prev]);
      setHasMoreMessages(hasMore);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load older messages");
    } finally {
      setIsLoadingMoreMessages(false);
    }
  };

  // Kept in sync via effect below so the subscription callback (mounted
  // once, not re-subscribed on every conversation switch) always sees the
  // current activeId without needing it in the effect's deps.
  const activeIdRef = useRef(activeId);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    // This channel carries every new customer message across ALL
    // conversations (not just the open one) — subscribing per-conversation
    // instead meant a message landing in a conversation other than the one
    // currently open never updated the inbox at all (no unread bump, no
    // reorder) until the page was reloaded.
    const unsubscribe = subscribeToAdminInbox((incoming) => {
      const isActiveConversation = incoming.conversationId === activeIdRef.current;

      if (isActiveConversation) {
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
        void markSupportMessageRead(incoming.id).catch(() => {});
      }

      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === incoming.conversationId
              ? {
                  ...c,
                  updatedAt: incoming.createdAt,
                  lastMessage: {
                    message: incoming.message || (incoming.attachmentUrl ? "📷 Photo" : ""),
                    senderType: incoming.senderType,
                    createdAt: incoming.createdAt,
                  },
                  unreadCount: isActiveConversation ? 0 : (c.unreadCount || 0) + 1,
                }
              : c,
          )
          .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt)),
      );
    });

    return unsubscribe;
  }, []);

  const appendOwnMessage = (created: SupportMessage) => {
    // The realtime broadcast for this same message can arrive before this
    // POST response does (the server awaits the broadcast before replying),
    // so guard against appending it twice.
    setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
    setConversations((prev) =>
      prev
        .map((c) =>
          c.id === activeId
            ? {
                ...c,
                updatedAt: created.createdAt,
                lastMessage: {
                  message: created.message || (created.attachmentUrl ? "📷 Photo" : ""),
                  senderType: created.senderType,
                  createdAt: created.createdAt,
                },
              }
            : c,
        )
        .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt)),
    );
  };

  const handleSend = async (message: string) => {
    if (!activeId) {
      return;
    }

    try {
      const created = await adminSendSupportMessage(activeId, message);
      appendOwnMessage(created);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send message");
    }
  };

  const handleSendAttachment = async (file: File, caption?: string) => {
    if (!activeId) {
      return;
    }

    try {
      const created = await adminUploadSupportAttachment(activeId, file, caption);
      appendOwnMessage(created);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send image");
    }
  };

  const handleStatusChange = async (status: SupportConversationStatus) => {
    if (!activeId) {
      return;
    }

    try {
      await adminUpdateSupportConversationStatus(activeId, status);
      setConversations((prev) => prev.map((c) => (c.id === activeId ? { ...c, status } : c)));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update conversation");
    }
  };

  if (!isConnected) {
    return (
      <div className="min-h-screen bg-[hsl(var(--background))] text-[hsl(var(--foreground))] selection:bg-[hsl(var(--primary))] selection:text-[hsl(var(--primary-foreground))] flex flex-col">
        <AdminHeader />
        <main className="flex-1 flex items-center justify-center max-w-xl mx-auto w-full px-4 py-28">
          <div className="border border-[hsl(var(--border))] bg-[hsl(var(--card))] p-12 text-center shadow-sm w-full">
            <span className="text-[9px] font-bold uppercase tracking-[0.4em] text-[hsl(var(--primary))] block mb-4">
              Authorized Entry
            </span>
            <h1 className="font-serif text-4xl font-bold leading-tight uppercase text-[hsl(var(--foreground))] mb-4">
              Admin <br />
              <span className="italic font-light">Support</span>
            </h1>
            <p className="text-[hsl(var(--muted-foreground))] font-serif italic text-sm mb-10 leading-relaxed">
              "Access is restricted to verified store administrators. Connect your credentialed wallet below."
            </p>
            <div className="inline-flex">
              <ConnectWallet />
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[hsl(var(--background))] text-[hsl(var(--foreground))] flex flex-col">
        <AdminHeader />
        <main className="flex-1 flex items-center justify-center max-w-xl mx-auto w-full px-4 py-28">
          <div className="border border-green-500/20 bg-green-500/[0.02] p-12 text-center w-full">
            <span className="text-[9px] font-bold uppercase tracking-[0.4em] text-green-600 block mb-4">
              Security Alert
            </span>
            <h1 className="font-serif text-4xl font-bold leading-tight uppercase text-[hsl(var(--foreground))] mb-4">
              Access <span className="italic font-light text-green-600">Denied</span>
            </h1>
            <p className="text-[hsl(var(--muted-foreground))] font-serif italic text-sm mb-8 leading-relaxed">
              "Your connected wallet address is not registered in the control list of administrators."
            </p>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[hsl(var(--background))] text-[hsl(var(--foreground))]">
      <AdminHeader />

      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-12 space-y-8">
        <div className="flex items-center gap-3">
          <div className="w-8 h-[1px] bg-[hsl(var(--primary))]" />
          <span className="text-[9px] font-bold uppercase tracking-[0.4em] text-[hsl(var(--primary))]">
            Studio Hub
          </span>
        </div>
        <h1 className="font-serif text-4xl md:text-5xl font-bold uppercase tracking-tighter text-[hsl(var(--foreground))]">
          Support <span className="italic font-light text-[hsl(var(--primary))]">Inbox</span>
        </h1>

        <div className="border border-[hsl(var(--border))] shadow-sm overflow-hidden h-[70vh] min-h-[520px] flex">
          <div className={`w-full md:w-96 border-r border-[hsl(var(--border))] ${activeId ? "hidden md:block" : "block"}`}>
            <AdminSupportInbox
              conversations={conversations}
              activeId={activeId}
              isLoading={isLoadingConversations}
              hasMore={hasMoreConversations}
              isLoadingMore={isLoadingMoreConversations}
              searchQuery={searchQuery}
              statusFilter={statusFilter}
              onSearchChange={setSearchQuery}
              onStatusFilterChange={setStatusFilter}
              onSelect={selectConversation}
              onLoadMore={() => void handleLoadMoreConversations()}
            />
          </div>

          <div className={`flex-1 flex-col min-h-0 ${activeId ? "flex" : "hidden md:flex"}`}>
            {activeId && (
              <button
                type="button"
                onClick={() => selectConversation(null)}
                className="md:hidden text-left px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-[hsl(var(--muted-foreground))] border-b border-[hsl(var(--border))]"
              >
                ← Back to inbox
              </button>
            )}
            <AdminConversationPanel
              conversation={activeConversation}
              messages={messages}
              isLoading={isLoadingMessages}
              hasMoreMessages={hasMoreMessages}
              isLoadingMoreMessages={isLoadingMoreMessages}
              onSend={handleSend}
              onSendAttachment={handleSendAttachment}
              onStatusChange={handleStatusChange}
              onLoadOlderMessages={() => void handleLoadOlderMessages()}
            />
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
