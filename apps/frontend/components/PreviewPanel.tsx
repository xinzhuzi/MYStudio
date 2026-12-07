// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
import { useEffect, useRef } from "react";
import { usePreviewStore } from "@/stores/playback/preview-store";
import { Video } from "lucide-react";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";
import { LocalImage } from "@/components/ui/local-image";

export function PreviewPanel() {
  const { previewItem, shouldAutoPlay, setVideoRef, playNext, playlist } = usePreviewStore();
  const videoRef = useRef<HTMLVideoElement>(null);

  // Register video ref with store
  useEffect(() => {
    if (previewItem?.type === "video" && videoRef.current) {
      setVideoRef(videoRef.current);
    }
    return () => setVideoRef(null);
  }, [previewItem, setVideoRef]);

  // Handle auto-play
  useEffect(() => {
    if (shouldAutoPlay && videoRef.current && previewItem?.type === "video") {
      videoRef.current.play().catch(console.error);
    }
  }, [shouldAutoPlay, previewItem]);

  // Handle video ended - play next in playlist
  useEffect(() => {
    const video = videoRef.current;
    if (!video || playlist.length === 0) return;

    const handleEnded = () => {
      playNext();
    };

    video.addEventListener('ended', handleEnded);
    return () => video.removeEventListener('ended', handleEnded);
  }, [playNext, playlist.length, previewItem]);

  if (!previewItem) {
    return (
      <div className="h-full min-w-0 flex flex-col items-center justify-center text-muted-foreground bg-foreground/[0.06] dark:bg-muted/60">
        <div className="flex flex-col items-center gap-2">
          <Video className="h-12 w-12 opacity-30" />
          <p className="text-sm">点击图片或视频预览</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full min-w-0 flex flex-col bg-foreground/[0.06] dark:bg-muted/60">
      <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden [container-type:size]">
        {previewItem.type === "image" ? (
          <div className="relative inline-block max-h-full max-w-full">
            <LocalImage
              src={previewItem.url}
              alt={previewItem.name || "Preview"}
              className="block max-w-[100cqw] max-h-[100cqh] object-contain"
              eager
            />
            <ResolutionBadge src={previewItem.url} />
          </div>
        ) : (
          <video
            ref={videoRef}
            src={previewItem.url}
            controls
            className="max-w-full max-h-full"
          >
            Your browser does not support the video tag.
          </video>
        )}
      </div>
      {previewItem.name && (
        <div className="p-2 bg-background/80 text-center text-sm truncate">
          {previewItem.name}
        </div>
      )}
    </div>
  );
}
