// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * API Settings Component
 * Configure API keys for AI services
 */

import { useState } from "react";
import { useAPIConfigStore } from "@/stores/ai/api-config-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 
  Settings, 
  Eye, 
  EyeOff, 
  Check, 
  X, 
  Loader2,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { ProviderId } from "@/lib/ai/core";

interface APISettingsProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function APISettings({ collapsed = true, onToggleCollapse }: APISettingsProps) {
  const { 
    apiKeys, 
    concurrency,
    setApiKey, 
    setConcurrency,
    isConfigured,
  } = useAPIConfigStore();

  const [concurrencyDraft, setConcurrencyDraft] = useState<string | null>(null);
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({
    memefast: false,
    runninghub: false,
  });

  const [testing, setTesting] = useState<ProviderId | null>(null);
  const [testResults, setTestResults] = useState<Record<string, boolean | null>>({
    memefast: null,
    runninghub: null,
  });

  const toggleShowKey = (provider: ProviderId) => {
    setShowKeys(prev => ({ ...prev, [provider]: !prev[provider] }));
  };

  const testConnection = async (provider: ProviderId) => {
    setTesting(provider);
    setTestResults(prev => ({ ...prev, [provider]: null }));

    try {
      // Just verify the key is set - actual test requires running API
      const key = apiKeys[provider] || "";
      setTestResults(prev => ({ ...prev, [provider]: key.length > 0 }));
    } catch {
      setTestResults(prev => ({ ...prev, [provider]: false }));
    } finally {
      setTesting(null);
    }
  };

  const providers: Array<{
    id: ProviderId;
    name: string;
    description: string;
    services: string[];
  }> = [
    {
      id: "memefast",
      name: "OpenAI 兼容服务",
      description: "旧版兼容入口，支持对话、图片、视频和图片理解",
      services: ["对话", "图片", "视频", "图片理解"],
    },
    {
      id: "runninghub",
      name: "RunningHub",
      description: "Qwen 视角切换 / 多角度生成",
      services: ["视角切换", "图生图"],
    },
  ];

  if (collapsed) {
    return (
      <Button
        type="button"
        aria-expanded={false}
        variant="ghost"
        size="sm"
        className="w-full justify-between"
        onClick={onToggleCollapse}
      >
        <span className="flex items-center gap-2">
          <Settings className="h-4 w-4" />
          API 设置
        </span>
        <ChevronDown className="h-4 w-4" />
      </Button>
    );
  }

  return (
    <div className="border rounded-lg p-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h3 className="font-medium text-sm flex items-center gap-2">
          <Settings className="h-4 w-4" />
          API 设置
        </h3>
        <Button
          type="button"
          aria-expanded
          aria-label="收起 API 设置"
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0"
          onClick={onToggleCollapse}
        >
          <ChevronUp className="h-4 w-4" />
        </Button>
      </div>

      {/* Provider Keys */}
      <div className="space-y-4">
        {providers.map((provider) => (
          <div key={provider.id} className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor={`director-key-${provider.id}`} className="text-sm font-medium">{provider.name}</Label>
              {isConfigured(provider.id) && (
                <span className="text-xs text-success flex items-center gap-1">
                  <Check className="h-3 w-3" />
                  已配置
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{provider.description}</p>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Input
                  id={`director-key-${provider.id}`}
                  type={showKeys[provider.id] ? "text" : "password"}
                  placeholder={`输入 ${provider.name} API Key`}
                  value={apiKeys[provider.id] || ""}
                  onChange={(e) => setApiKey(provider.id, e.target.value)}
                  className="pr-10 text-sm"
                />
                <Button
                  type="button"
                  aria-label={`${showKeys[provider.id] ? "隐藏" : "显示"} ${provider.name} API Key`}
                  variant="ghost"
                  size="sm"
                  className="absolute right-0 top-0 h-full px-3"
                  onClick={() => toggleShowKey(provider.id)}
                >
                  {showKeys[provider.id] ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </Button>
              </div>
              <Button
                type="button"
                aria-label={`测试 ${provider.name} API Key`}
                variant="outline"
                size="sm"
                disabled={!isConfigured(provider.id) || testing === provider.id}
                onClick={() => testConnection(provider.id)}
              >
                {testing === provider.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : testResults[provider.id] === true ? (
                  <Check className="h-4 w-4 text-success" />
                ) : testResults[provider.id] === false ? (
                  <X className="h-4 w-4 text-destructive" />
                ) : (
                  "测试"
                )}
              </Button>
            </div>
            {/* Service badges */}
            <div className="flex gap-1">
              {provider.services.map((service) => (
                <span
                  key={service}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-muted"
                >
                  {service}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Concurrency Setting */}
      <div className="pt-2 border-t space-y-2">
        <Label htmlFor="director-api-concurrency" className="text-sm font-medium">并发设置</Label>
        <div className="flex items-center gap-2">
          <Input
            id="director-api-concurrency"
            inputMode="numeric"
            value={concurrencyDraft ?? concurrency}
            onChange={(e) => setConcurrencyDraft(e.target.value)}
            onBlur={(e) => {
              const text = e.currentTarget.value.trim();
              const parsed = Number(text);
              if (text && Number.isFinite(parsed)) setConcurrency(Math.min(5, Math.max(1, Math.trunc(parsed))));
              setConcurrencyDraft(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            className="w-20 text-sm"
          />
          <span className="text-xs text-muted-foreground">
            同时生成场景数，单 Key 可设为 1
          </span>
        </div>
      </div>

      {/* Tips */}
      <div className="pt-2 border-t">
        <p className="text-xs text-muted-foreground">
          API Key 仅存储在本地浏览器，不会上传到服务器
        </p>
      </div>
    </div>
  );
}
