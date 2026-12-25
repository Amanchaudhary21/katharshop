/* ==================================================================
   live.js - Tells every open store at once when something changed (a new product, a new price, a sale),
   so nobody has to reload. Each open store keeps one line (a WebSocket) to this object; the newest product
   list is sent down that line. While nothing happens the object sleeps and the lines stay open, so it is free.
   ================================================================== */
import { DurableObject } from "cloudflare:workers";

export class Live extends DurableObject {
  /** a store opens its line */
  async fetch() {
    const { 0: store, 1: here } = new WebSocketPair();
    this.ctx.acceptWebSocket(here); // this way the object may sleep while the line is open
    return new Response(null, { status: 101, webSocket: store });
  }
  webSocketMessage() { /* the stores only listen */ }

  /** sends a text to every open store */
  send(text) {
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(text); } catch (e) { /* that one has just closed */ }
    }
  }
}
