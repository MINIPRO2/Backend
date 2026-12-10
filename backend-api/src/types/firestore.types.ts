export interface PinnedMessage {
  id: string;
  content: string;
  senderUsername: string | null;
  pinnedBy: string;
  pinnedAt: string;
}

export interface RoomMemberProfile {
  uid: string;
  firstName: string;
  lastName: string;
  fullName: string;
  username: string | null;
  avatar: string | null;
  isHost: boolean;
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
