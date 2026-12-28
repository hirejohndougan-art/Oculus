/**
 * What the old map viewer (T-215) carries instead of Allmaps' two workers.
 * Theirs start from a `blob:` address, which the public pages' policy refuses,
 * and fetch every tile at once. This answers the same calls on the page
 * itself, from `old-map-picture.js`, so the policy stays as strict as on every
 * other page and one place decides what is asked of the server.
 * Used by scripts/bundle-old-map.mjs only.
 */
import { expose, transfer } from "comlink";
import { tileOf } from "./old-map-picture.js";

const answers = {
  async getImageData(address, _onAbort, _fetch, width, height) {
    const data = await tileOf(address, width, height);
    return transfer(data, [data.data.buffer]);
  },
};

export default class WorkerStandIn {
  constructor() {
    const { port1, port2 } = new MessageChannel();
    expose(answers, port1);
    port2.terminate = () => {
      port1.close();
      port2.close();
    };
    return port2;
  }
}
