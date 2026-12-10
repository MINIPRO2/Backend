export interface PinnedMessage {
  id: string;
  content: string;
  senderUsername: string | null;
  pinnedBy: string;
  pinnedAt: string;
}

export interface RoomDocument {
  id: string;
  name: string;
  hostId: string;
  hostUsername: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
  participantIds?: string[];
  pinnedMessage?: PinnedMessage | null;
}

export interface MessageDocument {
  id: string;
  roomId: string;
  senderId: string | null;
  senderUsername: string | null;
  senderAvatar: string | null;
  content: string;
  createdAt: string;
  authorDeleted?: boolean;
}

export interface AuthenticatedSocketUser {
  uid: string;
  email: string;
  name?: string;
  username?: string;
  avatar?: string;
  picture?: string;
  provider?: string;
}

export interface JoinRoomPayload {
  roomId: string;
  displayName?: string;
}

export interface LeaveRoomPayload {
  roomId: string;
}

export interface ChatMessagePayload {
  roomId: string;
  content: string;
  senderName?: string;
}

export interface ChatTypingPayload {
  roomId: string;
  isTyping: boolean;
}

export interface PinMessagePayload {
  roomId: string;
  message: {
    id: string;
    content: string;
    senderUsername?: string | null;
  } | null;
}

export interface WebRtcSignalPayload {
  targetSocketId: string;
  signal: unknown;
}

export interface MediaStateChangePayload {
  roomId: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
}

export interface RoomParticipant {
  socketId: string;
  uid: string;
  username: string | null;
  name: string | null;
  displayName: string;
  avatar: string | null;
  picture: string | null;
}

export interface RoomParticipantsPayload {
  roomId: string;
  participants: RoomParticipant[];
}

export interface RoomUpdatedPayload {
  roomId: string;
  name: string;
  updatedAt: string;
}

export interface RoomDeletedPayload {
  roomId: string;
  roomName: string;
  message: string;
}

export interface RoomActionAck {
  ok: boolean;
  roomId?: string;
  error?: string;
  participants?: RoomParticipant[];
  message?: MessageDocument & { senderName: string };
}
