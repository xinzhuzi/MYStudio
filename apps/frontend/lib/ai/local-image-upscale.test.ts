import { describe, expect, it } from 'vitest';
import { applyLocalImageUpscale } from './local-image-upscale';

describe('local QI21 upscale intent', () => {
  it('defaults to auto without pre-resolving the runtime type', () => {
    const body: Record<string, unknown> = { base_type: '道具' };
    applyLocalImageUpscale(body, {});
    expect(body.upscale_mode).toBe('自动');
    expect(body.base_type).toBe('道具');
  });
  it('keeps explicit request choices ahead of the global default', () => {
    const body: Record<string, unknown> = { upscale_mode: '开启', asset_kind: 'tool' };
    applyLocalImageUpscale(body, { localImageUpscaleMode: '关闭' });
    expect(body).toEqual({ upscale_mode: '开启', asset_kind: 'tool' });
  });
  it('passes a global explicit choice and prop asset identity', () => {
    const body: Record<string, unknown> = {};
    applyLocalImageUpscale(body, { localImageUpscaleMode: '关闭' }, 'prop');
    expect(body).toEqual({ upscale_mode: '关闭', asset_kind: 'prop' });
  });
});
