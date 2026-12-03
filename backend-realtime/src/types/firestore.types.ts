export interface RoomDocument {
  id: string;
  name: string;
  hostId: string;
  hostUsername: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
  participantIds?: string[];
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

export interface RoomActionAck {
  ok: boolean;
  roomId?: string;
  error?: string;
}
