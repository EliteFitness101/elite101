import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChatB2KConcierge } from "@/components/ChatB2KConcierge";

const mocks = vi.hoisted(() => ({
  user: { id: "account-a" } as { id: string } | null,
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mocks.user }),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
  motion: { section: "section" },
}));


const historyKey = (owner: string) => `elite:chatb2k:history:${owner}`;

describe("ChatB2K Concierge owner-scoped history", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.user = { id: "account-a" };
  });

  it("never renders or copies the previous owner's messages after an account switch", async () => {
    localStorage.setItem(historyKey("account-a"), JSON.stringify([
      { role: "user", content: "PRIVATE ACCOUNT A MESSAGE" },
      { role: "assistant", content: "Private account A reply" },
    ]));

    const view = render(<ChatB2KConcierge />);
    fireEvent.click(screen.getByRole("button", { name: "Open ChatB2K Omni" }));
    expect(await screen.findByText("PRIVATE ACCOUNT A MESSAGE")).toBeInTheDocument();

    mocks.user = { id: "account-b" };
    view.rerender(<ChatB2KConcierge />);

    expect(screen.queryByText("PRIVATE ACCOUNT A MESSAGE")).not.toBeInTheDocument();
    expect(screen.queryByText("Private account A reply")).not.toBeInTheDocument();

    await waitFor(() => {
      const accountBHistory = localStorage.getItem(historyKey("account-b")) || "";
      expect(accountBHistory).not.toContain("PRIVATE ACCOUNT A");
      expect(accountBHistory).not.toContain("Private account A reply");
    });

    // Sign-out switches to an anonymous owner key; signing back in restores only A's key.
    mocks.user = null;
    view.rerender(<ChatB2KConcierge />);
    expect(screen.queryByText("PRIVATE ACCOUNT A MESSAGE")).not.toBeInTheDocument();

    mocks.user = { id: "account-a" };
    view.rerender(<ChatB2KConcierge />);
    expect(await screen.findByText("PRIVATE ACCOUNT A MESSAGE")).toBeInTheDocument();
  });

  it("restores the same owner's history after remount", async () => {
    localStorage.setItem(historyKey("account-a"), JSON.stringify([
      { role: "user", content: "ACCOUNT A RECOVERY SENTINEL" },
    ]));

    const firstMount = render(<ChatB2KConcierge />);
    fireEvent.click(screen.getByRole("button", { name: "Open ChatB2K Omni" }));
    expect(await screen.findByText("ACCOUNT A RECOVERY SENTINEL")).toBeInTheDocument();
    firstMount.unmount();

    render(<ChatB2KConcierge />);
    fireEvent.click(screen.getByRole("button", { name: "Open ChatB2K Omni" }));
    expect(await screen.findByText("ACCOUNT A RECOVERY SENTINEL")).toBeInTheDocument();
  });
});
