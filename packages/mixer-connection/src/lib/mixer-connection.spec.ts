import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { filter } from 'rxjs';
import { MixerConnection } from './mixer-connection';
import { ConnectionStatus } from './types';
import { MockWebSocket } from './utils/mock-websocket';

describe('MixerConnection', () => {
  let conn: MixerConnection;
  let wsMock: MockWebSocket;
  let capturedSockets: number;

  beforeEach(() => {
    vi.useFakeTimers();
    capturedSockets = 0;

    const WebSocketCtor = MockWebSocket.withCapture(instance => {
      wsMock = instance;
      capturedSockets += 1;
    });

    conn = new MixerConnection({
      targetIP: '192.168.1.1',
      webSocketCtor: WebSocketCtor as unknown as typeof WebSocket,
    });
  });

  afterEach(() => vi.useRealTimers());

  describe('constructor', () => {
    it('should have initial status Close', () => {
      expect(conn.status).toBe(ConnectionStatus.Close);
    });
  });

  describe('connect()', () => {
    it('should emit Opening status', () => {
      let status: ConnectionStatus | undefined;
      conn.status$.subscribe(e => (status = e.type));

      conn.connect();

      expect(status).toBe(ConnectionStatus.Opening);
    });

    it('should create WebSocket with correct URL', () => {
      conn.connect();

      expect(wsMock.url).toBe('ws://192.168.1.1');
    });

    describe('when connected', () => {
      beforeEach(async () => {
        const connectPromise = conn.connect();
        wsMock.simulateOpen();
        await connectPromise;
      });

      it('should emit Open status', () => {
        expect(conn.status).toBe(ConnectionStatus.Open);
      });

      it('should emit inbound messages with 3::: prefix stripped', () => {
        const messages: string[] = [];
        conn.inbound$.subscribe(msg => messages.push(msg));

        wsMock.simulateMessage('3:::SETD^i.0.mix^0.5');

        expect(messages).toEqual(['SETD^i.0.mix^0.5']);
      });

      it('should ignore messages without 3::: prefix', () => {
        const messages: string[] = [];
        conn.inbound$.subscribe(msg => messages.push(msg));

        wsMock.simulateMessage('2::');
        wsMock.simulateMessage('1::');

        expect(messages).toEqual([]);
      });

      it('should split multi-line messages into separate emissions', () => {
        const messages: string[] = [];
        conn.inbound$.subscribe(msg => messages.push(msg));

        wsMock.simulateMessage('3:::SETD^i.0.mix^0.5\nSETD^i.1.mix^0.8');

        expect(messages).toEqual(['SETD^i.0.mix^0.5', 'SETD^i.1.mix^0.8']);
      });
    });

    describe('when connect() is called multiple times', () => {
      it('should resolve immediately when already connected', async () => {
        const connectPromise = conn.connect();
        wsMock.simulateOpen();
        await connectPromise;

        // must resolve without another open event
        await conn.connect();

        expect(conn.status).toBe(ConnectionStatus.Open);
      });

      it('should not process inbound messages twice after a duplicate connect()', async () => {
        const connectPromise = conn.connect();
        wsMock.simulateOpen();
        await connectPromise;

        await conn.connect();

        const messages: string[] = [];
        conn.inbound$.subscribe(msg => messages.push(msg));
        wsMock.simulateMessage('3:::SETD^i.0.mix^0.5');

        expect(messages).toEqual(['SETD^i.0.mix^0.5']);
      });

      it('should share the connection attempt when called while opening', async () => {
        const first = conn.connect();
        const second = conn.connect();

        wsMock.simulateOpen();
        await first;
        await second;

        const messages: string[] = [];
        conn.inbound$.subscribe(msg => messages.push(msg));
        wsMock.simulateMessage('3:::SETD^i.0.mix^0.5');

        expect(messages).toEqual(['SETD^i.0.mix^0.5']);
      });

      it('should connect again after disconnect', async () => {
        const first = conn.connect();
        wsMock.simulateOpen();
        await first;

        conn.disconnect();

        const second = conn.connect();
        wsMock.simulateOpen();
        await second;

        const messages: string[] = [];
        conn.inbound$.subscribe(msg => messages.push(msg));
        wsMock.simulateMessage('3:::SETD^i.0.mix^0.5');

        expect(messages).toEqual(['SETD^i.0.mix^0.5']);
      });
    });
  });

  describe('connection cancellation', () => {
    it('cancels the shared opening and waits for a handshaking socket to close', async () => {
      const first = conn.connect();
      const second = conn.connect();
      const cancelled = Promise.allSettled([first, second]);
      const socket = wsMock;
      socket.close.mockImplementation(() => {
        socket.readyState = MockWebSocket.CLOSING;
      });
      const closed = vi.fn();
      const stopping = conn.disconnect().then(closed);
      const repeated = conn.disconnect();

      expect(socket.close).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(closed).not.toHaveBeenCalled();
      socket.simulateClose();
      await Promise.all([stopping, repeated]);
      expect(await cancelled).toMatchObject([
        { status: 'rejected', reason: { name: 'AbortError' } },
        { status: 'rejected', reason: { name: 'AbortError' } },
      ]);
      expect(conn.status).toBe(ConnectionStatus.Close);
    });

    it('cancels reentrantly from OPENING before constructing the socket', async () => {
      const openingObserver = conn.status$.subscribe(event => {
        if (event.type === ConnectionStatus.Opening) void conn.disconnect();
      });
      const statuses: ConnectionStatus[] = [];
      const statusObserver = conn.status$.subscribe(event => statuses.push(event.type));
      const result = await Promise.allSettled([conn.connect()]);
      openingObserver.unsubscribe();
      statusObserver.unsubscribe();
      expect(statuses).toEqual([ConnectionStatus.Opening, ConnectionStatus.Close]);
      expect(result).toMatchObject([{ status: 'rejected', reason: { name: 'AbortError' } }]);
      expect(capturedSockets).toBe(0);
      expect(conn.status).toBe(ConnectionStatus.Close);
    });

    it('waits for the previous CLOSE and ignores late callbacks and queued messages', async () => {
      const first = conn.connect();
      const cancelled = Promise.allSettled([first]);
      const oldSocket = wsMock;
      const lateOpen = oldSocket.onopen;
      const lateMessage = oldSocket.onmessage;
      const lateError = oldSocket.onerror;
      const lateClose = oldSocket.onclose;
      oldSocket.close.mockImplementation(() => {
        oldSocket.readyState = MockWebSocket.CLOSING;
      });
      conn.sendMessage('old frame');

      const stop = conn.disconnect();
      const next = conn.connect();
      expect(wsMock).toBe(oldSocket);
      oldSocket.simulateClose();
      await stop;

      expect(wsMock).not.toBe(oldSocket);
      const inbound = vi.fn();
      conn.inbound$.subscribe(inbound);
      lateOpen?.(new Event('open'));
      lateError?.(new Event('error'));
      lateClose?.(new CloseEvent('close'));
      lateMessage?.(new MessageEvent('message', { data: '3:::late' }));
      expect(conn.status).toBe(ConnectionStatus.Opening);
      expect(inbound).not.toHaveBeenCalled();
      wsMock.simulateOpen();
      await next;
      expect(wsMock.send).not.toHaveBeenCalled();
      expect(await cancelled).toMatchObject([
        { status: 'rejected', reason: { name: 'AbortError' } },
      ]);
      await conn.disconnect();
    });

    it('cancels automatic retry from a CLOSE observer', async () => {
      const result = Promise.allSettled([conn.connect()]);
      const oldSocket = wsMock;
      conn.status$.subscribe(event => {
        if (event.type === ConnectionStatus.Close) void conn.disconnect();
      });
      oldSocket.simulateClose();

      await vi.advanceTimersByTimeAsync(4000);
      expect(wsMock).toBe(oldSocket);
      expect(await result).toMatchObject([{ status: 'rejected', reason: { name: 'AbortError' } }]);
    });

    it('keeps waiting across a normal automatic retry', async () => {
      const first = conn.connect();
      const oldSocket = wsMock;
      oldSocket.simulateClose();
      const second = conn.connect();
      expect(second).toBe(first);

      await vi.advanceTimersByTimeAsync(1999);
      expect(wsMock).toBe(oldSocket);
      await vi.advanceTimersByTimeAsync(1);
      expect(wsMock).not.toBe(oldSocket);
      expect(conn.status).toBe(ConnectionStatus.Reconnecting);
      wsMock.simulateOpen();
      await first;
      await conn.disconnect();
    });

    it('cancels the explicit reconnect delay and allows a new connection', async () => {
      const first = conn.connect();
      wsMock.simulateOpen();
      await first;
      const oldSocket = wsMock;
      const result = Promise.allSettled([conn.reconnect()]);
      await conn.disconnect();

      await vi.advanceTimersByTimeAsync(4000);
      expect(wsMock).toBe(oldSocket);
      expect(await result).toMatchObject([{ status: 'rejected', reason: { name: 'AbortError' } }]);
      const next = conn.connect();
      wsMock.simulateOpen();
      await next;
      await conn.disconnect();
    });
  });

  describe('sendMessage()', () => {
    it('should emit on outbound$', () => {
      const messages: string[] = [];
      conn.outbound$.subscribe(msg => messages.push(msg));

      conn.sendMessage('SETD^m.mix^0.5');

      expect(messages).toEqual(['SETD^m.mix^0.5']);
    });

    it('should emit on allMessages$', () => {
      const messages: string[] = [];
      conn.allMessages$.subscribe(msg => messages.push(msg));

      conn.sendMessage('SETD^m.mix^0.5');

      expect(messages).toEqual(['SETD^m.mix^0.5']);
    });

    it('should send message through the WebSocket', async () => {
      const connectPromise = conn.connect();
      wsMock.simulateOpen();
      await connectPromise;

      conn.sendMessage('SETD^m.mix^0.5');

      expect(wsMock.send).toHaveBeenCalledWith('3:::SETD^m.mix^0.5');
    });
  });

  describe('setd()', () => {
    it('should send a SETD message with the numeric value', () => {
      conn.sendMessage = vi.fn();

      conn.setd('m.mix', 0.5);

      expect(conn.sendMessage).toHaveBeenCalledWith('SETD^m.mix^0.5');
    });
  });

  describe('sets()', () => {
    it('should send a SETS message with the string value', () => {
      conn.sendMessage = vi.fn();

      conn.sets('i.0.name', 'Vocals');

      expect(conn.sendMessage).toHaveBeenCalledWith('SETS^i.0.name^Vocals');
    });
  });

  describe('setdBool()', () => {
    it('should send a SETD message with 1 for true', () => {
      conn.sendMessage = vi.fn();

      conn.setdBool('i.0.mute', true);

      expect(conn.sendMessage).toHaveBeenCalledWith('SETD^i.0.mute^1');
    });

    it('should send a SETD message with 0 for false', () => {
      conn.sendMessage = vi.fn();

      conn.setdBool('i.0.mute', false);

      expect(conn.sendMessage).toHaveBeenCalledWith('SETD^i.0.mute^0');
    });
  });

  describe('disconnect()', () => {
    beforeEach(async () => {
      const connectPromise = conn.connect();
      wsMock.simulateOpen();
      await connectPromise;
    });

    it('should call close() on the WebSocket', () => {
      conn.disconnect();

      expect(wsMock.close).toHaveBeenCalled();
    });

    it('should emit Closing and Close status', () => {
      const statuses: ConnectionStatus[] = [];
      conn.status$.subscribe(e => statuses.push(e.type));

      conn.disconnect();

      expect(statuses).toContain(ConnectionStatus.Closing);
      expect(statuses).toContain(ConnectionStatus.Close);
    });
  });

  describe('keepalive', () => {
    beforeEach(async () => {
      const connectPromise = conn.connect();
      wsMock.simulateOpen();
      await connectPromise;
    });

    it('should send ALIVE messages every 1000ms after connection opens', async () => {
      const aliveMessages: string[] = [];
      conn.outbound$.pipe(filter(msg => msg === 'ALIVE')).subscribe(msg => aliveMessages.push(msg));

      await vi.advanceTimersByTimeAsync(3000);

      expect(aliveMessages.length).toBe(3);
    });

    it('should stop keepalive after disconnect', async () => {
      const aliveMessages: string[] = [];
      conn.outbound$.pipe(filter(msg => msg === 'ALIVE')).subscribe(msg => aliveMessages.push(msg));

      await vi.advanceTimersByTimeAsync(2000);
      expect(aliveMessages.length).toBe(2);

      conn.disconnect();

      await vi.advanceTimersByTimeAsync(3000);
      expect(aliveMessages.length).toBe(2);
    });
  });
});
