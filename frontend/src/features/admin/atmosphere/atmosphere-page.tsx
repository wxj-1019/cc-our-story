import { Kicker } from "@/components/ui/kicker";
import { SectionHeading } from "@/components/ui/section-heading";
import { AtmosphereSettingsForm } from "./atmosphere-settings-form";
import { MemberActions } from "./member-actions";
import { ButtonLink } from "@/components/ui/button-link";
import type { AtmospherePage } from "@/lib/api-types";

/** 氛围组：几条公用规矩、角色清单和每个角色试写、复制、删除的入口。 */
export function AtmospherePageView({ data }: { data: AtmospherePage }) {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Kicker>ATMOSPHERE</Kicker>
          <h1 className="mt-3 font-serif text-3xl tracking-tight sm:text-4xl">
            氛围组
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            由模型扮演的几位「朋友」，会在合适的时候来留言。改的是站点配置文件，不是数据库。
          </p>
        </div>
        <ButtonLink href="/admin/atmosphere/edit" className="rounded-full px-5">
          添加角色
        </ButtonLink>
      </header>

      <AtmosphereSettingsForm settings={data.settings} />

      <section className="mt-10" aria-labelledby="atmosphere-members-title">
        <SectionHeading
          id="atmosphere-members-title"
          kicker="MEMBERS"
          title="角色清单"
          note={
            data.orphanCount > 0
              ? `另有 ${data.orphanCount} 条已删角色留下的留言`
              : undefined
          }
        />
        {data.members.length === 0 ? (
          <p className="mt-5 rounded-3xl border border-dashed border-border px-6 py-12 text-center text-sm text-muted-foreground">
            还没有角色。点「添加角色」起第一个。
          </p>
        ) : (
          <ul className="mt-5 grid gap-4 sm:grid-cols-2">
            {data.members.map((member) => (
              <li
                key={member.id}
                className="rounded-3xl border border-border bg-card p-5 shadow-card-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-serif text-xl">
                      {member.name}
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {member.model || "还没填模型"} ·{" "}
                      {member.enabled ? "启用中" : "已停用"} ·{" "}
                      {member.hasApiKey ? "已存 API Key" : "还没存 API Key"} ·
                      留过 {member.commentCount} 条
                    </p>
                  </div>
                  <ButtonLink
                    href={`/admin/atmosphere/edit?id=${encodeURIComponent(member.id)}`}
                    variant="ghost"
                    size="sm"
                    className="rounded-full"
                  >
                    编辑
                  </ButtonLink>
                </div>
                <MemberActions member={member} topics={data.topics} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
