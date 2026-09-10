import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { useWallet } from "@/contexts/WalletContext";
import type { SupportConversation, SupportMessage } from "@shared/api";
import {
  getSupportConversations,
  getSupportMessages,
  markSupportMessageRead,
  sendSupportMessage,
  updateSupportConversationStatus,
  uploadSupportAttachment,
} from "@/lib/support";
import { subscribeToCustomerNotifications } from "@/lib/support-realtime";
import ConversationList from "@/components/support/ConversationList";
import ChatWindow from "@/components/support/ChatWindow";

export default function Support() {
  const { walletAddress } = useWallet();
  const [searchParams, setSearchParams] = useSearchParams();
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [isLoadingConversations, setIsLoadingConversations] = useState(true);
  const [hasMoreConversations, setHasMoreConversations] = useState(false);
  const [isLoadingMoreConversations, setIsLoadingMoreConversations] = useState(false);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [isLoadingMoreMessages, setIsLoadingMoreMessages] = useState(false);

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

  useEffect(() => {
    let mounted = true;

    const loadConversations = async () => {
      setIsLoadingConversations(true);
      try {
        const { conversations: rows, hasMore } = await getSupportConversations();
        if (mounted) {
          setConversations(rows);
          setHasMoreConversations(hasMore);
        }
      } catch (error) {
        if (mounted) {
          toast.error(error instanceof Error ? error.message : "Failed to load conversations");
        }
      } finally {
        if (mounted) {
          setIsLoadingConversations(false);
        }
      }
    };

    loadConversations();
    return () => {
      mounted = false;
    };
  }, []);

  const handleLoadMoreConversations = async () => {
    const last = conversations[conversations.length - 1];
    if (!last || isLoadingMoreConversations) {
      return;
    }

    setIsLoadingMoreConversations(true);
    try {
      const { conversations: rows, hasMore } = await getSupportConversations({ before: last.updatedAt });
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

        const unreadAdminMessages = rows.filter((m) => (m.senderType === "admin" || m.senderType === "system") && !m.readAt);
        if (unreadAdminMessages.length > 0) {
          void Promise.all(unreadAdminMessages.map((m) => markSupportMessageRead(m.id)))
            .then(() => {
              setConversations((prev) => prev.map((c) => (c.id === activeId ? { ...c, unreadCount: 0 } : c)));
            })
            .catch(() => {});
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
  // once per wallet, not re-subscribed on every conversation switch) always
  // sees the current activeId without needing it in the effect's deps.
  const activeIdRef = useRef(activeId);
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    if (!walletAddress) {
      return;
    }

    // This channel carries every admin reply across ALL of this wallet's
    // conversations (not just the open one) — the per-conversation channel
    // used to be subscribed here instead, which meant a reply landing in a
    // conversation other than the one currently open never updated the list
    // at all (no unread bump, no reorder) until the page was reloaded.
    const unsubscribe = subscribeToCustomerNotifications(walletAddress, (incoming) => {
      const isActiveConversation = incoming.conversationId === activeIdRef.current;

      if (isActiveConversation) {
        // The sender's own message reaches state via two paths — this
        // broadcast and the POST response in handleSend — in either order,
        // so both sides dedupe by id rather than assuming one always wins.
        setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
        void markSupportMessageRead(incoming.id).catch(() => {});
      }

      setConversations((prev) =>
        prev
          .map((c) =>
            c.id === incoming.conversationId
              ? {
                  ...c,
                  // This channel only ever carries admin-authored messages,
                  // and only a customer message reopens a resolved
                  // conversation server-side — so status is left as-is here.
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
  }, [walletAddress]);

  const handleCreated = (conversation: SupportConversation) => {
    setConversations((prev) => [conversation, ...prev]);
    selectConversation(conversation.id);
  };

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
                status: "open" as const,
                updatedAt: created.createdAt,
                lastMessage: { message: created.message || (created.attachmentUrl ? "📷 Photo" : ""), senderType: created.senderType, createdAt: created.createdAt },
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
      const created = await sendSupportMessage(activeId, message);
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
      const created = await uploadSupportAttachment(activeId, file, caption);
      appendOwnMessage(created);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send image");
    }
  };

  const handleStatusChange = async (status: "open" | "resolved") => {
    if (!activeId) {
      return;
    }

    try {
      await updateSupportConversationStatus(activeId, status);
      setConversations((prev) => prev.map((c) => (c.id === activeId ? { ...c, status } : c)));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update conversation");
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[hsl(var(--background))]">
      <Header />

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-12 pt-32">
        <div className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold text-[hsl(var(--foreground))]">Support</h1>
          <p className="text-[hsl(var(--muted-foreground))] mt-1">
            Chat with our team about your orders or anything else.
          </p>
        </div>

        <div className="bg-[hsl(var(--card))] border border-[hsl(var(--border))] rounded-2xl shadow-sm overflow-hidden h-[70vh] min-h-[500px] flex">
          <div className={`w-full md:w-80 border-r border-[hsl(var(--border))] ${activeId ? "hidden md:block" : "block"}`}>
            <ConversationList
              conversations={conversations}
              activeId={activeId}
              isLoading={isLoadingConversations}
              hasMore={hasMoreConversations}
              isLoadingMore={isLoadingMoreConversations}
              walletAddress={walletAddress}
              onSelect={selectConversation}
              onCreated={handleCreated}
              onLoadMore={() => void handleLoadMoreConversations()}
            />
          </div>

          <div className={`flex-1 flex-col min-h-0 ${activeId ? "flex" : "hidden md:flex"}`}>
            <ChatWindow
              conversation={activeConversation}
              messages={messages}
              isLoading={isLoadingMessages}
              hasMoreMessages={hasMoreMessages}
              isLoadingMoreMessages={isLoadingMoreMessages}
              onSend={handleSend}
              onSendAttachment={handleSendAttachment}
              onStatusChange={handleStatusChange}
              onLoadOlderMessages={() => void handleLoadOlderMessages()}
              onBack={() => selectConversation(null)}
            />
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
