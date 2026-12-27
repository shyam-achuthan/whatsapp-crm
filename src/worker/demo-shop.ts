import { createServer } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

// A pretend shop, to try connected tools with and to copy when writing your own.
const products = [
  { sku: "TS-BLU", name: "Blue cotton T-shirt", price: "₹499", stock: { S: 0, M: 12, L: 4 } },
  { sku: "TS-BLK", name: "Black cotton T-shirt", price: "₹499", stock: { S: 7, M: 0, L: 9 } },
  { sku: "KU-RED", name: "Red festive kurta", price: "₹1,899", stock: { M: 3, L: 2 } },
];
const orders = [
  { id: "A1042", phone: "919800000001", items: "Blue cotton T-shirt, M", status: "Shipped", arrives: "28 December", address: "12 Lake Road, Kochi" },
  { id: "A1043", phone: "919800000002", items: "Red festive kurta, L", status: "Packed", arrives: "30 December", address: "4 Hill View, Pune" },
];
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v) }] });

export function shop(token?: string) {
  const calls: { name: string; args: any }[] = [];
  const build = () => {
    const s = new McpServer({ name: "demo-shop", version: "1.0.0" });
    s.registerTool("search_products", { title: "Search products", description: "Find products by name or colour. Returns price and stock for each size.", inputSchema: { query: z.string().describe("Product name, type or colour") }, annotations: { readOnlyHint: true } }, async (a) => {
      calls.push({ name: "search_products", args: a });
      const w = a.query.toLowerCase().split(/\s+/).filter(Boolean);
      return text(products.filter((p) => w.some((x) => p.name.toLowerCase().includes(x))));
    });
    s.registerTool("customer_orders", { title: "Customer orders", description: "Orders placed with this phone number, with status and delivery date.", inputSchema: { phone: z.string().describe("Phone number with country code, digits only"), order_id: z.string().optional().describe("Only this order") }, annotations: { readOnlyHint: true } }, async (a) => {
      calls.push({ name: "customer_orders", args: a });
      return text(orders.filter((o) => o.phone === a.phone && (!a.order_id || o.id === a.order_id)).map(({ phone, ...o }) => o));
    });
    s.registerTool("change_address", { title: "Change delivery address", description: "Change where one of this customer's orders is delivered.", inputSchema: { phone: z.string(), order_id: z.string(), address: z.string().min(5) }, annotations: { readOnlyHint: false } }, async (a) => {
      calls.push({ name: "change_address", args: a });
      const o = orders.find((x) => x.id === a.order_id && x.phone === a.phone);
      if (!o) return { isError: true, content: [{ type: "text", text: "This customer has no order with that number." }] };
      o.address = a.address;
      return text({ id: o.id, address: o.address });
    });
    return s;
  };
  const http = createServer(async (req, res) => {
    if (token && req.headers.authorization !== `Bearer ${token}`) return void res.writeHead(401).end("Unauthorized");
    if (req.method !== "POST") return void res.writeHead(405).end();
    const mcp = build(), transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => { void transport.close(); void mcp.close(); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res);
  });
  return { http, calls };
}
if (process.env.DEMO_SHOP_PORT) shop().http.listen(Number(process.env.DEMO_SHOP_PORT), () => console.log("[demo-shop] ready"));
