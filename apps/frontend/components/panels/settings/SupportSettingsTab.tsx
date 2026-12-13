import { useState } from "react";
import { Coffee, ImageOff } from "lucide-react";
import wechatPayImg from "@/assets/donate/wechat-pay.jpg";
import alipayPayImg from "@/assets/donate/alipay-pay.jpg";
import wechatFriendImg from "@/assets/donate/wechat-friend.jpg";
import { ScrollArea } from "@/components/ui/scroll-area";

function SupportQr({ src, alt, aspectRatio }: { src: string; alt: string; aspectRatio: string }) {
  const [failed, setFailed] = useState(false);
  const className = "h-auto w-[240px] max-w-full rounded";
  return failed ? (
    <div data-support-qr-failed={alt} style={{ aspectRatio }} className={`${className} flex flex-col items-center justify-center gap-2 bg-muted text-sm text-muted-foreground`}>
      <ImageOff className="h-5 w-5" aria-hidden="true" />
      {alt}加载失败
    </div>
  ) : (
    <img src={src} alt={alt} style={{ aspectRatio }} className={className} onError={() => setFailed(true)} />
  );
}

export function SupportSettingsTab() {
  return (
    <ScrollArea className="h-full">
      <div className="p-8 w-full space-y-8">
        <div className="text-center space-y-2">
          <h3 className="text-2xl font-bold text-foreground flex items-center justify-center gap-2">
            <Coffee className="h-6 w-6 text-warning" />
            请作者喝杯咖啡
          </h3>
          <p className="text-sm text-muted-foreground">
            漫影工作室是免费开源项目，如果它对你有帮助，欢迎扫码请作者喝杯咖啡 ☕，你的支持是持续更新的动力。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="rounded-xl border border-border bg-card p-5 text-center space-y-3">
            <p className="text-sm font-medium text-foreground">微信支付</p>
            <div className="bg-white rounded-lg p-3 inline-block max-w-full">
              <SupportQr src={wechatPayImg} alt="微信收款码" aspectRatio="1280 / 1769" />
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card p-5 text-center space-y-3">
            <p className="text-sm font-medium text-foreground">支付宝</p>
            <div className="bg-white rounded-lg p-3 inline-block max-w-full">
              <SupportQr src={alipayPayImg} alt="支付宝收款码" aspectRatio="1350 / 2025" />
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 text-center space-y-3">
          <p className="text-sm font-medium text-foreground">联系作者</p>
          <p className="text-xs text-muted-foreground">竹海晨金 · 提需求、交流合作、反馈 Bug</p>
          <div className="bg-white rounded-lg p-3 inline-block max-w-full">
            <SupportQr src={wechatFriendImg} alt="作者微信" aspectRatio="1268 / 1729" />
          </div>
        </div>
      </div>
    </ScrollArea>
  );
}
