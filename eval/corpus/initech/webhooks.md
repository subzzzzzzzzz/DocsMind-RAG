# Webhooks

## Event delivery

Events are delivered with at least once semantics. Your endpoint must reply with a 2xx status within ten seconds or the delivery is retried.

## Signature verification

Each webhook carries an X-Signature header: an HMAC SHA-256 of the raw body using your signing secret. Compare it in constant time.

## Retry schedule

Failed deliveries are retried after 1 minute, 10 minutes and 1 hour. After the third failure the event is marked dead and can be replayed from the console.

## Sandbox environment

Use the sandbox base URL for testing. Sandbox data is wiped every Sunday and no real payments are processed.
