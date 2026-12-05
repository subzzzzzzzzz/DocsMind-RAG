# Initech API

## Authentication

Send your API key in the X-API-Key header. Keys are created in the developer console and can be revoked at any time.

## Rate limits

The API allows 100 requests per minute per key. Exceeding the limit returns HTTP 429 with a Retry-After header.

## Pagination

List endpoints return 50 items per page. Use the cursor parameter from the previous response to fetch the next page.

## Error codes

Errors use standard HTTP status codes. Error E-4821 means the webhook signature did not match; check your signing secret.
