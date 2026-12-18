import { interval, merge, EMPTY, queueScheduler, Subject, switchMap } from 'rxjs';

import { ConnectionEvent, ConnectionStatus, SoundcraftUIOptions } from './types';

function completion() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

type ConnectionAttempt = {
  opening?: ReturnType<typeof completion>;
  socket?: WebSocket;
  retry?: ReturnType<typeof setTimeout>;
  opened: boolean;
  queued: string[];
};

export class MixerConnection {
  private attempt?: ConnectionAttempt;
  private closing?: ReturnType<typeof completion>;
  private _status = ConnectionStatus.Close;
  private statusSubject$ = new Subject<ConnectionEvent>();
  private outboundSubject$ = new Subject<string>();
  private inboundSubject$ = new Subject<string>();

  /** Connection status stream */
  status$ = this.statusSubject$.asObservable();

  get status() {
    return this._status;
  }

  /** All outbound messages (from client to mixer) */
  outbound$ = this.outboundSubject$.asObservable();

  /** All inbound messages (from mixer to client) */
  inbound$ = this.inboundSubject$.asObservable();

  /** Combined stream of inbound and outbound messages */
  allMessages$ = merge(this.outbound$, this.inbound$);

  constructor(private readonly options: SoundcraftUIOptions) {
    this.status$
      .pipe(switchMap(event => (event.type === ConnectionStatus.Open ? interval(1000) : EMPTY)))
      .subscribe(() => this.outboundSubject$.next('ALIVE'));

    this.outbound$.subscribe(message => {
      const attempt = this.attempt;
      if (!attempt) return;
      if (attempt.opened && attempt.socket && !attempt.queued.length) {
        attempt.socket.send(`3:::${message}`);
      } else {
        attempt.queued.push(message);
      }
    });
  }

  private report(event: ConnectionEvent) {
    queueScheduler.schedule(() => {
      this._status = event.type;
      this.statusSubject$.next(event);
    });
  }

  private openSocket(attempt: ConnectionAttempt, type: ConnectionStatus) {
    if (this.attempt !== attempt) return;
    this.report({ type });
    // Let every observer see the transition before constructing the socket.
    queueScheduler.schedule(() => {
      if (this.attempt === attempt) this.attachSocket(attempt);
    });
  }

  private attachSocket(attempt: ConnectionAttempt) {
    const Ctor = this.options.webSocketCtor ?? WebSocket;
    let socket: WebSocket;
    try {
      socket = new Ctor(`ws://${this.options.targetIP}`);
    } catch (payload) {
      this.report({ type: ConnectionStatus.Error, payload });
      this.handleClose(attempt, false);
      return;
    }
    attempt.socket = socket;
    const ownsSocket = () => this.attempt === attempt && attempt.socket === socket;

    socket.onopen = () => {
      if (!ownsSocket()) return;
      attempt.opened = true;
      attempt.opening?.resolve();
      attempt.opening = undefined;
      this.report({ type: ConnectionStatus.Open });
      for (const message of attempt.queued) {
        if (!ownsSocket()) break;
        socket.send(`3:::${message}`);
      }
      attempt.queued.length = 0;
    };
    socket.onmessage = ({ data }) => {
      if (!ownsSocket() || typeof data !== 'string' || !data.startsWith('3:::')) return;
      const message = data.slice(4);
      if (!message.includes('\n')) {
        this.inboundSubject$.next(message);
        return;
      }
      for (const line of message.split('\n')) {
        if (!ownsSocket()) break;
        this.inboundSubject$.next(line);
      }
    };
    socket.onerror = payload => {
      if (!ownsSocket()) return;
      attempt.opened = false;
      this.report({ type: ConnectionStatus.Error, payload });
    };
    socket.onclose = event => {
      if (ownsSocket()) this.handleClose(attempt, event.wasClean);
    };
  }

  private handleClose(attempt: ConnectionAttempt, clean: boolean) {
    if (this.attempt !== attempt) return;
    attempt.socket = undefined;
    attempt.opened = false;
    attempt.queued.length = 0;
    if (clean) {
      this.attempt = undefined;
      attempt.opening?.reject(
        new DOMException('The socket closed before opening.', 'NetworkError'),
      );
    } else {
      attempt.retry = setTimeout(
        () => this.openSocket(attempt, ConnectionStatus.Reconnecting),
        2000,
      );
    }
    this.report({ type: ConnectionStatus.Close });
  }

  private start(attempt: ConnectionAttempt, closing?: Promise<void>, delayMs = 0) {
    const start = () => {
      if (this.attempt !== attempt) return;
      if (delayMs) {
        attempt.retry = setTimeout(
          () => this.openSocket(attempt, ConnectionStatus.Opening),
          delayMs,
        );
      } else {
        this.openSocket(attempt, ConnectionStatus.Opening);
      }
    };
    if (closing) void closing.then(start);
    else start();
  }

  /** Open a connection, or wait for the one already in progress. */
  connect(): Promise<void> {
    const current = this.attempt;
    if (current?.opened && current.socket?.readyState === current.socket?.OPEN) {
      return Promise.resolve();
    }
    if (current) return (current.opening ??= completion()).promise;

    const opening = completion();
    const attempt = { opening, opened: false, queued: [] };
    this.attempt = attempt;
    this.start(attempt, this.closing?.promise);
    return opening.promise;
  }

  private replaceAttempt(next?: ConnectionAttempt): Promise<void> | undefined {
    const previous = this.attempt;
    this.attempt = next;
    if (!previous) return this.closing?.promise;

    clearTimeout(previous.retry);
    previous.queued.length = 0;
    previous.opening?.reject(
      new DOMException('The connection attempt was cancelled.', 'AbortError'),
    );

    const socket = previous.socket;
    if (!socket) {
      if (!this.closing && this.status !== ConnectionStatus.Close) {
        this.report({ type: ConnectionStatus.Close });
      }
      return this.closing?.promise;
    }

    const closing = completion();
    this.closing = closing;
    const finish = () => {
      if (this.closing !== closing) return;
      this.closing = undefined;
      closing.resolve();
      this.report({ type: ConnectionStatus.Close });
    };
    // Register before requesting close, including for a synchronous transport.
    socket.onclose = finish;
    this.report({ type: ConnectionStatus.Closing });
    if (socket.readyState === socket.CLOSED) finish();
    else socket.close();
    return closing.promise;
  }

  /** Cancel any opening or retry, then wait for the owned socket to close. */
  disconnect(): Promise<void> {
    return this.replaceAttempt() ?? Promise.resolve();
  }

  /** Close and wait one second before starting a fresh connection attempt. */
  reconnect(): Promise<void> {
    const opening = completion();
    const attempt = { opening, opened: false, queued: [] };
    const closing = this.replaceAttempt(attempt);
    this.start(attempt, closing, 1000);
    return opening.promise;
  }

  /**
   * Send command to the mixer
   * @param msg Message to send, e.g. `SETD^i.2.mute^1`
   */
  sendMessage(msg: string) {
    this.outboundSubject$.next(msg);
  }

  /**
   * Send a `SETD` command to the mixer.
   * `SETD` messages carry numeric (data) values, e.g. fader levels, mute states or gains.
   * @param path Parameter path, e.g. `i.2.mute`
   * @param value Numeric value to set
   */
  setd(path: string, value: number) {
    this.sendMessage(`SETD^${path}^${value}`);
  }

  /**
   * Send a `SETD` command with a boolean (on/off) value to the mixer.
   * The boolean is converted to the numeric `0`/`1` the protocol expects.
   * @param path Parameter path, e.g. `i.2.mute`
   * @param value Boolean value to set
   */
  setdBool(path: string, value: boolean) {
    this.sendMessage(`SETD^${path}^${Number(value)}`);
  }

  /**
   * Send a `SETS` command to the mixer.
   * `SETS` messages carry string values, e.g. channel names.
   * @param path Parameter path, e.g. `i.2.name`
   * @param value String value to set
   */
  sets(path: string, value: string) {
    this.sendMessage(`SETS^${path}^${value}`);
  }
}
