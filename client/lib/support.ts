import type {
  SupportConversation,
  SupportConversationCreateRequest,
  SupportConversationStatus,
  SupportMessage,
} from "@shared/api";
import { apiFetch, ensureOk } from "./storefront";
import { supabase } from "./supabase";

export const SUPPORT_MESSAGE_MAX_LENGTH = 4000;
export const SUPPORT_ATTACHMENT_MAX_SIZE_BYTES = 5 * 1024 * 1024;
export const SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const parseJson = async <T,>(response: Response): Promise<T> => {
  const text = await response.text();
  if (!text) {
    return {} as T;
  }
  return JSON.parse(text) as T;
};

export interface ConversationPage {
  conversations: SupportConversation[];
  hasMore: boolean;
}

export interface MessagePage {
  messages: SupportMessage[];
  hasMore: boolean;
}

export interface PageCursor {
  before?: string;
}

export const getSupportConversations = async (cursor: PageCursor = {}): Promise<ConversationPage> => {
  const params = new URLSearchParams();
  if (cursor.before) {
    params.set("before", cursor.before);
  }
  const query = params.toString();
  const response = await apiFetch(`/api/support/conversations${query ? `?${query}` : ""}`, {
    credentials: "include",
  });
  await ensureOk(response, "Failed to load conversations");
  const payload = await parseJson<Partial<ConversationPage>>(response);
  return { conversations: payload.conversations || [], hasMore: Boolean(payload.hasMore) };
};

export const createSupportConversation = async (
  request: SupportConversationCreateRequest,
): Promise<SupportConversation> => {
  const response = await apiFetch("/api/support/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
    credentials: "include",
  });
  await ensureOk(response, "Failed to start conversation");
  const payload = await parseJson<{ conversation: SupportConversation }>(response);
  return payload.conversation;
};

export const getSupportMessages = async (conversationId: string, cursor: PageCursor = {}): Promise<MessagePage> => {
  const params = new URLSearchParams();
  if (cursor.before) {
    params.set("before", cursor.before);
  }
  const query = params.toString();
  const response = await apiFetch(
    `/api/support/conversations/${encodeURIComponent(conversationId)}/messages${query ? `?${query}` : ""}`,
    { credentials: "include" },
  );
  await ensureOk(response, "Failed to load messages");
  const payload = await parseJson<Partial<MessagePage>>(response);
  return { messages: payload.messages || [], hasMore: Boolean(payload.hasMore) };
};

export const sendSupportMessage = async (conversationId: string, message: string): Promise<SupportMessage> => {
  const response = await apiFetch(`/api/support/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
    credentials: "include",
  });
  await ensureOk(response, "Failed to send message");
  const payload = await parseJson<{ message: SupportMessage }>(response);
  return payload.message;
};

const uploadAttachment = async (endpoint: string, file: File, caption?: string): Promise<SupportMessage> => {
  if (!SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES.includes(file.type)) throw new Error("Unsupported image type. Use JPEG, PNG, WebP, or GIF.");
  if (!file.size || file.size > SUPPORT_ATTACHMENT_MAX_SIZE_BYTES) throw new Error("Image must be 5MB or smaller.");
  const prepare = await apiFetch(`${endpoint}/prepare`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: file.type, size: file.size }),
    credentials: "include",
  });
  await ensureOk(prepare, "Failed to prepare image upload");
  const signed = await parseJson<{ path: string; token: string; messageId: string; mimeType: string; size: number }>(prepare);
  const { error: uploadError } = await supabase.storage.from("support-attachments").uploadToSignedUrl(signed.path, signed.token, file, {
    contentType: file.type,
    upsert: false,
  });
  if (uploadError) throw new Error(`Failed to upload image: ${uploadError.message}`);
  const response = await apiFetch(`${endpoint}/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...signed, message: caption?.trim() || undefined }),
    credentials: "include",
  });
  await ensureOk(response, "Failed to save uploaded image");
  const payload = await parseJson<{ message: SupportMessage }>(response);
  return payload.message;
};

export const uploadSupportAttachment = (conversationId: string, file: File, caption?: string): Promise<SupportMessage> =>
  uploadAttachment(`/api/support/conversations/${encodeURIComponent(conversationId)}/attachment`, file, caption);

export const updateSupportConversationStatus = async (
  conversationId: string,
  status: SupportConversationStatus,
): Promise<void> => {
  const response = await apiFetch(`/api/support/conversations/${encodeURIComponent(conversationId)}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
    credentials: "include",
  });
  await ensureOk(response, "Failed to update conversation status");
};

export const markSupportMessageRead = async (messageId: string): Promise<void> => {
  const response = await apiFetch(`/api/support/messages/${encodeURIComponent(messageId)}/read`, {
    method: "PATCH",
    credentials: "include",
  });
  await ensureOk(response, "Failed to mark message as read");
};

// The URL handed back with a message is only valid for a short window — get
// a fresh one right before actually opening an attachment, since the one
// embedded in the message may have expired if it's sat on screen a while.
export const getFreshSupportAttachmentUrl = async (messageId: string): Promise<string> => {
  const response = await apiFetch(`/api/support/messages/${encodeURIComponent(messageId)}/attachment-url`, {
    credentials: "include",
  });
  await ensureOk(response, "Failed to load image");
  const payload = await parseJson<{ url?: string }>(response);
  if (!payload.url) {
    throw new Error("Failed to load image");
  }
  return payload.url;
};

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export interface AdminSupportConversationFilters {
  status?: SupportConversationStatus | "all";
  search?: string;
  before?: string;
}

export const getAdminSupportConversations = async (
  filters: AdminSupportConversationFilters = {},
): Promise<ConversationPage> => {
  const params = new URLSearchParams();
  if (filters.status && filters.status !== "all") {
    params.set("status", filters.status);
  }
  if (filters.search?.trim()) {
    params.set("search", filters.search.trim());
  }
  if (filters.before) {
    params.set("before", filters.before);
  }

  const query = params.toString();
  const response = await apiFetch(`/api/admin/support/conversations${query ? `?${query}` : ""}`, {
    credentials: "include",
  });
  await ensureOk(response, "Failed to load conversations");
  const payload = await parseJson<Partial<ConversationPage>>(response);
  return { conversations: payload.conversations || [], hasMore: Boolean(payload.hasMore) };
};

export const adminUpdateSupportConversationStatus = async (
  conversationId: string,
  status: SupportConversationStatus,
): Promise<void> => {
  const response = await apiFetch(`/api/admin/support/conversations/${encodeURIComponent(conversationId)}/status`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
    credentials: "include",
  });
  await ensureOk(response, "Failed to update conversation status");
};

export const adminSendSupportMessage = async (conversationId: string, message: string): Promise<SupportMessage> => {
  const response = await apiFetch(`/api/admin/support/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
    credentials: "include",
  });
  await ensureOk(response, "Failed to send message");
  const payload = await parseJson<{ message: SupportMessage }>(response);
  return payload.message;
};

export const adminUploadSupportAttachment = (conversationId: string, file: File, caption?: string): Promise<SupportMessage> =>
  uploadAttachment(`/api/admin/support/conversations/${encodeURIComponent(conversationId)}/attachment`, file, caption);
