// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import wechatPayImg from "@/assets/donate/wechat-pay.jpg";
import alipayPayImg from "@/assets/donate/alipay-pay.jpg";
import wechatFriendImg from "@/assets/donate/wechat-friend.jpg";
import { SupportSettingsTab } from "./SupportSettingsTab";

afterEach(cleanup);

it("keeps each original QR URL and displays a fixed-ratio failure placeholder", () => {
  const { container } = render(<SupportSettingsTab />);
  for (const [label, url] of [
    ["微信收款码", wechatPayImg], ["支付宝收款码", alipayPayImg], ["作者微信", wechatFriendImg],
  ]) {
    const image = screen.getByRole("img", { name: label });
    expect(image.getAttribute("src")).toBe(url);
    const ratio = image.style.aspectRatio;
    expect(ratio).not.toBe("");
    fireEvent.error(image);
    const placeholder = container.querySelector<HTMLElement>(`[data-support-qr-failed="${label}"]`);
    expect(placeholder?.style.aspectRatio).toBe(ratio);
    expect(screen.queryByRole("img", { name: label })).toBeNull();
  }
});
