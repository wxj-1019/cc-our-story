import { Kicker } from "@/components/ui/kicker";
import { BackupDownloads } from "./backup-downloads";

/** 导出备份：内容导出（可读文本）和完整备份（含密钥，别外传）。 */
export function BackupPageView() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>BACKUP</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        导出备份
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        内容导出是可以直接读的 Markdown、JSON
        和图片；完整备份则包含数据库、上传目录和 Data Protection 密钥。 两个 ZIP
        都在请求时现打包，里面可能含有口令哈希和密钥，请只放在自己手上，不要公开分享。
      </p>
      <BackupDownloads />
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          下载备份需要启用 JavaScript。
        </p>
      </noscript>
    </div>
  );
}
