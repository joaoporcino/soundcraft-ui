---
sidebar_position: 1
---

# Initialization and connection

To get started, you need an instance of the `SoundcraftUI` class.
It must be initialized with the IP address of the mixer. This can be done by either directly passing the mixer IP as a parameter or by using an options object.
After this, the `SoundcraftUI` instance offers three methods to control the connection.

```ts
import { SoundcraftUI } from 'soundcraft-ui-connection';

const conn = new SoundcraftUI(mixerIP);
// OR
const conn = new SoundcraftUI({ targetIP: mixerIP });

await conn.connect(); // open connection

await conn.disconnect(); // close connection
await conn.reconnect(); // close connection and reconnect after timeout
```

All three methods return a `Promise<void>`. Handle rejection when starting a
connection that the caller may cancel.

- `connect()` resolves when the owned socket opens. Concurrent calls during
  opening or an automatic retry wait for the same attempt. When the socket is
  already open, another call resolves immediately.
- `disconnect()` cancels the pending opening or retry. Callers waiting for
  that opening receive a rejection with name `AbortError`. The disconnect
  promise resolves when there is no socket or after the owned socket closes,
  including a socket still handshaking. Repeated calls share the same close.
- `reconnect()` cancels the previous attempt and starts a new one one second
  after closing. An explicit disconnect also cancels this scheduled opening.

A transport error is reported on `status$`. An abnormal close can retry after
two seconds while the attempt still belongs to the connection. Closing before
opening without a retry rejects the waiting call. Cancellation stops retries,
discards queued messages from that attempt and ignores its late callbacks.
Messages sent without an active attempt are not queued. A new
connection waits for any prior close and can only resolve on its own `OPEN`.
Cancellation from inside an `OPENING` callback also prevents socket creation.
Status observers receive the opening and closing transitions in order, even
when an observer cancels during notification.

`SoundcraftUI.connect()` and `SoundcraftUI.reconnect()` additionally wait for
initial mixer parameters after the transport opens. To observe the transport
phase directly, use `SoundcraftUI.conn`.
