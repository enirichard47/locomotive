/**
 * Shared code between client and server
 * Useful to share types between client and server
 * and/or small pure JS functions that can be used on both client and server
 */

/**
 * Example response type for /api/demo
 */
export interface DemoResponse {
  message: string;
}

/**
 * Request type for /api/generate-mockup
 */
export interface GenerateMockupRequest {
  clothingType: string;
  baseColor: string;
  fit: string;
  brandingStyle: string;
  placement: string;
  designPrompt: string;
  price: number;
}

/**
 * Response type for /api/generate-mockup
 */
export interface GenerateMockupResponse {
  success: boolean;
  mockups: {
    front: string;
    back: string;
  };
  /** Id of the saved row in custom_generations — every successful
   * generation is saved automatically. Absent when success is false. */
  generationId?: string;
  error?: string;
  paymentRequired?: boolean;
  remainingTrials?: number | null;
  unlockPriceUsd?: number;
  unlockMessage?: string;
}

/**
 * A saved AI mockup generation (Kitchen / Identity Engineering page),
 * persisted automatically every time a customer generates a design so they
 * can revisit, order, or tweak it later.
 */
export interface CustomGeneration {
  id: string;
  frontImageUrl: string;
  backImageUrl: string;
  clothingType: string;
  baseColor: string;
  fit: string;
  brandingStyle: string;
  placement: string;
  designPrompt: string;
  price: number;
  orderId: string | null;
  createdAt: string;
}

export interface DesignAccessConfirmResponse {
  success: boolean;
  paid: boolean;
  walletAddress?: string;
  whatsappUrl?: string | null;
  error?: string;
}

export interface DeliveryDetails {
  fullName: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface Order {
  id: string;
  walletAddress: string;
  itemName: string;
  collectionName: string;
  image?: string;
  size?: string;
  color: string;
  quantity: number;
  price: number;
  status: "pending" | "processing" | "shipped" | "delivered" | "cancelled";
  createdAt: string;
  estimatedDelivery?: string;
  paymentMethod?: "payment-link";
  deliveryDetails?: DeliveryDetails;
}

export interface OrderListResponse {
  orders: Order[];
}

export interface SupportTicketRequest {
  name: string;
  email: string;
  message: string;
  walletAddress?: string;
}

export interface SupportTicketResponse {
  success: boolean;
  ticketId?: string;
  createdAt?: string;
  error?: string;
}

/**
 * Wallet-authenticated support chat
 */

export type SupportConversationStatus = "open" | "pending" | "resolved";
// "system" is a server-generated automated message (e.g. the "a support
// person will be with you shortly" greeting) — never sent by a real customer
// or admin.
export type SupportSenderType = "customer" | "admin" | "system";

export const SUPPORT_MESSAGE_MAX_LENGTH = 4000;
export const SUPPORT_ATTACHMENT_MAX_SIZE_BYTES = 5 * 1024 * 1024;
export const SUPPORT_ATTACHMENT_ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export interface SupportConversationLastMessage {
  message: string;
  senderType: SupportSenderType;
  createdAt: string;
}

export interface SupportConversation {
  id: string;
  walletAddress: string;
  orderId?: string | null;
  subject?: string | null;
  status: SupportConversationStatus;
  createdAt: string;
  updatedAt: string;
  unreadCount?: number;
  lastMessage?: SupportConversationLastMessage | null;
}

export interface SupportMessage {
  id: string;
  conversationId: string;
  senderType: SupportSenderType;
  senderWallet?: string | null;
  message?: string | null;
  attachmentUrl?: string | null;
  attachmentMimeType?: string | null;
  attachmentSizeBytes?: number | null;
  createdAt: string;
  readAt?: string | null;
}

export interface SupportConversationListResponse {
  conversations: SupportConversation[];
  hasMore: boolean;
}

export interface SupportConversationCreateRequest {
  subject?: string;
  orderId?: string;
  message?: string;
}

export interface SupportConversationCreateResponse {
  conversation: SupportConversation;
}

export interface SupportMessageListResponse {
  messages: SupportMessage[];
  hasMore: boolean;
}

export interface SupportMessageCreateRequest {
  message: string;
}

export interface SupportMessageCreateResponse {
  message: SupportMessage;
}

export interface SupportConversationStatusUpdateRequest {
  status: SupportConversationStatus;
}

/**
 * Supabase Database Types
 * These represent the structure of your Supabase tables
 */

export interface SupabaseUser {
  id: string;
  email?: string;
  walletAddress?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupabaseProduct {
  id: string;
  name: string;
  description?: string;
  price: number;
  image?: string;
  collectionId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupabaseCollection {
  id: string;
  name: string;
  description?: string;
  image?: string;
  createdAt: string;
  updatedAt: string;
}
