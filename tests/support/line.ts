import {
  createServer,
  request,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout } from "node:timers/promises";
import { isLiveFetch } from "./live";

/** What a live fetch's line does: whole, cut with half of its answer sent, held there, or down before any of it. */
type Line = "whole" | "half" | "held" | "down";

const read = async (from: IncomingMessage) => {
  const parts: Buffer[] = [];
  for await (const part of from) parts.push(part as Buffer);
  return Buffer.concat(parts);
};

/** The app's address through a line a test can cut: the browser sees the real thing, which no route of Playwright's can give (an answer that stops halfway). Only live fetches meet it. */
export async function lineTo(server: string) {
  const at = new URL(server);
  let line: Line = "whole";
  let met = () => {};

  async function pass(req: IncomingMessage, res: ServerResponse) {
    const body = await read(req);
    const live =
      !!req.headers["next-action"] && isLiveFetch(body.toString("latin1"));
    if (live && line === "down") {
      req.socket.destroy();
      return met();
    }
    // A page on its way out stays a moment: what it says meanwhile is seen.
    if (line === "held" && !live && req.method === "POST")
      await setTimeout(1000);
    const here = `http://${req.headers.host}`;
    const headers = { ...req.headers, host: at.host };
    for (const name of ["origin", "referer"] as const)
      if (headers[name]) headers[name] = headers[name].replace(here, server);
    if (live) headers["accept-encoding"] = "identity";
    const answer = await new Promise<IncomingMessage>((done, failed) =>
      request(
        {
          host: at.hostname,
          port: at.port,
          path: req.url,
          method: req.method,
          headers,
        },
        done,
      )
        .on("error", failed)
        .end(body),
    );
    const { location } = answer.headers;
    if (location) answer.headers.location = location.replace(server, here);
    if (!live) {
      res.writeHead(answer.statusCode!, answer.headers);
      return answer.pipe(res);
    }
    // Chosen once it is all here: one asked for before the line changed never brings what came after.
    const whole = await read(answer);
    if (line === "down") {
      req.socket.destroy();
      return met();
    }
    res.writeHead(answer.statusCode!, answer.headers);
    if (line === "whole") return res.end(whole);
    res.write(whole.subarray(0, whole.length / 2), () => {
      if (line !== "half") return met();
      line = "down";
      // Time for the browser to read that half first.
      void setTimeout(300).then(() => {
        req.socket.destroy();
        met();
      });
    });
  }

  const door = createServer((req, res) => {
    pass(req, res).catch(() => req.socket.destroy());
  });
  await new Promise<void>((done) => door.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${(door.address() as AddressInfo).port}`,
    /** The next live fetches meet the line so; resolves once one has. */
    set: (to: Line) => {
      line = to;
      return new Promise<void>((done) => (met = done));
    },
    close: () => {
      door.closeAllConnections();
      door.close();
    },
  };
}
