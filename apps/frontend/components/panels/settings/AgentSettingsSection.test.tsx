// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AgentSettingsSection } from "./AgentSettingsSection";
import { useAPIConfigStore } from "@/stores/ai/api-config-store";
import {
  createDefaultAgentDeployments,
  normalizeAgentDeployments,
  type AgentDeploymentKey,
} from "@/stores/ai/api-config-agent-deployments";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), info: vi.fn(), error: vi.fn() },
}));

// 存量/插件扩展留下的自定义 Agent:键不在封闭联合里,运行时照样出现在「其他」组
const customKey = "pluginLegacyAgent" as unknown as AgentDeploymentKey;

describe("AgentSettingsSection extra custom agents", () => {
  beforeEach(() => {
    useAPIConfigStore.setState({
      providers: [
        {
          id: "provider-1",
          platform: "custom",
          name: "中转站",
          baseUrl: "https://relay.example.com/v1",
          apiKey: "sk-test",
          model: ["gpt-4o-mini"],
          capabilities: ["text"],
        },
      ],
      agentUseMode: "advanced",
      agentDeployments: normalizeAgentDeployments([
        ...createDefaultAgentDeployments(),
        { key: customKey, name: "插件旧 Agent", desc: "存量自定义" },
      ]),
      providerAdapterCodes: [],
      studioBindingsMigrated: false,
    });
  });

  it("gives an extra custom agent the text type and real models to pick from", async () => {
    render(<AgentSettingsSection />);
    const trigger = screen.getByRole("combobox", { name: "插件旧 Agent 模型绑定" });

    // 此前类型取不到:行里挂着一句类型名为空的「没有可用的 模型」
    expect(screen.queryByText(/^没有可用的\s+模型$/)).toBeNull();

    // jsdom 没有滚动方法,下拉打开时会调(同 ComfyEngineSettingsSection.test 的处理)
    Element.prototype.scrollIntoView ??= vi.fn();
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    await waitFor(() => expect(screen.getByRole("option", { name: /gpt-4o-mini/ })).toBeTruthy());
    expect(screen.getByRole("option", { name: "未绑定（需要 文本 模型）" })).toBeTruthy();
  });
});
