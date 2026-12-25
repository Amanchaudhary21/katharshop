/* media.js - The place at Cloudflare where the photos and videos are kept (a Durable Object with its own storage).
   What it does is in media-files.js. */
import { DurableObject } from "cloudflare:workers";
import { MediaFiles } from "./media-files.js";

export class Media extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.files = new MediaFiles((sql, ...values) => ctx.storage.sql.exec(sql, ...values).toArray());
  }
  save(...a) { this.files.save(...a); }
  info(id) { return this.files.info(id); }
  read(id, n) { return this.files.read(id, n); }
  clean(used, before) { this.files.clean(used, before); }
}
