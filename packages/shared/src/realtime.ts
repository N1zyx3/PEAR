import type { LinkPreviewDto } from "./link-previews";
import type { MessageAttachmentDto } from "./media";
import type { MessageContent } from "./messages";
import type { NotificationDto } from "./notifications";
import type { PollDto } from "./polls";
import type { SlideDeckDto } from "./slides";

/** Redis channel shared by the web app, worker and realtime service. */
export const REALTIME_CHANNEL = "pear:events";

export const RealtimeEvent = {
  MessageNew: "message:new",
  MessageUpdated: "message:updated",
  MessageDeleted: "message:deleted",
  MessageReaction: "message:reaction",
  ChatRead: "chat:read",
  ChatUpdated: "chat:updated",
  Typing: "typing",
  Presence: "presence:update",
  NotificationNew: "notification:new",
  NotificationRead: "notification:read",
  ReminderFired: "reminder:fired",
  PollUpdated: "poll:updated",
  LinkPreviewUpdated: "link-preview:updated",
  MemberBanned: "member:banned",
} as const;

export type RealtimeEventName = (typeof RealtimeEvent)[keyof typeof RealtimeEvent];

export interface MessageAuthorDto {
  id: string;
  username: string | null;
  displayName: string | null;
  name: string;
  image: string | null;
}

export interface MessageReactionDto {
  emoji: string;
  count: number;
  me: boolean;
}

export interface MessageReplyPreviewDto {
  id: string;
  authorId: string;
  authorName: string;
  preview: string;
  deleted: boolean;
}

/** Wire shape of a message, identical over tRPC and Socket.IO. */
export interface MessageDto {
  id: string;
  chatId: string;
  authorId: string;
  type: "TEXT" | "SYSTEM" | "SLIDES" | "POLL" | "REMINDER";
  content: MessageContent;
  contentText: string;
  attachments: MessageAttachmentDto[];
  clientId: string | null;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  pinnedAt: string | null;
  scheduledFor: string | null;
  sentAt: string | null;
  author: MessageAuthorDto;
  replyTo: MessageReplyPreviewDto | null;
  reactions: MessageReactionDto[];
  /** Present on `Message.type = POLL` messages. */
  poll: PollDto | null;
  /** Present on `Message.type = SLIDES` messages. */
  slideDeck: SlideDeckDto | null;
  /** First safe URL in the message, fetched by the worker. */
  linkPreview: LinkPreviewDto | null;
}

export interface RealtimeEnvelope<T = unknown> {
  room: string;
  event: RealtimeEventName;
  payload: T;
}

export interface MessageNewPayload {
  chatId: string;
  message: MessageDto;
}

export interface MessageUpdatedPayload {
  chatId: string;
  message: MessageDto;
}

export interface MessageDeletedPayload {
  chatId: string;
  messageId: string;
  deletedAt: string;
}

export interface MessageReactionPayload {
  chatId: string;
  messageId: string;
  reactions: MessageReactionDto[];
  userId: string;
  emoji: string;
}

export interface ChatReadPayload {
  chatId: string;
  userId: string;
  messageId: string;
  lastReadAt: string;
}

export interface ChatUpdatedPayload {
  chatId: string;
}

export interface TypingPayload {
  chatId: string;
  userId: string;
  author: MessageAuthorDto;
  isTyping: boolean;
}

export interface PresencePayload {
  userIds: string[];
}

export interface NotificationNewPayload {
  notification: NotificationDto;
}

export interface NotificationReadPayload {
  notificationIds: string[];
  readAt: string;
}

export interface PollUpdatedPayload {
  chatId: string;
  messageId: string;
  poll: PollDto;
}

export interface LinkPreviewUpdatedPayload {
  chatId: string;
  messageId: string;
  preview: LinkPreviewDto | null;
}

export interface ReminderFiredPayload {
  reminderId: string;
  messageId: string | null;
  chatId: string | null;
  note: string | null;
  remindAt: string;
}

export interface MemberBannedPayload {
  userId: string;
  membershipId: string;
  reason: string | null;
}

export interface SocketAuthTokenPayload {
  userId: string;
  membershipId: string;
  workspaceId: string;
  exp: number;
}

export function chatRoom(chatId: string): string {
  return `chat:${chatId}`;
}

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function workspaceRoom(workspaceId: string): string {
  return `workspace:${workspaceId}`;
}
