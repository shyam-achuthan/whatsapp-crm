# Connect your own tools

Your team, and the AI if you allow it, can look things up in your own systems from inside a chat: stock, orders, prices, appointments. You connect them with an MCP server, a small web service that lists what it can do.

## Try it with the demo shop

1. In `.env` set `COMPOSE_PROFILES=demo` and `PRIVATE_TOOL_HOSTS=demo-shop`, then run `docker compose up -d`.
2. In **Settings → Tools**, connect `http://demo-shop:8080/mcp`.
3. Choose **Set up** on each tool and decide who can use it.

## Who can use a tool

| Setting | Meaning |
|---|---|
| Off | Nobody. Every new tool starts here |
| Team | People can use it from the inbox, with **Tools** |
| Team and AI | The AI can also use it to answer customers. This needs an AI key |

Two rules protect your customers:

- **The customer's number comes from us.** If a tool looks up someone's records, choose which input holds the phone number. The app fills it with the number of the customer in the chat. Neither an agent nor the AI can type another one, so nobody can ask for a stranger's order. If WhatsApp hides a customer's number and your team typed one in, it isn't used until WhatsApp confirms it.
- **A changed tool is checked again.** If your server changes a tool's description or inputs, the AI stops using it until an admin has looked.

Tools that change data ask a person to confirm. Every call is recorded in the chat.

## Write a server

It must speak MCP over HTTP (Streamable HTTP), at an `https://` address. A token goes in a header you set when connecting. This is a complete server in Node:

```ts
import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const build = () => {
  const s = new McpServer({ name: "my-shop", version: "1.0.0" });
  s.registerTool("customer_orders", {
    title: "Customer orders",
    description: "Orders placed with this phone number, with status and delivery date.",
    inputSchema: { phone: z.string().describe("Phone number with country code, digits only") },
    annotations: { readOnlyHint: true },
  }, async ({ phone }) => ({ content: [{ type: "text", text: JSON.stringify(await findOrders(phone)) }] }));
  return s;
};

createServer(async (req, res) => {
  if (req.headers.authorization !== `Bearer ${process.env.TOKEN}`) return void res.writeHead(401).end();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  await build().connect(transport);
  await transport.handleRequest(req, res);
}).listen(8080);
```

The demo shop in `web/src/worker/demo-shop.ts` is a fuller example.

What makes a tool work well:

- Say in the description what it returns and when to use it. The AI chooses by reading it.
- Set `readOnlyHint: true` only if it changes nothing.
- Return only what the agent or customer needs. Leave out cost prices and other customers' details.
- Answer within 15 seconds, in under 12,000 characters.
- Check the token, and check that an order belongs to the phone number before changing it.

## Servers on your own network

Private addresses are refused, so a brand can't reach into your network. If you run the install and want to allow one, add its host name to `PRIVATE_TOOL_HOSTS`. OAuth sign-in and stdio servers aren't supported.

## When a server stops, or a tool changes

After three failed calls in a row the workspace's admins get an alert, and one more when the server answers again. A broken server is tried every hour. An answer such as "that input is wrong" doesn't count as a failure.

Once a day the CRM reads each server's list of tools. If a tool in use has a new description or new inputs, the AI stops using it and admins are told. Check it on the Tools page. The daily look never removes a tool. **Check** on the Tools page does, when the server no longer offers it.
