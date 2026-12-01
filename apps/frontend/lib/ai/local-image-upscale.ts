export type ImageUpscaleMode = '自动' | '开启' | '关闭';

/** Pass intent; the engine resolves the effective runtime type. */
export function applyLocalImageUpscale(
  body: Record<string, unknown>,
  settings: { localImageUpscaleMode?: ImageUpscaleMode },
  assetKind?: string,
): void {
  body.upscale_mode ??= settings.localImageUpscaleMode ?? '自动';
  if (assetKind) body.asset_kind = assetKind;
}
