import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LocalImage } from "@/components/ui/local-image";
import { Textarea } from "@/components/ui/textarea";

export type SClassGroupConfirmInputs = {
  gridUrl?: string;
  prompt: string;
};

export function SClassGroupConfirmPreview({ gridUrl, prompt }: SClassGroupConfirmInputs) {
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      toast.success("已复制提示词");
    } catch {
      toast.error("无法复制提示词，请选中文字后复制");
    }
  };

  return (
    <div className="mt-3 grid gap-2">
      {gridUrl && (
        <>
          <LocalImage src={gridUrl} alt="待生成视频的格子图" className="aspect-video w-full rounded-md bg-muted object-contain" />
          {/^(https?:\/\/|data:image\/|blob:)/i.test(gridUrl) && (
            <a
              className="w-fit rounded-sm text-sm text-primary underline underline-offset-2"
              href={gridUrl}
              download="格子图.png"
            >
              下载格子图
            </a>
          )}
        </>
      )}
      <Textarea aria-label="组视频提示词" rows={4} value={prompt} readOnly className="min-h-0 resize-none" />
      <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={() => { void copyPrompt(); }}>
        复制提示词
      </Button>
    </div>
  );
}
