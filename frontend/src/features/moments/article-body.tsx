/**
 * 正文由后端用 Markdig 渲染、消毒并改写好图片，这里原样输出，不在前端再过一遍 Markdown 解析器。
 * 正文里的图片是一个个带 data-lightbox 的按钮，点击后由 ArticleLightbox 接管。
 */
export function ArticleBody({ html }: { html: string }) {
  return (
    <>
      <div
        className="article-body mt-8"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {/* 没有脚本时点图片不会有反应，别让它看着像能点。 */}
      <noscript>
        <style>{".article-body [data-lightbox]{cursor:default}"}</style>
      </noscript>
    </>
  );
}
