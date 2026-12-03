import type { VideoUseShotInputV1 } from "./video-workflow-schema";

/** Chapter hashes identify the ordered inputs; none never invents a WAV/text hash. */
export function videoUseShotFingerprintProjection(
  shots: readonly VideoUseShotInputV1[],
  field: "sourceSha256" | "audioSha256" | "textSha256",
) {
  return shots.map((shot) => {
    if (shot.speechMode === "none") {
      return field === "sourceSha256"
        ? { shotId: shot.shotId, sha256: shot.sourceSha256, speechMode: "none" as const }
        : { shotId: shot.shotId, speechMode: "none" as const };
    }
    return {
      shotId: shot.shotId,
      sha256: shot[field],
      ...(shot.speechMode === undefined ? {} : { speechMode: shot.speechMode }),
    };
  });
}
