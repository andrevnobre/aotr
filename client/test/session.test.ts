import { describe, expect, it } from "vitest";
import { SESSION_IDLE_MS, leaveHandoff, takeHandoff, touchSession } from "../src/session";
import { memoryStore } from "./helpers";

describe("touchSession", () => {
  it("keeps the session while active and rotates it after 30 idle minutes", () => {
    const store = memoryStore();
    const a = touchSession(store, 1_000, 0.1, () => 0.5);
    const b = touchSession(store, 1_000 + SESSION_IDLE_MS - 1, 0.1, () => 0.5);
    expect(b.sid).toBe(a.sid);
    const c = touchSession(store, b.seen + SESSION_IDLE_MS, 0.1, () => 0.5);
    expect(c.sid).not.toBe(a.sid);
  });

  it("draws the holdout group once, when the session starts", () => {
    const store = memoryStore();
    expect(touchSession(store, 0, 0.1, () => 0.05).grp).toBe("control");
    expect(touchSession(store, 1, 0.1, () => 0.9).grp).toBe("control");
    expect(touchSession(memoryStore(), 0, 0.1, () => 0.5).grp).toBe("treatment");
  });

  it("survives corrupted storage", () => {
    const store = memoryStore();
    store.setItem("aotr:session", "{not json");
    expect(touchSession(store, 0, 0.1).sid).toBeTruthy();
  });
});

describe("handoff to a new tab", () => {
  it("is taken once, only for the same path and only shortly after", () => {
    const store = memoryStore();
    leaveHandoff(store, "/p/1", "pv-1", 0);
    expect(takeHandoff(store, "/p/2", 10)).toBeNull();
    expect(takeHandoff(store, "/p/1", 10)).toBe("pv-1");
    expect(takeHandoff(store, "/p/1", 20)).toBeNull();
    leaveHandoff(store, "/p/1", "pv-2", 0);
    expect(takeHandoff(store, "/p/1", 60_000)).toBeNull();
  });
});
