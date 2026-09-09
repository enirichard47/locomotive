import type { SupportMessage } from "@shared/api";
import { supabase } from "./supabase";

// Channel names must match server/routes/support.ts exactly. The server
// always builds support-customer:<wallet> from the lowercased wallet_address
// column, but useWallet()'s walletAddress preserves whatever case the wallet
// signature flow originally sent — normalize here or a mixed-case address
// (common in base58 Solana addresses) silently never matches.
const supportChannelName = (conversationId: string) => `support-conversation:${conversationId}`;
const ADMIN_INBOX_CHANNEL = "support-admin-inbox";
const customerNotifyChannelName = (walletAddress: string) => `support-customer:${walletAddress.trim().toLowerCase()}`;

const subscribeToBroadcast = (channelName: string, onMessage: (message: SupportMessage) => void): (() => void) => {
  const channel = supabase
    .channel(channelName)
    .on("broadcast", { event: "new_message" }, (payload) => {
      onMessage(payload.payload as SupportMessage);
    })
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
};

/**
 * Subscribes to live messages for one conversation. The server broadcasts a
 * message only after it's been persisted (see broadcastNewMessage in
 * server/routes/support.ts) — this does not read the table directly, since
 * RLS denies anon/authenticated access to support_messages by design.
 *
 * Returns an unsubscribe function; call it on unmount or when the active
 * conversation changes.
 */
export const subscribeToSupportConversation = (
  conversationId: string,
  onMessage: (message: SupportMessage) => void,
): (() => void) => subscribeToBroadcast(supportChannelName(conversationId), onMessage);

/**
 * App-wide notification feed for admins: fires for every new customer
 * message, regardless of which (if any) conversation is currently open.
 * Mount this once, not per-conversation.
 */
export const subscribeToAdminInbox = (onMessage: (message: SupportMessage) => void): (() => void) =>
  subscribeToBroadcast(ADMIN_INBOX_CHANNEL, onMessage);

/**
 * App-wide notification feed for one customer wallet: fires for every new
 * admin reply across all of that wallet's conversations. Mount this once,
 * not per-conversation.
 */
export const subscribeToCustomerNotifications = (
  walletAddress: string,
  onMessage: (message: SupportMessage) => void,
): (() => void) => subscribeToBroadcast(customerNotifyChannelName(walletAddress), onMessage);
