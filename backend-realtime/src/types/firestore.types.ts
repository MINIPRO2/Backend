import { IceServerConfig } from '../config/iceServers';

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

export interface RoomAvDevices {
  audio: boolean;
  video: boolean;
}

export type RoomParticipantRole = 'Anfitrión' | 'Invitado';

export interface JoinRoomPayload {
  roomId: string;
  displayName?: string;
  role?: RoomParticipantRole;
  devices?: Partial<RoomAvDevices>;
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
  roomId?: string;
  signal: unknown;
}

export interface WebRtcOfferPayload {
  to: string;
  roomId?: string;
  offer: unknown;
}

export interface WebRtcAnswerPayload {
  to: string;
  roomId?: string;
  answer: unknown;
}

export interface WebRtcIceCandidatePayload {
  to: string;
  roomId?: string;
  candidate: unknown;
}

export interface RoomAvStateChangePayload {
  roomId?: string;
  audio: boolean;
  video: boolean;
}

export interface MediaStateChangePayload {
  roomId: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing?: boolean;
}

export interface RoomParticipant {
  userId: string;
  uid: string;
  socketId: string;
  username: string | null;
  name: string | null;
  displayName: string;
  avatar: string | null;
  picture: string | null;
  role: RoomParticipantRole;
  isHost: boolean;
  devices: RoomAvDevices;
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
  iceServers?: IceServerConfig[];
  devices?: RoomAvDevices;
  message?: MessageDocument & { senderName: string };
}
