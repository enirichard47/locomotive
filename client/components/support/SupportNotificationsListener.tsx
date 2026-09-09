import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { toast } from "sonner";
import type { SupportMessage } from "@shared/api";
import { useWallet } from "@/contexts/WalletContext";
import { appendNotification } from "@/lib/notifications";
import { subscribeToAdminInbox, subscribeToCustomerNotifications } from "@/lib/support-realtime";

// Image-only messages have no `message` text — fall back to a label so we
// never call .slice() on undefined or show a blank toast/notification.
const previewText = (message: SupportMessage) => message.message || (message.attachmentUrl ? "📷 Photo" : "");

/**
 * Headless, always-mounted listener for support-chat notifications — the
 * per-conversation realtime subscriptions in Support.tsx/AdminSupport.tsx
 * only fire while that exact chat window is open, so without this a reply
 * would go unnoticed unless the recipient happened to already be looking at
 * the right conversation. Mount once near the app root, inside the Router
 * (needs route location) and WalletProvider (needs wallet/admin state).
 */
export default function SupportNotificationsListener() {
  const { walletAddress, isAdmin, isConnected } = useWallet();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;

  useEffect(() => {
    if (!isConnected || !walletAddress) {
      return;
    }

    const isViewingConversation = (basePath: string, conversationId: string) => {
      const { pathname, search } = locationRef.current;
      if (pathname !== basePath) {
        return false;
      }
      return new URLSearchParams(search).get("conversation") === conversationId;
    };

    if (isAdmin) {
      return subscribeToAdminInbox((message: SupportMessage) => {
        if (isViewingConversation("/admin/support", message.conversationId)) {
          return; // already visible live in the open AdminConversationPanel
        }
        toast.message("New support message", { description: previewText(message) });
      });
    }

    return subscribeToCustomerNotifications(walletAddress, (message: SupportMessage) => {
      if (isViewingConversation("/support", message.conversationId)) {
        return; // already visible live in the open ChatWindow, and already auto-marked read
      }

      appendNotification(walletAddress, {
        id: crypto.randomUUID(),
        kind: "support",
        conversationId: message.conversationId,
        preview: previewText(message).slice(0, 140),
        createdAt: message.createdAt,
      });
      toast.message("New reply from support", { description: previewText(message) });
    });
  }, [isConnected, walletAddress, isAdmin]);

  return null;
}
