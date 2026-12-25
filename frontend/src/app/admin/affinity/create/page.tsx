import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AffinityQuestionForm } from "@/features/admin/affinity/affinity-question-form";
import { Kicker } from "@/components/ui/kicker";
import { getAdminAffinity, getBootstrap } from "@/lib/api";

export const metadata: Metadata = { title: "创建题目" };

/** 出一道心有灵犀的题；可选的分类由接口给，免得前后端两份清单。 */
export default async function CreateAffinityQuestionPage() {
  const bootstrap = await getBootstrap();
  if (bootstrap.site.personalMode) notFound();

  const data = await getAdminAffinity("");
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <Kicker>NEW QUESTION</Kicker>
      <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
        创建题目
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        题目创建即封存：启封前不会公开，也不能修改或删除。
      </p>
      <AffinityQuestionForm categories={data.categories} />
      <noscript>
        <p className="noscript-note mt-6 rounded-xl">
          创建题目需要启用
          JavaScript；已有的封存题目和共同作答记录可以在题库列表里阅读。
        </p>
      </noscript>
    </div>
  );
}
