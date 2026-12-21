// Personal items stay in the VIEWER's zone: a Pacific viewer sees a chat message in Pacific,
// even if their store is Central.
process.env.TZ = "America/Los_Angeles";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  for (const k of ["select", "eq", "in", "order", "neq", "is", "insert", "upsert", "update", "delete", "match", "limit"]) chain[k] = () => chain;
  chain.single = async () => ({ data: null });
  chain.maybeSingle = async () => ({ data: null });
  chain.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
  return {
    supabase: {
      from: () => chain,
      channel: () => ({ on: function () { return this; }, subscribe: function () { return this; } }),
      removeChannel: () => {},
      auth: { getUser: async () => ({ data: { user: null } }) },
    },
  };
});

import { MessageBubble } from "./MessageBubble";
import { formatInViewerTimezone } from "@/utils/timezoneUtils";

afterEach(() => cleanup());

describe("chat message time uses the viewer's zone", () => {
  it("helper matches device time", () => {
    expect(formatInViewerTimezone("2026-12-15T02:04:00Z", "h:mm a")).toBe("6:04 PM");
  });

  it("MessageBubble shows 6:04 PM for a Pacific viewer", () => {
    const message = {
      id: "m1", chat_id: "c1", sender_id: "u2", content: "Drawer counted", created_at: "2026-12-15T02:04:00Z",
      message_type: "text", reactions: [], read_by: [], sender: { full_name: "Audrey Paine" },
    } as any;
    render(
      <MessageBubble
        message={message}
        isOwnMessage={false}
        showAvatar={false}
        showName
        isFirstInCluster
        isLastInCluster
        chatId="c1"
        currentUserId="u1"
        isAnnouncement={false}
        isGroupChat={false}
        onReaction={() => {}}
        onReply={() => {}}
        onImageClick={() => {}}
        onDelete={() => {}}
        sending={false}
      />,
    );
    expect(screen.getByText("6:04 PM")).toBeInTheDocument();
    expect(screen.queryByText("8:04 PM")).not.toBeInTheDocument();
  });
});
