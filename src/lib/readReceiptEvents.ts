// Live "Sent" -> "Read" on your own messages. The open chat window listens once for
// message_read_receipts inserts (already broadcast) and announces the message id here;
// each ReadReceipts marker re-checks only when its own message was read.
const bus = new EventTarget();

export const announceMessageRead = (messageId: string) => {
  bus.dispatchEvent(new CustomEvent('message-read', { detail: messageId }));
};

export const onMessageRead = (messageId: string, cb: () => void): (() => void) => {
  const handler = (e: Event) => {
    if ((e as CustomEvent<string>).detail === messageId) cb();
  };
  bus.addEventListener('message-read', handler);
  return () => bus.removeEventListener('message-read', handler);
};
