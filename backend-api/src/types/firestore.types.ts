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
