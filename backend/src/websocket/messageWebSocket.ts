import { IncomingMessage } from 'http';
import jwt from 'jsonwebtoken';
import { WebSocket, WebSocketServer } from 'ws';
import { config } from '../config';
import { MessageService } from '../services';
import { JwtPayload } from '../types';

interface AuthenticatedWebSocket extends WebSocket {
  userId?: string;
}

const clients = new Map<string, Set<AuthenticatedWebSocket>>();

const send = (socket: WebSocket, payload: object) => {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
};

const broadcastToUsers = (userIds: Array<string | undefined>, payload: object) => {
  const uniqueIds = new Set(userIds.filter((id): id is string => Boolean(id)));
  uniqueIds.forEach((userId) => {
    clients.get(userId)?.forEach((socket) => send(socket, payload));
  });
};

const authenticate = (request: IncomingMessage): JwtPayload | null => {
  try {
    const requestUrl = new URL(request.url || '/', 'http://localhost');
    const token = requestUrl.searchParams.get('token');
    if (!token) return null;
    return jwt.verify(token, config.jwt.secret) as JwtPayload;
  } catch {
    return null;
  }
};

export const createMessageWebSocketServer = (server: import('http').Server) => {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const requestUrl = new URL(request.url || '/', 'http://localhost');
    if (requestUrl.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    const user = authenticate(request);
    if (!user) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (webSocket) => {
      wss.emit('connection', webSocket, request, user);
    });
  });

  wss.on('connection', (webSocket: AuthenticatedWebSocket, _request: IncomingMessage, user: JwtPayload) => {
    webSocket.userId = user.userId;
    const userClients = clients.get(user.userId) || new Set<AuthenticatedWebSocket>();
    userClients.add(webSocket);
    clients.set(user.userId, userClients);
    send(webSocket, { event: 'connected', user_id: user.userId });

    webSocket.on('message', async (raw) => {
      try {
        const payload = JSON.parse(raw.toString());
        switch (payload.action) {
          case 'send_message': {
            const message = await MessageService.sendMessage({
              sender_id: user.userId,
              receiver_id: payload.receiver_id,
              content: payload.content,
            });
            broadcastToUsers([message.sender_id, message.receiver_id], { event: 'message_created', message });
            break;
          }
          case 'edit_message': {
            const message = await MessageService.editMessage(Number(payload.message_id), user.userId, payload.content);
            broadcastToUsers([message.sender_id, message.receiver_id], { event: 'message_updated', message });
            break;
          }
          case 'delete_message': {
            const message = await MessageService.getMessageById(Number(payload.message_id));
            await MessageService.deleteMessage(message.id, user.userId);
            broadcastToUsers([message.sender_id, message.receiver_id], {
              event: 'message_deleted',
              message_id: message.id,
            });
            break;
          }
          case 'mark_conversation_read': {
            await MessageService.markConversationAsRead(user.userId, payload.other_user_id);
            broadcastToUsers([user.userId, payload.other_user_id], {
              event: 'conversation_read',
              reader_id: user.userId,
              other_user_id: payload.other_user_id,
            });
            break;
          }
          default:
            send(webSocket, { event: 'error', message: 'Unknown action' });
        }
      } catch (error: any) {
        send(webSocket, { event: 'error', message: error?.message || 'WebSocket request failed' });
      }
    });

    webSocket.on('close', () => {
      const userClients = webSocket.userId ? clients.get(webSocket.userId) : undefined;
      userClients?.delete(webSocket);
      if (userClients?.size === 0 && webSocket.userId) clients.delete(webSocket.userId);
    });
  });

  return wss;
};
