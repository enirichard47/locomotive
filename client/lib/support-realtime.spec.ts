import { beforeEach, describe, expect, it, vi } from "vitest";

// vi.mock factories are hoisted above the rest of the file, so anything the
// factory references must be created via vi.hoisted() rather than a plain
// top-level const (which would still be in its temporal dead zone).
const { channelMock, removeChannelMock, handlers } = vi.hoisted(() => {
  const handlers: { callback?: (payload: { payload: unknown }) => void } = {};
  const on = vi.fn((_type: string, _filter: unknown, callback: (payload: { payload: unknown }) => void) => {
    handlers.callback = callback;
    return channelMock;
  });
  const subscribe = vi.fn(() => channelMock);
  const channelMock = { on, subscribe };
  const removeChannelMock = vi.fn();
  return { channelMock, removeChannelMock, handlers };
});

vi.mock("./supabase", () => ({
  supabase: {
    channel: vi.fn(() => channelMock),
    removeChannel: removeChannelMock,
  },
}));

// vi.mock calls are hoisted above these imports by vitest's transform, so
// both of the following resolve to the mock defined above.
import { subscribeToSupportConversation } from "./support-realtime";
import { supabase } from "./supabase";

describe("subscribeToSupportConversation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("subscribes to the conversation's channel, forwards broadcast payloads, and cleans up on unsubscribe", () => {
    const onMessage = vi.fn();

    const unsubscribe = subscribeToSupportConversation("conv-123", onMessage);

    expect(supabase.channel).toHaveBeenCalledWith("support-conversation:conv-123");
    expect(channelMock.on).toHaveBeenCalledWith("broadcast", { event: "new_message" }, expect.any(Function));
    expect(channelMock.subscribe).toHaveBeenCalled();

    handlers.callback({ payload: { id: "m1", message: "hi" } });
    expect(onMessage).toHaveBeenCalledWith({ id: "m1", message: "hi" });

    expect(removeChannelMock).not.toHaveBeenCalled();
    unsubscribe();
    expect(removeChannelMock).toHaveBeenCalledWith(channelMock);
  });

  it("subscribes to a different channel per conversation id, so switching conversations doesn't cross-deliver messages", () => {
    const onMessageX = vi.fn();
    const onMessageY = vi.fn();

    const unsubscribeX = subscribeToSupportConversation("conv-x", onMessageX);
    expect(supabase.channel).toHaveBeenCalledWith("support-conversation:conv-x");
    unsubscribeX();

    const unsubscribeY = subscribeToSupportConversation("conv-y", onMessageY);
    expect(supabase.channel).toHaveBeenCalledWith("support-conversation:conv-y");
    unsubscribeY();

    expect(removeChannelMock).toHaveBeenCalledTimes(2);
  });
});
