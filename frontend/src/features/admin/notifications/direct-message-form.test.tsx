import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DirectMessageForm } from "./direct-message-form";

function stubBackend() {
  const seen: { path: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      seen.push({
        path,
        body: init.body ? JSON.parse(String(init.body)) : null,
      });
      const answer =
        path === "/api/v1/me"
          ? { ok: true, csrfToken: "token-1" }
          : path === "/api/push/send"
            ? { ok: true, message: "心意已送达。" }
            : { ok: true };
      return new Response(JSON.stringify(answer), { status: 200 });
    }),
  );
  return seen;
}

beforeEach(() => vi.unstubAllGlobals());

describe("给对方捎句话", () => {
  it("空白不发送；成功后清空输入", async () => {
    const seen = stubBackend();
    render(<DirectMessageForm />);

    const input = screen.getByLabelText("给对方捎句话");
    const button = screen.getByRole("button", { name: "捎过去" });
    expect(button).toBeDisabled();
    expect(seen).toEqual([]);

    await userEvent.type(input, "晚饭已经做好了，慢慢来。 ");
    await userEvent.click(button);

    await waitFor(() => expect(input).toHaveValue(""));
    expect(seen.find((call) => call.path === "/api/push/send")?.body).toEqual({
      body: "晚饭已经做好了，慢慢来。",
    });
  });
});
