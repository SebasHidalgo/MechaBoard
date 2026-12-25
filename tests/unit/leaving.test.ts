import { EventEmitter } from "node:events";
import type { Page } from "@playwright/test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { leavesAnswered } from "../support/leaving";

// WebKit drops what a page asked for as it leaves, and Next then loads that address over the new one (tests/support/leaving.ts).
const ACTION = { "next-action": "7f" };
const DATA = { rsc: "1" };
const PREFETCH = { rsc: "1", "next-router-prefetch": "1" };

const request = (headers: Record<string, string>) => ({
  headers: () => headers,
});
let page: EventEmitter & { goto: (url: string) => Promise<unknown> };
let left: string[];
const go = async (url: string, ms: number) => {
  void page.goto(url);
  await vi.advanceTimersByTimeAsync(ms);
  return left;
};

beforeEach(() => {
  vi.useFakeTimers();
  left = [];
  page = Object.assign(new EventEmitter(), {
    goto: async (url: string) => void left.push(url),
  });
  leavesAnswered(page as unknown as Page);
});
afterEach(() => vi.useRealTimers());

test("a page that asked for nothing leaves at once", async () => {
  expect(await go("/a", 0)).toEqual(["/a"]);
});

test.each([
  ["an action", ACTION, "requestfinished"],
  ["its data", DATA, "requestfinished"],
  ["its data, failed", DATA, "requestfailed"],
])("it waits for %s", async (_, headers, end) => {
  const asked = request(headers);
  page.emit("request", asked);
  expect(await go("/a", 1_000)).toEqual([]);
  page.emit(end, asked);
  await vi.advanceTimersByTimeAsync(200);
  expect(left).toEqual(["/a"]);
});

test("an action's answer may ask for the page's data: it waits for that too", async () => {
  const [action, data] = [request(ACTION), request(DATA)];
  page.emit("request", action);
  page.emit("requestfinished", action);
  expect(await go("/a", 20)).toEqual([]);
  page.emit("request", data);
  await vi.advanceTimersByTimeAsync(500);
  expect(left).toEqual([]);
  page.emit("requestfinished", data);
  await vi.advanceTimersByTimeAsync(200);
  expect(left).toEqual(["/a"]);
});

test("a prefetch, an image or a script never holds it", async () => {
  page.emit("request", request(PREFETCH));
  page.emit("request", request({}));
  expect(await go("/a", 0)).toEqual(["/a"]);
});

test("one a test holds at the door holds it no longer than three seconds", async () => {
  page.emit("request", request(ACTION));
  expect(await go("/a", 2_500)).toEqual([]);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(left).toEqual(["/a"]);
});
