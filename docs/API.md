# API

Create a key in **Settings → Developers**. Send it as `Authorization: Bearer crm_…`. Each key works for one workspace.

Errors return `{"error": "…"}`: 400 invalid input, 401 bad key, 403 suspended, 409 the first request with this key is still being handled, 422 not allowed.

**Safe to repeat.** Add an `Idempotency-Key` header, any text of your own up to 200 characters, to a POST. If the answer gets lost, send the same request with the same key within two days: you get the first answer and nothing happens twice. A 409 that doesn't go away means the first request broke off, so check before you send it with a new key.

## Contacts

`POST /api/v1/contacts` creates a contact, or updates the one with that phone number.

```sh
curl https://crm.company.com/api/v1/contacts -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"phone":"+91 98000 00001","name":"Riya","tags":["website"],"opt_in":true}'
```

Fields: `phone` (required; the country code from Settings, Business is added if it's missing), `name`, `email`, `company`, `tags`, `opt_in`. Send `opt_in: true` only if the person agreed to receive marketing. It never overrides someone who replied STOP or whom your team opted out. It can undo an earlier `opt_in: false` from the API. Send `opt_in: false` when someone unsubscribes in your system, and they get no more broadcasts. The reply contains the consent now on record.

### Leads from a portal, form or ad

Add `lead` to the same call. The enquiry gets an owner and a reply clock, like a WhatsApp message would, and appears in the inbox.

```json
{"phone": "+91 98000 00001", "name": "Kabir",
 "lead": {"source": "99acres", "message": "Is the 3BHK still available?", "number": "Priya, Sales"}}
```

`source` is required. `message` is shown in the chat. `number` picks which of your numbers takes it, by label or phone number; otherwise your main number does. The reply includes `conversation_id`. Nothing is sent to the customer, and an enquiry isn't permission for marketing. Sending the same lead again doesn't restart the clock or add a second deal.

`GET /api/v1/contacts?phone=&limit=50&offset=0`

## Messages

`POST /api/v1/messages` with `phone` or `contact_id`, and either:

- `"text": "Hello"`: works only within 24 hours of the customer's last message.
- `"template": {"name": "weekend_sale", "language": "en", "variables": ["Riya", "20% off"]}`: marketing templates go only to opted-in contacts.

Add `"from": "+91 80000 00001"` to choose which of your numbers sends it. A label such as `"Support line"` works too. Without it, the number the customer already writes to is used. If they have no chat yet, the new one stays out of the inbox until they answer.

A message sent this way doesn't count as an answer. If a customer is waiting for a person, the reply clock keeps running.

`status` in the reply is `queued`. To learn what happened, listen for the `message.status` webhook or call `GET /api/v1/messages?id=…`.

`GET /api/v1/messages?after=0&limit=200` lists messages, oldest first. Send `next` back as `after` to get the following ones. Use it to catch up after an outage: start a little before the last one you have, and skip any `id` you already know. Add `contact_id` for one customer.

## Deals

`POST /api/v1/deals` with `contact_id`, `stage` (name; leave it out for a `ref` that exists, and the deal stays where it is) and optionally `title`, `value`, `follow_up_on` (a date).

- `"ref": "INV-1042"` is your own number for the deal. The first call adds it, later calls bring the same deal up to date. **Use this if customers buy more than once.**
- `"move": true` moves the customer's latest open deal instead, or adds one if none is open.
- `"payment": {"amount": 5000, "received_on": "2026-12-26", "ref": "RCPT-77"}` records money received. The same payment `ref` is counted once. Using it again with a different amount or deal is refused, so money is never lost quietly. A minus amount is a refund. A date after today, in the business's time zone, is refused.

A won deal can't be reopened, renamed or repriced from here, so no integration can wipe out a sale. Payments can still be added. A deal moved to a won stage is credited to the customer's owner; change this on the deal.

## Bookings and orders

`POST /api/v1/bookings` asks a customer to confirm a visit or an order.

```json
{"kind": "visit", "phone": "+91 98000 00001", "name": "Riya", "title": "Dental checkup",
 "at": "2027-01-04T16:00:00+05:30", "detail": "Koramangala branch", "ref": "appt-881"}
```

`kind` is `visit` (needs `at`, with an offset) or `order` (usually with `value`). The customer sees `title`, so leave out anything private. `from` picks which of your numbers asks, by label or phone number. Messages go out between 9:00 and 20:00.

Send your own `ref`. Repeating it never adds a second booking. A new `title`, `detail` or `value` is taken until the customer has been asked; after that you get a 422, because they'd be confirming something else. With a new `at`, the visit moves and the customer is told; `customer_told` is `now`, `later` (in the morning) or `call` (it couldn't be sent, so it's on the call list). With `"status": "cancelled"` it is cancelled, and the customer is **not** told.

`GET /api/v1/bookings?ref=appt-881&status=waiting&limit=50`. Every part is optional. Status is `waiting`, `confirmed`, `change`, `cancelled`, `done` or `no_show`.

## Webhooks from the CRM

Add a URL in **Settings → Developers**. Answer with any 2xx within 10 seconds. If you don't, it is sent again for about a day, with longer and longer gaps. Events can arrive twice or out of order, so use `id` to skip repeats and `at` for the order.

```json
{"id": "…", "event": "message.received", "workspace_id": "…", "at": "2026-12-26T10:00:00.000Z",
 "data": {"message_id": "…", "conversation_id": "…", "contact_id": "…", "name": "Riya", "phone": "919800000001", "kind": "text", "text": "Hi"}}
```

| Event | When | Extra fields |
|---|---|---|
| `message.received` | A customer writes | `kind`, `text` |
| `message.status` | A message sent through the API was delivered, read, failed or canceled | `message_id`, `status`, `error` |
| `contact.created` | Someone writes for the first time | |
| `contact.deleted` | A customer was deleted. Delete your copy too | only `contact_id` |
| `contact.merged` | Two records turned out to be one person. Everything moved to `contact_id` | `merged_contact_id`, which no longer exists |
| `contact.consent` | Someone agreed to marketing or stopped it: by message, in WhatsApp, by your team or through the API. Not sent for imports | `opt_in` (`opted_in`, `opted_out` or `unknown`), `source`, `at` |
| `conversation.handoff` | The AI passes a chat to a person | `reason` |
| `conversation.assigned` | A chat gets a new handler | `assigned_to`, `reason` |
| `conversation.overdue` | Everyone in the group missed the target | `group`, `waiting_since` |
| `deal.moved` | A deal changes stage | `stage`, `stage_kind`, `value` |
| `booking.updated` | A visit or order is made, moved or answered | `kind`, `ref`, `status`, `at`, `value` |
| `number.down` | A number can't send | `label`, `reason` |

`phone` is null for customers who hide their number, so use `contact_id` as the key.

Check `x-crm-signature`: it is `sha256=` followed by the HMAC-SHA256 of the raw body, using the signing secret.

## n8n: lead follow-up

1. Start with a **Webhook** node and add its URL in the CRM. If n8n is on a private network, add its host name to `PRIVATE_WEBHOOK_HOSTS` in `.env`. Every brand on the install can then send to that host.
2. On `message.received`, classify the enquiry, then call `POST /deals` with `move: true`.
3. On `conversation.handoff`, alert your team in Slack or email.
4. For later follow-ups, call `POST /messages` with an approved template. Consent rules still apply.
