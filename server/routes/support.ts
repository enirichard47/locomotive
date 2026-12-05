import type { RequestHandler } from "express";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import { supabaseServer } from "../supabase.js";
import { isRateLimited } from "../lib/rate-limit.js";
import type {
  SupportConversation,
  SupportConversationCreateRequest,
  SupportConversationStatus,
  SupportMessage,
  SupportSenderType,
} from "@shared/api";

// Kept as local literals (not value imports from @shared/api) so this file
// stays type-only w.r.t. @shared/api: vite.config.ts imports server code at
// module scope for its dev-only Express middleware, and Vite's config loader
// cannot resolve the `@shared` alias for a real runtime import when bundling
// the config file itself. Must match shared/api.ts's exported constants.
const SUPPORT_MESSAGE_MAX_LENGTH = 4000;
const SUPPORT_ATTACHMENT_MAX_SIZE_BYTES = 5 * 1024 * 1024;
const SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const ATTACHMENT_BUCKET = "support-attachments";
const ATTACHMENT_SIGNED_URL_TTL_SECONDS = 10 * 60;
// Instant automated reply sent once, right when a customer starts a new
// conversation — sender_type "system", never a real admin. Distinct from a
// real reply everywhere it's rendered (see MessageBubble.tsx).
const AUTO_REPLY_MESSAGE = "Thanks for reaching out to Locomotive Support! A member of our team will get back to you shortly.";

const isMissingTableError = (error: { code?: string; message?: string } | null) =>
  Boolean(error && (error.code === "PGRST205" || /Could not find the table/i.test(error.message || "")));

const normalizeWallet = (value?: string | null) => (value ?? "").trim().toLowerCase();

const paramId = (value: string | string[] | undefined) =>
  typeof value === "string" ? value : Array.isArray(value) ? value[0] || "" : "";

const CONVERSATION_STATUSES: SupportConversationStatus[] = ["open", "pending", "resolved"];

const parsePageSize = (raw: unknown, fallback: number, max: number) => {
  const n = typeof raw === "string" ? parseInt(raw, 10) : NaN;
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, max);
};

const parseCursor = (raw: unknown) => {
  if (typeof raw !== "string" || !raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

type ConversationRow = {
  id: string;
  wallet_address: string;
  order_id: string | null;
  subject: string | null;
  status: SupportConversationStatus;
  created_at: string;
  updated_at: string;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  sender_type: SupportSenderType;
  sender_wallet: string | null;
  message: string | null;
  attachment_path: string | null;
  attachment_mime_type: string | null;
  attachment_size_bytes: number | null;
  created_at: string;
  read_at: string | null;
};

const CONVERSATION_COLUMNS = "id, wallet_address, order_id, subject, status, created_at, updated_at";
const MESSAGE_COLUMNS =
  "id, conversation_id, sender_type, sender_wallet, message, attachment_path, attachment_mime_type, attachment_size_bytes, created_at, read_at";
const LAST_MESSAGE_COLUMNS = "conversation_id, message, sender_type, created_at, attachment_path";

const toConversation = (row: ConversationRow): SupportConversation => ({
  id: row.id,
  walletAddress: row.wallet_address,
  orderId: row.order_id,
  subject: row.subject,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

// Deliberately never exposes attachment_path (the raw storage path) — only
// ever a short-lived signed URL, attached separately by attachSignedUrls /
// toMessageWithSignedUrl. The bucket is private; the path itself must stay
// server-only per the original storage design.
const toMessage = (row: MessageRow): SupportMessage => ({
  id: row.id,
  conversationId: row.conversation_id,
  senderType: row.sender_type,
  senderWallet: row.sender_wallet,
  message: row.message,
  attachmentMimeType: row.attachment_mime_type,
  attachmentSizeBytes: row.attachment_size_bytes,
  createdAt: row.created_at,
  readAt: row.read_at,
});

const toMessageWithSignedUrl = async (row: MessageRow): Promise<SupportMessage> => {
  const base = toMessage(row);
  if (!row.attachment_path) {
    return base;
  }

  const { data, error } = await supabaseServer.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(row.attachment_path, ATTACHMENT_SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    console.warn("Failed to sign support attachment URL", {
      path: row.attachment_path,
      error: error instanceof Error ? error.message : error,
    });
    return base;
  }

  return { ...base, attachmentUrl: data.signedUrl };
};

const attachSignedUrls = async (messages: (SupportMessage & { __attachmentPath?: string | null })[]) => {
  const paths = messages
    .map((m) => m.__attachmentPath)
    .filter((path): path is string => Boolean(path));

  if (paths.length === 0) {
    return messages;
  }

  const { data, error } = await supabaseServer.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrls(paths, ATTACHMENT_SIGNED_URL_TTL_SECONDS);

  if (error || !data) {
    console.warn("Failed to batch-sign support attachment URLs", { error: error instanceof Error ? error.message : error });
    return messages;
  }

  const urlByPath = new Map(data.map((d) => [d.path, d.signedUrl]));
  return messages.map((m) => {
    const signedUrl = m.__attachmentPath ? urlByPath.get(m.__attachmentPath) : undefined;
    return { ...m, attachmentUrl: signedUrl || undefined };
  });
};

// Last-message previews for a page of conversations. Not a strict "true
// last message" guarantee under pathological message volume (see the
// in-code note below) — acceptable for a preview snippet, not worth a
// database function for this app's scale.
const attachLastMessages = async (conversations: SupportConversation[]) => {
  if (conversations.length === 0) {
    return conversations;
  }

  const ids = conversations.map((c) => c.id);
  const { data: recentMessages } = await supabaseServer
    .from("support_messages")
    .select(LAST_MESSAGE_COLUMNS)
    .in("conversation_id", ids)
    .order("created_at", { ascending: false })
    .limit(2000);

  type LastMessageRow = { conversation_id: string; message: string | null; sender_type: SupportSenderType; created_at: string; attachment_path: string | null };
  const lastByConversation = new Map<string, { message: string; senderType: SupportSenderType; createdAt: string }>();

  for (const row of (recentMessages || []) as LastMessageRow[]) {
    if (lastByConversation.has(row.conversation_id)) {
      continue; // already have this conversation's most recent row (sorted desc)
    }
    lastByConversation.set(row.conversation_id, {
      message: row.message || (row.attachment_path ? "📷 Photo" : ""),
      senderType: row.sender_type,
      createdAt: row.created_at,
    });
  }

  for (const conversation of conversations) {
    conversation.lastMessage = lastByConversation.get(conversation.id) || null;
  }

  return conversations;
};

/**
 * Unread counts from the *other* party's perspective — for the customer
 * list, unread admin replies; for the admin list, unread customer messages.
 * Scoped to the given conversation ids so the customer endpoint doesn't
 * touch other wallets' rows.
 */
const attachUnreadCounts = async (
  conversations: SupportConversation[],
  unreadSenderTypes: SupportSenderType[],
  conversationIds: string[],
) => {
  if (conversationIds.length === 0) {
    return conversations;
  }

  const { data: unreadRows, error } = await supabaseServer
    .from("support_messages")
    .select("conversation_id")
    .in("conversation_id", conversationIds)
    .in("sender_type", unreadSenderTypes)
    .is("read_at", null);

  if (error || !unreadRows) {
    console.warn("Failed to compute support unread counts", { error: error?.message });
    return conversations;
  }

  const counts = new Map<string, number>();
  for (const row of unreadRows as { conversation_id: string }[]) {
    counts.set(row.conversation_id, (counts.get(row.conversation_id) || 0) + 1);
  }
  for (const conversation of conversations) {
    conversation.unreadCount = counts.get(conversation.id) || 0;
  }

  return conversations;
};

// Channel naming must match client/lib/support-realtime.ts exactly.
const supportChannelName = (conversationId: string) => `support-conversation:${conversationId}`;
// Global channel every logged-in admin subscribes to, so a new customer
// message notifies admins app-wide, not just when a specific conversation
// (or the inbox) happens to be open.
const ADMIN_INBOX_CHANNEL = "support-admin-inbox";
// Per-wallet channel so a customer is notified of an admin reply app-wide,
// not just while their /support page has that conversation open.
const customerNotifyChannelName = (walletAddress: string) => `support-customer:${walletAddress}`;

const broadcast = async (channelName: string, event: string, payload: unknown) => {
  const channel = supabaseServer.channel(channelName);
  try {
    // httpSend() delivers over REST without opening a websocket — the right
    // fit for a stateless request handler. Plain send() also works here but
    // logs a deprecation warning for this exact fallback.
    await channel.httpSend(event, payload);
  } catch (error) {
    console.warn("Failed to broadcast support event", {
      channelName,
      event,
      error: error instanceof Error ? error.message : error,
    });
  } finally {
    // Never let a transient network blip during cleanup escape this
    // function — by this point the message is already safely persisted,
    // and a live-update broadcast is a nice-to-have, not something that
    // should ever turn into a 500 for a request that actually succeeded.
    try {
      await supabaseServer.removeChannel(channel);
    } catch (error) {
      console.warn("Failed to remove support realtime channel", {
        channelName,
        error: error instanceof Error ? error.message : error,
      });
    }
  }
};

/**
 * Broadcasts a just-persisted message over Supabase Realtime so the active
 * conversation's viewer(s) update live. RLS denies anon/authenticated direct
 * table access on support_messages (see schema.sql), which means anon-key
 * `postgres_changes` subscriptions would never receive anything — so instead
 * the server broadcasts explicitly, after the row is already committed. The
 * channel name is keyed by the conversation's UUID, which a client only ever
 * learns via an authenticated REST call; unauthorized clients can't guess it.
 *
 * Also notifies the *other* party's global channel (admin inbox for a
 * customer message, that wallet's own channel for an admin reply) so
 * notifications work anywhere in the app, not just on an open chat window.
 */
const broadcastNewMessage = async (conversationId: string, walletAddress: string, message: SupportMessage) => {
  const notifyChannel = message.senderType === "customer" ? ADMIN_INBOX_CHANNEL : customerNotifyChannelName(walletAddress);

  await Promise.all([
    broadcast(supportChannelName(conversationId), "new_message", message),
    broadcast(notifyChannel, "new_message", message),
  ]);
};

const loadConversationById = async (id: string) => {
  const { data, error } = await supabaseServer
    .from("support_conversations")
    .select(CONVERSATION_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  return { data: data as ConversationRow | null, error };
};

const touchConversation = async (id: string, updates: Record<string, unknown> = {}) => {
  await supabaseServer
    .from("support_conversations")
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq("id", id);
};

// ---------------------------------------------------------------------------
// Attachment upload (shared by the customer and admin endpoints)
// ---------------------------------------------------------------------------

const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: SUPPORT_ATTACHMENT_MAX_SIZE_BYTES },
});

const extensionForMimeType = (mimeType: string) => {
  switch (mimeType) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    default:
      return "bin";
  }
};

const makeAttachmentUploadHandler = (senderType: SupportSenderType): RequestHandler => (req, res, _next) => {
  const single = attachmentUpload.single("file");
  single(req as any, res as any, async (multerError: any) => {
    if (multerError) {
      if (multerError.code === "LIMIT_FILE_SIZE") {
        return res
          .status(413)
          .json({ error: `Image must be ${SUPPORT_ATTACHMENT_MAX_SIZE_BYTES / (1024 * 1024)}MB or smaller.` });
      }
      return res.status(400).json({ error: multerError.message || "Failed to parse uploaded file." });
    }

    const auth = res.locals.auth as { walletAddress?: string } | undefined;
    const sessionWallet = normalizeWallet(auth?.walletAddress);
    const conversationId = paramId(req.params.id);

    if (!sessionWallet) {
      return res.status(401).json({ error: "Authentication required" });
    }

    const file = (req as any).file as { buffer: Buffer; mimetype: string; size: number } | undefined;
    if (!file || !file.buffer) {
      return res.status(400).json({ error: "Missing image in 'file' field." });
    }

    if (!SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      return res.status(400).json({ error: "Unsupported image type. Use JPEG, PNG, WebP, or GIF." });
    }

    if (file.size > SUPPORT_ATTACHMENT_MAX_SIZE_BYTES) {
      return res
        .status(413)
        .json({ error: `Image must be ${SUPPORT_ATTACHMENT_MAX_SIZE_BYTES / (1024 * 1024)}MB or smaller.` });
    }

    const { data: conversation, error: conversationError } = await loadConversationById(conversationId);

    if (conversationError) {
      return res.status(500).json({ error: conversationError.message });
    }

    if (!conversation) {
      return res.status(404).json({ error: "Conversation not found" });
    }

    if (senderType === "customer" && normalizeWallet(conversation.wallet_address) !== sessionWallet) {
      return res.status(403).json({ error: "Cannot post to another wallet's conversation" });
    }
    // Admin ownership is not wallet-scoped; requireAdminSession at the route
    // level is the authorization boundary, matching handleAdminCreateSupportMessage.

    const rateLimitKey =
      senderType === "customer" ? `support-message-send:${sessionWallet}` : `support-message-send:admin:${sessionWallet}`;
    if (isRateLimited(rateLimitKey, senderType === "customer" ? 20 : 60, 60 * 1000)) {
      return res.status(429).json({ error: "You're sending messages too quickly. Please slow down." });
    }

    const caption =
      typeof req.body?.message === "string" && req.body.message.trim()
        ? req.body.message.trim().slice(0, SUPPORT_MESSAGE_MAX_LENGTH)
        : null;

    const messageId = uuidv4();
    const storagePath = `${conversationId}/${messageId}.${extensionForMimeType(file.mimetype)}`;

    const { error: uploadError } = await supabaseServer.storage
      .from(ATTACHMENT_BUCKET)
      .upload(storagePath, file.buffer, { contentType: file.mimetype, upsert: false });

    if (uploadError) {
      return res.status(500).json({ error: `Failed to store image: ${uploadError.message}` });
    }

    const { data: inserted, error: insertError } = await supabaseServer
      .from("support_messages")
      .insert({
        id: messageId,
        conversation_id: conversationId,
        sender_type: senderType,
        sender_wallet: sessionWallet,
        message: caption,
        attachment_path: storagePath,
        attachment_mime_type: file.mimetype,
        attachment_size_bytes: file.size,
      })
      .select(MESSAGE_COLUMNS)
      .single();

    if (insertError) {
      await supabaseServer.storage
        .from(ATTACHMENT_BUCKET)
        .remove([storagePath])
        .catch(() => {}); // best-effort cleanup of the now-orphaned file
      return res.status(500).json({ error: insertError.message });
    }

    const savedMessage = await toMessageWithSignedUrl(inserted as MessageRow);

    if (senderType === "customer") {
      await touchConversation(conversationId, conversation.status === "resolved" ? { status: "open" } : {});
    } else {
      await touchConversation(conversationId);
    }
    await broadcastNewMessage(conversationId, conversation.wallet_address, savedMessage);

    return res.status(201).json({ message: savedMessage });
  });
};

export const handleUploadSupportAttachment = makeAttachmentUploadHandler("customer");
export const handleAdminUploadSupportAttachment = makeAttachmentUploadHandler("admin");

const prepareSupportAttachment = (senderType: SupportSenderType): RequestHandler => async (req, res) => {
  const wallet = normalizeWallet((res.locals.auth as { walletAddress?: string } | undefined)?.walletAddress);
  const conversationId = paramId(req.params.id);
  const { type, size } = req.body || {};
  if (!wallet) return res.status(401).json({ error: "Authentication required" });
  if (!SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES.includes(type)) {
    return res.status(400).json({ error: "Unsupported image type. Use JPEG, PNG, WebP, or GIF." });
  }
  if (!Number.isFinite(size) || size <= 0 || size > SUPPORT_ATTACHMENT_MAX_SIZE_BYTES) {
    return res.status(413).json({ error: "Image must be 5MB or smaller." });
  }

  const { data: conversation, error } = await loadConversationById(conversationId);
  if (error) return res.status(500).json({ error: error.message });
  if (!conversation) return res.status(404).json({ error: "Conversation not found" });
  if (senderType === "customer" && normalizeWallet(conversation.wallet_address) !== wallet) {
    return res.status(403).json({ error: "Cannot post to another wallet's conversation" });
  }

  const messageId = uuidv4();
  const path = `${conversationId}/${messageId}.${extensionForMimeType(type)}`;
  const { data, error: signError } = await supabaseServer.storage.from(ATTACHMENT_BUCKET).createSignedUploadUrl(path);
  if (signError || !data) return res.status(500).json({ error: `Failed to prepare image upload: ${signError?.message || "unknown error"}` });
  return res.status(201).json({ path, token: data.token, messageId, mimeType: type, size });
};

const completeSupportAttachment = (senderType: SupportSenderType): RequestHandler => async (req, res) => {
  const wallet = normalizeWallet((res.locals.auth as { walletAddress?: string } | undefined)?.walletAddress);
  const conversationId = paramId(req.params.id);
  const { path, messageId, mimeType, size, message } = req.body || {};
  if (!wallet) return res.status(401).json({ error: "Authentication required" });
  if (typeof messageId !== "string" || typeof path !== "string" || path.split("/")[0] !== conversationId || !path.includes(`/${messageId}.`)) {
    return res.status(400).json({ error: "Invalid uploaded attachment" });
  }
  if (!SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES.includes(mimeType) || !Number.isFinite(size) || size <= 0 || size > SUPPORT_ATTACHMENT_MAX_SIZE_BYTES) {
    return res.status(400).json({ error: "Invalid attachment details" });
  }

  const { data: conversation, error: conversationError } = await loadConversationById(conversationId);
  if (conversationError) return res.status(500).json({ error: conversationError.message });
  if (!conversation) return res.status(404).json({ error: "Conversation not found" });
  if (senderType === "customer" && normalizeWallet(conversation.wallet_address) !== wallet) {
    return res.status(403).json({ error: "Cannot post to another wallet's conversation" });
  }
  const rateLimitKey = senderType === "customer" ? `support-message-send:${wallet}` : `support-message-send:admin:${wallet}`;
  if (isRateLimited(rateLimitKey, senderType === "customer" ? 20 : 60, 60 * 1000)) {
    return res.status(429).json({ error: "You're sending messages too quickly. Please slow down." });
  }

  const caption = typeof message === "string" && message.trim() ? message.trim().slice(0, SUPPORT_MESSAGE_MAX_LENGTH) : null;
  const { data: inserted, error: insertError } = await supabaseServer.from("support_messages").insert({
    id: messageId,
    conversation_id: conversationId,
    sender_type: senderType,
    sender_wallet: wallet,
    message: caption,
    attachment_path: path,
    attachment_mime_type: mimeType,
    attachment_size_bytes: size,
  }).select(MESSAGE_COLUMNS).single();
  if (insertError) return res.status(500).json({ error: insertError.message });

  const savedMessage = await toMessageWithSignedUrl(inserted as MessageRow);
  await touchConversation(conversationId, senderType === "customer" && conversation.status === "resolved" ? { status: "open" } : {});
  await broadcastNewMessage(conversationId, conversation.wallet_address, savedMessage);
  return res.status(201).json({ message: savedMessage });
};

export const handlePrepareSupportAttachment = prepareSupportAttachment("customer");
export const handlePrepareAdminSupportAttachment = prepareSupportAttachment("admin");
export const handleCompleteSupportAttachment = completeSupportAttachment("customer");
export const handleCompleteAdminSupportAttachment = completeSupportAttachment("admin");

// ---------------------------------------------------------------------------
// Customer endpoints
// ---------------------------------------------------------------------------

const CONVERSATION_PAGE_SIZE = 30;
const MAX_CONVERSATION_PAGE_SIZE = 100;
const MESSAGE_PAGE_SIZE = 50;
const MAX_MESSAGE_PAGE_SIZE = 100;

export const handleListSupportConversations: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string } | undefined;
  const sessionWallet = normalizeWallet(auth?.walletAddress);

  if (!sessionWallet) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const pageSize = parsePageSize(req.query.limit, CONVERSATION_PAGE_SIZE, MAX_CONVERSATION_PAGE_SIZE);
  const before = parseCursor(req.query.before);

  let query = supabaseServer
    .from("support_conversations")
    .select(CONVERSATION_COLUMNS)
    .eq("wallet_address", sessionWallet)
    .order("updated_at", { ascending: false });

  if (before) {
    query = query.lt("updated_at", before);
  }

  const { data, error } = await query.limit(pageSize + 1);

  if (error) {
    if (isMissingTableError(error)) {
      return res.status(200).json({ conversations: [], hasMore: false });
    }
    return res.status(500).json({ error: error.message });
  }

  const rows = data || [];
  const hasMore = rows.length > pageSize;
  const conversations = rows.slice(0, pageSize).map((row) => toConversation(row as ConversationRow));
  await attachLastMessages(conversations);
  await attachUnreadCounts(conversations, ["admin", "system"], conversations.map((c) => c.id));

  return res.status(200).json({ conversations, hasMore });
};

export const handleCreateSupportConversation: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string } | undefined;
  const sessionWallet = normalizeWallet(auth?.walletAddress);

  if (!sessionWallet) {
    return res.status(401).json({ error: "Authentication required" });
  }

  if (isRateLimited(`support-conversation-create:${sessionWallet}`, 5, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "Too many conversations created. Please wait before starting another." });
  }

  const body = req.body as SupportConversationCreateRequest;
  const subject = typeof body?.subject === "string" ? body.subject.trim().slice(0, 200) || null : null;
  const orderId = typeof body?.orderId === "string" && body.orderId.trim() ? body.orderId.trim() : null;
  const initialMessage = typeof body?.message === "string" ? body.message.trim() : "";

  if (initialMessage.length > SUPPORT_MESSAGE_MAX_LENGTH) {
    return res.status(400).json({ error: `Message must be ${SUPPORT_MESSAGE_MAX_LENGTH} characters or fewer` });
  }

  if (orderId) {
    const { data: order, error: orderError } = await supabaseServer
      .from("orders")
      .select("id, wallet_address")
      .eq("id", orderId)
      .maybeSingle();

    if (orderError) {
      return res.status(500).json({ error: orderError.message });
    }

    if (!order || normalizeWallet(order.wallet_address) !== sessionWallet) {
      return res.status(403).json({ error: "Order does not belong to this wallet" });
    }
  }

  const { data: conversation, error: insertError } = await supabaseServer
    .from("support_conversations")
    .insert({
      wallet_address: sessionWallet,
      order_id: orderId,
      subject,
      status: "open",
    })
    .select(CONVERSATION_COLUMNS)
    .single();

  if (insertError) {
    if (isMissingTableError(insertError)) {
      return res
        .status(500)
        .json({ error: "Supabase support_conversations table is missing. Run the SQL setup script." });
    }
    return res.status(500).json({ error: insertError.message });
  }

  if (initialMessage) {
    const { data: insertedMessage, error: messageError } = await supabaseServer
      .from("support_messages")
      .insert({
        conversation_id: conversation.id,
        sender_type: "customer",
        sender_wallet: sessionWallet,
        message: initialMessage,
      })
      .select(MESSAGE_COLUMNS)
      .single();

    if (messageError) {
      return res.status(500).json({ error: messageError.message });
    }

    await broadcastNewMessage(conversation.id, sessionWallet, toMessage(insertedMessage as MessageRow));
  }

  const { data: autoReply, error: autoReplyError } = await supabaseServer
    .from("support_messages")
    .insert({
      conversation_id: conversation.id,
      sender_type: "system",
      sender_wallet: null,
      message: AUTO_REPLY_MESSAGE,
    })
    .select(MESSAGE_COLUMNS)
    .single();

  if (!autoReplyError) {
    await broadcastNewMessage(conversation.id, sessionWallet, toMessage(autoReply as MessageRow));
  } else {
    console.warn("Failed to send support auto-reply", { error: autoReplyError.message });
  }

  await touchConversation(conversation.id);

  return res.status(201).json({ conversation: toConversation(conversation as ConversationRow) });
};

export const handleListSupportMessages: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string; isAdmin?: boolean } | undefined;
  const sessionWallet = normalizeWallet(auth?.walletAddress);
  const isAdmin = Boolean(auth?.isAdmin);
  const conversationId = paramId(req.params.id);

  if (!sessionWallet) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const { data: conversation, error: conversationError } = await loadConversationById(conversationId);

  if (conversationError) {
    return res.status(500).json({ error: conversationError.message });
  }

  if (!conversation) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  if (!isAdmin && normalizeWallet(conversation.wallet_address) !== sessionWallet) {
    return res.status(403).json({ error: "Cannot access another wallet's conversation" });
  }

  const pageSize = parsePageSize(req.query.limit, MESSAGE_PAGE_SIZE, MAX_MESSAGE_PAGE_SIZE);
  const before = parseCursor(req.query.before);

  // Most-recent-first so the default (no cursor) load gets the latest page;
  // reversed back to ascending below for display order. Passing `before`
  // (the oldest currently-loaded message's createdAt) fetches the next page
  // further into the past — a "load older messages" pattern.
  let query = supabaseServer
    .from("support_messages")
    .select(MESSAGE_COLUMNS)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false });

  if (before) {
    query = query.lt("created_at", before);
  }

  const { data, error } = await query.limit(pageSize + 1);

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  const rows = data || [];
  const hasMore = rows.length > pageSize;
  const page = (rows.slice(0, pageSize) as MessageRow[]).reverse();
  const withAttachmentPaths = page.map((row) => ({ ...toMessage(row), __attachmentPath: row.attachment_path }));
  const messages = (await attachSignedUrls(withAttachmentPaths)).map(({ __attachmentPath, ...rest }) => rest);

  return res.status(200).json({ messages, hasMore });
};

export const handleCreateSupportMessage: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string } | undefined;
  const sessionWallet = normalizeWallet(auth?.walletAddress);
  const conversationId = paramId(req.params.id);

  if (!sessionWallet) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";

  if (!message) {
    return res.status(400).json({ error: "Message is required" });
  }

  if (message.length > SUPPORT_MESSAGE_MAX_LENGTH) {
    return res.status(400).json({ error: `Message must be ${SUPPORT_MESSAGE_MAX_LENGTH} characters or fewer` });
  }

  const { data: conversation, error: conversationError } = await loadConversationById(conversationId);

  if (conversationError) {
    return res.status(500).json({ error: conversationError.message });
  }

  if (!conversation) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  if (normalizeWallet(conversation.wallet_address) !== sessionWallet) {
    return res.status(403).json({ error: "Cannot post to another wallet's conversation" });
  }

  if (isRateLimited(`support-message-send:${sessionWallet}`, 20, 60 * 1000)) {
    return res.status(429).json({ error: "You're sending messages too quickly. Please slow down." });
  }

  const { data: inserted, error: insertError } = await supabaseServer
    .from("support_messages")
    .insert({
      conversation_id: conversationId,
      sender_type: "customer",
      sender_wallet: sessionWallet,
      message,
    })
    .select(MESSAGE_COLUMNS)
    .single();

  if (insertError) {
    return res.status(500).json({ error: insertError.message });
  }

  const savedMessage = toMessage(inserted as MessageRow);

  // A reply to a resolved conversation means the issue wasn't actually resolved.
  await touchConversation(conversationId, conversation.status === "resolved" ? { status: "open" } : {});
  await broadcastNewMessage(conversationId, conversation.wallet_address, savedMessage);

  return res.status(201).json({ message: savedMessage });
};

export const handleUpdateSupportConversationStatus: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string } | undefined;
  const sessionWallet = normalizeWallet(auth?.walletAddress);
  const conversationId = paramId(req.params.id);
  const status = req.body?.status as SupportConversationStatus | undefined;

  if (!sessionWallet) {
    return res.status(401).json({ error: "Authentication required" });
  }

  // Customers can open/close their own conversation; only admins can set
  // the "pending" (being worked on) state via the admin endpoint.
  if (status !== "open" && status !== "resolved") {
    return res.status(400).json({ error: "status must be 'open' or 'resolved'" });
  }

  const { data: conversation, error: conversationError } = await loadConversationById(conversationId);

  if (conversationError) {
    return res.status(500).json({ error: conversationError.message });
  }

  if (!conversation) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  if (normalizeWallet(conversation.wallet_address) !== sessionWallet) {
    return res.status(403).json({ error: "Cannot modify another wallet's conversation" });
  }

  const { error } = await supabaseServer.from("support_conversations").update({ status }).eq("id", conversationId);

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.status(200).json({ success: true });
};

export const handleMarkSupportMessageRead: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string; isAdmin?: boolean } | undefined;
  const sessionWallet = normalizeWallet(auth?.walletAddress);
  const isAdmin = Boolean(auth?.isAdmin);
  const messageId = paramId(req.params.id);

  if (!sessionWallet) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const { data: existingMessage, error: loadError } = await supabaseServer
    .from("support_messages")
    .select("id, conversation_id, sender_type, read_at")
    .eq("id", messageId)
    .maybeSingle();

  if (loadError) {
    return res.status(500).json({ error: loadError.message });
  }

  if (!existingMessage) {
    return res.status(404).json({ error: "Message not found" });
  }

  const { data: conversation, error: conversationError } = await loadConversationById(existingMessage.conversation_id);

  if (conversationError) {
    return res.status(500).json({ error: conversationError.message });
  }

  if (!conversation) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  const isOwner = normalizeWallet(conversation.wallet_address) === sessionWallet;

  if (!isOwner && !isAdmin) {
    return res.status(403).json({ error: "Cannot modify another wallet's conversation" });
  }

  // Customers mark admin replies (and the automated greeting) as read;
  // admins mark customer messages as read.
  const canMarkRead = isAdmin
    ? existingMessage.sender_type === "customer"
    : existingMessage.sender_type === "admin" || existingMessage.sender_type === "system";

  if (canMarkRead && !existingMessage.read_at) {
    const { error } = await supabaseServer
      .from("support_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("id", messageId);

    if (error) {
      return res.status(500).json({ error: error.message });
    }
  }

  return res.status(200).json({ success: true });
};

/**
 * Re-signs a message's attachment URL on demand. The inline thumbnail uses
 * the URL handed back by the list/create endpoints (fine — it's fetched the
 * moment the message renders), but "view full size" is a link a user might
 * click long after that signed URL's TTL has passed (an idle tab, an old
 * message scrolled back to), which fails with a Supabase InvalidJWT/expired
 * error at click time. This endpoint mints a brand new short-lived URL right
 * before it's actually used, so staleness is never possible regardless of
 * how long the message has been sitting on screen.
 */
export const handleGetSupportAttachmentUrl: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string; isAdmin?: boolean } | undefined;
  const sessionWallet = normalizeWallet(auth?.walletAddress);
  const isAdmin = Boolean(auth?.isAdmin);
  const messageId = paramId(req.params.id);

  if (!sessionWallet) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const { data: existingMessage, error: loadError } = await supabaseServer
    .from("support_messages")
    .select("id, conversation_id, attachment_path")
    .eq("id", messageId)
    .maybeSingle();

  if (loadError) {
    return res.status(500).json({ error: loadError.message });
  }

  if (!existingMessage || !existingMessage.attachment_path) {
    return res.status(404).json({ error: "Attachment not found" });
  }

  const { data: conversation, error: conversationError } = await loadConversationById(existingMessage.conversation_id);

  if (conversationError) {
    return res.status(500).json({ error: conversationError.message });
  }

  if (!conversation) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  const isOwner = normalizeWallet(conversation.wallet_address) === sessionWallet;

  if (!isOwner && !isAdmin) {
    return res.status(403).json({ error: "Cannot access another wallet's conversation" });
  }

  const { data, error } = await supabaseServer.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(existingMessage.attachment_path, ATTACHMENT_SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    return res.status(500).json({ error: error?.message || "Failed to sign attachment URL" });
  }

  return res.status(200).json({ url: data.signedUrl });
};

// ---------------------------------------------------------------------------
// Admin endpoints
// ---------------------------------------------------------------------------

const ADMIN_CONVERSATION_PAGE_SIZE = 40;

export const handleAdminListSupportConversations: RequestHandler = async (req, res) => {
  const statusParam = typeof req.query.status === "string" ? req.query.status : undefined;
  const searchParam = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const pageSize = parsePageSize(req.query.limit, ADMIN_CONVERSATION_PAGE_SIZE, MAX_CONVERSATION_PAGE_SIZE);
  const before = parseCursor(req.query.before);

  let query = supabaseServer
    .from("support_conversations")
    .select(CONVERSATION_COLUMNS)
    .order("updated_at", { ascending: false });

  if (statusParam && (CONVERSATION_STATUSES as string[]).includes(statusParam)) {
    query = query.eq("status", statusParam);
  }

  const sanitizedSearch = searchParam.replace(/[(),%]/g, "").slice(0, 100);
  if (sanitizedSearch) {
    query = query.or(
      `wallet_address.ilike.%${sanitizedSearch}%,subject.ilike.%${sanitizedSearch}%,order_id.ilike.%${sanitizedSearch}%`,
    );
  }

  if (before) {
    query = query.lt("updated_at", before);
  }

  const { data, error } = await query.limit(pageSize + 1);

  if (error) {
    if (isMissingTableError(error)) {
      return res.status(200).json({ conversations: [], hasMore: false });
    }
    return res.status(500).json({ error: error.message });
  }

  const rows = data || [];
  const hasMore = rows.length > pageSize;
  const conversations = rows.slice(0, pageSize).map((row) => toConversation(row as ConversationRow));
  await attachLastMessages(conversations);
  await attachUnreadCounts(conversations, ["customer"], conversations.map((c) => c.id));

  return res.status(200).json({ conversations, hasMore });
};

export const handleAdminUpdateSupportConversationStatus: RequestHandler = async (req, res) => {
  const conversationId = paramId(req.params.id);
  const status = req.body?.status as SupportConversationStatus | undefined;

  if (!status || !(CONVERSATION_STATUSES as string[]).includes(status)) {
    return res.status(400).json({ error: "status must be one of 'open', 'pending', 'resolved'" });
  }

  const { data: conversation, error: loadError } = await loadConversationById(conversationId);

  if (loadError) {
    return res.status(500).json({ error: loadError.message });
  }

  if (!conversation) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  const { error } = await supabaseServer.from("support_conversations").update({ status }).eq("id", conversationId);

  if (error) {
    return res.status(500).json({ error: error.message });
  }

  return res.status(200).json({ success: true });
};

export const handleAdminCreateSupportMessage: RequestHandler = async (req, res) => {
  const auth = res.locals.auth as { walletAddress?: string } | undefined;
  const adminWallet = normalizeWallet(auth?.walletAddress);
  const conversationId = paramId(req.params.id);
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";

  if (!message) {
    return res.status(400).json({ error: "Message is required" });
  }

  if (message.length > SUPPORT_MESSAGE_MAX_LENGTH) {
    return res.status(400).json({ error: `Message must be ${SUPPORT_MESSAGE_MAX_LENGTH} characters or fewer` });
  }

  const { data: conversation, error: conversationError } = await loadConversationById(conversationId);

  if (conversationError) {
    return res.status(500).json({ error: conversationError.message });
  }

  if (!conversation) {
    return res.status(404).json({ error: "Conversation not found" });
  }

  if (isRateLimited(`support-message-send:admin:${adminWallet || "unknown"}`, 60, 60 * 1000)) {
    return res.status(429).json({ error: "You're sending messages too quickly. Please slow down." });
  }

  const { data: inserted, error: insertError } = await supabaseServer
    .from("support_messages")
    .insert({
      conversation_id: conversationId,
      sender_type: "admin",
      sender_wallet: adminWallet || null,
      message,
    })
    .select(MESSAGE_COLUMNS)
    .single();

  if (insertError) {
    return res.status(500).json({ error: insertError.message });
  }

  const savedMessage = toMessage(inserted as MessageRow);

  await touchConversation(conversationId);
  await broadcastNewMessage(conversationId, conversation.wallet_address, savedMessage);

  return res.status(201).json({ message: savedMessage });
};
