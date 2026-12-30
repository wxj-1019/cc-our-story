"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Eye, ImagePlus, Lock } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import { useForm, useWatch, type UseFormRegisterReturn } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Cover } from "@/components/ui/cover";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError } from "@/lib/api-error";
import type { AdminMomentEdit, AdminMomentSaved } from "@/lib/api-types";
import { apiSend } from "@/lib/client-api";
import { cn } from "cn";
import { UnsavedGuard } from "../unsaved-guard";
import { uploadImages } from "./image-upload";
import { MarkdownComposer } from "./markdown-composer";
import { IMAGE_ACCEPT, uploadToLibrary } from "./media-requests";
import {
  carryOver,
  clearMomentDraft,
  draftTime,
  loadMomentDraft,
  sameDraft,
  saveMomentDraft,
  takeCarriedOver,
  type MomentDraft,
} from "./moment-draft";
import {
  describeSaveFailure,
  momentSchema,
  momentValues,
  newMomentValues,
  savedMessage,
  toSaveRequest,
  type MomentField,
  type MomentValues,
} from "./moment-schema";

/** 保存失败时把错误放回各自的栏目旁边；后端认的栏目名和表单里的一致。 */
function applyFieldErrors(
  setError: (
    name: MomentField,
    error: { type: string; message: string },
  ) => void,
  fields: Partial<Record<MomentField, string>>,
): void {
  for (const field of Object.keys(fields) as MomentField[]) {
    const message = fields[field];
    if (message) setError(field, { type: "server", message });
  }
}

/**
 * 新建和编辑共用的那一整页表单。
 * 密码只写不读：编辑时接口只告诉「有没有」，表单里留空就是不改。
 */
export function MomentEditor({ moment }: { moment: AdminMomentEdit | null }) {
  const router = useRouter();
  const pathname = usePathname();
  // 在「写一篇」这一页已经建出来的那一篇：跳转没成、人又按保存时，要改它而不是再建一篇。
  const [created, setCreated] = useState<AdminMomentSaved | null>(null);
  // 草稿记在哪一篇名下。新建成功后这一页其实就是在编辑刚建的那一篇了，草稿跟着记到它名下。
  const draftKey = moment?.id ?? created?.id ?? "new";
  // 这一页是为什么打开的：只有在这个身份下才去看「浏览器里有没有没保存的内容」。
  // 新建成功后换了身份，眼前这份内容就是全部，不该再冒出「恢复」。
  const [openedAs] = useState(draftKey);
  const [defaults] = useState(() =>
    moment ? momentValues(moment) : newMomentValues(),
  );

  const {
    register,
    handleSubmit,
    control,
    getValues,
    setValue,
    reset,
    setFocus,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<MomentValues>({
    resolver: zodResolver(momentSchema),
    defaultValues: defaults,
  });

  const [failure, setFailure] = useState<string | null>(null);
  // 登录过期了的失败要配一个「重新登录」的入口。
  const [expired, setExpired] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editingPassword, setEditingPassword] = useState(false);
  const [draftOffer, setDraftOffer] = useState<{
    values: MomentDraft;
    time: string;
  } | null>(null);
  const coverInput = useRef<HTMLInputElement | null>(null);
  const formElement = useRef<HTMLFormElement | null>(null);
  // 停手之后「一会儿再存」的那个计时器；没挂着的时候是 null。
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 「有没有未保存的改动」「草稿记在哪一篇名下」各留一份：计时器到点、页面卸载时拿不到最新的渲染结果。
  const unsaved = useRef(false);
  const draftOwner = useRef<number | "new">(draftKey);

  // 用 useWatch 订阅：只在用到的这几栏变了的时候重画。
  const coverUrl = useWatch({ control, name: "coverUrl" });
  const summary = useWatch({ control, name: "summary" });
  const password = useWatch({ control, name: "password" });
  const clearPassword = useWatch({ control, name: "clearPassword" });
  // 注意一定要从表单里读：全局有一个同名的 window.status（浏览器状态栏的文字），不声明也不会报错。
  const status = useWatch({ control, name: "status" });

  const hasPassword = moment?.hasPassword === true;
  const removingPassword = hasPassword && clearPassword;
  const showPasswordInput =
    !hasPassword || editingPassword || (!clearPassword && password !== "");

  useEffect(() => {
    unsaved.current = isDirty;
    draftOwner.current = draftKey;
  }, [isDirty, draftKey]);

  // 回来的时候看看浏览器里有没有没保存的内容；和服务端那一份一样就不提。
  useEffect(() => {
    if (draftKey !== openedAs) return;
    // 刚从「写一篇」转过来的：保存的那一会儿又写了些，原样放回表单，不用再问。
    const carried =
      typeof draftKey === "number" ? takeCarriedOver(draftKey) : null;
    if (carried) {
      // 默认值仍是服务端那一份：带过来的内容和服务端的不一样，所以算有改动。
      reset(carried, { keepDefaultValues: true });
      return;
    }
    const draft = loadMomentDraft(draftKey);
    if (!draft || sameDraft(draft, defaults)) return;
    const timer = setTimeout(
      () => setDraftOffer({ values: draft, time: draftTime(draft.savedAt) }),
      0,
    );
    return () => clearTimeout(timer);
  }, [draftKey, openedAs, defaults, reset]);

  const cancelDraftSave = useCallback(() => {
    const timer = draftTimer.current;
    if (timer === null) return;
    draftTimer.current = null;
    clearTimeout(timer);
  }, []);

  // 有未保存的改动就留底；没有就把以前的草稿收走（改了又改回去，或者刚保存成功），
  // 免得下次回来拿着一份过时的内容问「要不要恢复」。密码不留（存的时候只挑该存的几栏）。
  const writeDraft = useCallback(() => {
    if (unsaved.current) saveMomentDraft(draftOwner.current, getValues());
    else clearMomentDraft(draftOwner.current);
  }, [getValues]);

  // 边写边在浏览器里留底，但停手一会儿再存：边写边往浏览器里写个不停没有必要。
  // 这里只挂计时器，不读表单：React 的输入处理挂在页面根部，比这个监听晚，此刻读到的会少最后一个字。
  const scheduleDraftSave = useCallback(() => {
    cancelDraftSave();
    draftTimer.current = setTimeout(() => {
      draftTimer.current = null;
      writeDraft();
    }, 600);
  }, [cancelDraftSave, writeDraft]);

  // 把挂着的「一会儿再存」现在就结掉：要离开这一页了，或者页面正在卸载（比如拦不住的后退）。没挂着就不动。
  const settleDraft = useCallback(() => {
    if (draftTimer.current === null) return;
    cancelDraftSave();
    writeDraft();
  }, [cancelDraftSave, writeDraft]);

  useEffect(() => {
    const form = formElement.current;
    if (!form) return;
    form.addEventListener("input", scheduleDraftSave);
    form.addEventListener("change", scheduleDraftSave);
    return () => {
      form.removeEventListener("input", scheduleDraftSave);
      form.removeEventListener("change", scheduleDraftSave);
      // 后退键拦不住：页面卸载时把还没存的改动留下。
      settleDraft();
    };
  }, [scheduleDraftSave, settleDraft]);

  function restoreDraft() {
    if (!draftOffer) return;
    reset(
      { ...draftOffer.values, password: "", clearPassword: false },
      // 默认值仍是服务端那一份：「有没有改过」还是和已经保存的内容比。
      { keepDefaultValues: true },
    );
    setDraftOffer(null);
  }

  function discardDraft() {
    clearMomentDraft(draftKey);
    setDraftOffer(null);
  }

  const submit = handleSubmit(
    async (values) => {
      setFailure(null);
      setExpired(false);
      try {
        // 在「写一篇」这一页已经建出来过：那之后保存都是改那一篇，不能再建一篇。
        const editing = moment?.id ?? created?.id ?? null;
        const savedMoment = await apiSend<AdminMomentSaved>(
          editing === null
            ? "/api/v1/admin/moments"
            : `/api/v1/admin/moments/${editing}`,
          toSaveRequest(values),
        );
        if (editing === null) setCreated(savedMoment);
        const message = savedMessage(editing === null, values.status);
        // 草稿在前台看不到，所以只有发布了才给「查看」。
        const notifySaved = (extra = "") => {
          if (values.status !== "published") {
            toast.success(message + extra);
            return;
          }
          toast.success(message + extra, {
            action: {
              label: "查看",
              onClick: () =>
                window.open(savedMoment.url, "_blank", "noopener,noreferrer"),
            },
          });
        };

        // 表单现在的内容。存下之后密码栏本来就要清空（它只写不读），「去掉密码」也已经办完；
        // 保存的那一会儿要是又在密码框里写了别的，那是要留到下一次保存的。
        const latest = getValues();
        const settled: MomentValues = {
          ...latest,
          password: latest.password === values.password ? "" : latest.password,
          clearPassword: false,
        };
        // 刚存下去的那一版，从此就是「原来的样子」。
        const saved: MomentValues = {
          ...values,
          password: "",
          clearPassword: false,
        };
        clearMomentDraft(draftKey);

        if (sameDraft(settled, saved) && settled.password === "") {
          // 保存的那一会儿人没动。表单和没改过一样了，跳走时离开保护自然不问；
          // 万一跳转没成（比如断网）、人还停在这一页，之后再改照样算未保存，保护不会失效。
          // 挂着的停手计时器到点时看到「没有未保存的改动」，不会把这一页再写成草稿。
          reset(saved, { keepDefaultValues: false });
          notifySaved();
          router.push("/admin/moments");
          return;
        }

        // 人没停手：保存的那一会儿又写了几处，这些还没存进记录。不能跳走把它们带走。
        const again = "保存的时候你又改了几处，还没存，记得再存一次。";
        // 先让表单认「存下去的那一版」是原来的样子，再把人写的放回去，于是它们算未保存。
        reset(saved, { keepDefaultValues: false });
        reset(settled, { keepDefaultValues: true });
        if (moment) {
          // 编辑：留在这一页接着写。
          saveMomentDraft(draftKey, settled);
          notifySaved(again);
          // 这一篇在服务端已经变了（上了锁、发布了）：页面上「查看」、密码那几块换成新的样子。
          router.refresh();
          return;
        }

        // 新建：这一篇已经有了编号，再按保存就是改它。转到它的编辑页，刚写的内容原样带过去。
        // 万一跳转没成，人留在这一页：表单、草稿也都已经记在这一篇名下，接着写、接着存都不乱。
        carryOver(savedMoment.id, settled);
        saveMomentDraft(savedMoment.id, settled);
        notifySaved(again);
        router.replace(`/admin/moments/edit/${savedMoment.id}`);
      } catch (error) {
        const outcome = describeSaveFailure(error);
        applyFieldErrors(setError, outcome.fields);
        // 每一栏都已经在旁边说了的时候，message 是 null：顶部不再重复念一句。
        setFailure(outcome.message);
        setExpired(error instanceof ApiError && error.status === 401);
        if (outcome.firstField) setFocus(outcome.firstField);
      }
    },
    (invalid) => {
      const first = Object.keys(invalid)[0];
      setFailure("还有几项没填好。");
      if (first) setFocus(first as keyof MomentValues);
    },
  );

  async function uploadCover(file: File) {
    setUploading(true);
    try {
      const report = await uploadImages([file], {
        upload: (image, onProgress) => uploadToLibrary(image, onProgress),
      });
      const url = report.urls[0];
      if (!url) {
        toast.error(report.failure ?? "封面没有传上去。");
        return;
      }
      setValue("coverUrl", url, { shouldDirty: true, shouldValidate: true });
      scheduleDraftSave();
      toast.success("封面已换上。");
    } finally {
      setUploading(false);
    }
  }

  function pickCover(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    // 清掉选中的文件：同一张再选一次也要能触发。
    event.currentTarget.value = "";
    if (file) void uploadCover(file);
  }

  const dirty = isDirty || uploading;
  const passwordErrorId = "moment-password-error";
  const dateErrorId = "moment-date-error";
  const titleErrorId = "moment-title-error";

  return (
    <UnsavedGuard
      dirty={dirty}
      onBeforeLeave={settleDraft}
      description={
        <>
          {isSubmitting
            ? "正在保存。现在离开的话，回头到列表里看一眼它存上没有。"
            : "现在离开后，本页刚刚做的修改不会存成记录。"}
          {isDirty && " 浏览器里留着一份草稿，回来还能接着写。"}
        </>
      }
    >
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10">
        <form
          ref={formElement}
          noValidate
          onSubmit={(event) => {
            // 上一次保存还没回来：按钮已经禁用了，这里再把「按回车」和程序触发的提交也拦住，
            // 免得同一篇被存两遍。
            if (isSubmitting) {
              event.preventDefault();
              return;
            }
            void submit(event);
          }}
        >
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <Link
                href="/admin/moments"
                prefetch={false}
                className="inline-flex min-h-11 items-center gap-1 rounded-full text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                全部记录
              </Link>
              <h1 className="mt-1 font-serif text-2xl tracking-tight sm:text-3xl">
                {moment ? "编辑这篇记录" : "写一篇新的"}
              </h1>
            </div>
            <div className="flex items-center gap-2">
              {moment && moment.status === "published" && (
                <ButtonLink
                  href={moment.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="ghost"
                >
                  <Eye className="size-4" aria-hidden="true" />
                  查看
                </ButtonLink>
              )}
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "正在保存…" : "保存"}
              </Button>
            </div>
          </header>

          {failure && (
            <p
              role="alert"
              className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive"
            >
              <span>{failure}</span>
              {expired && (
                <Link
                  href={`/login?returnUrl=${encodeURIComponent(pathname)}`}
                  prefetch={false}
                  className="font-medium underline underline-offset-4"
                >
                  重新登录
                </Link>
              )}
            </p>
          )}

          {draftOffer && (
            <div
              role="status"
              className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-pink-softer px-4 py-3 text-sm"
            >
              <span className="min-w-48 flex-1 basis-48">
                浏览器里留着一份 {draftOffer.time} 没保存的内容。
              </span>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  restoreDraft();
                }}
              >
                恢复
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={discardDraft}
              >
                不要了
              </Button>
            </div>
          )}

          <div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,21rem)] xl:gap-6">
            <div className="min-w-0 space-y-4">
              <div className="flex flex-col gap-1.5 border-b border-border pb-2">
                <Label htmlFor="moment-title" className="sr-only">
                  标题
                </Label>
                <Input
                  id="moment-title"
                  placeholder="标题"
                  maxLength={180}
                  autoComplete="off"
                  autoFocus={!moment}
                  className="min-h-11 rounded-none border-0 bg-transparent px-0 py-1 font-serif text-2xl shadow-none focus-visible:ring-0 md:text-3xl dark:bg-transparent"
                  aria-invalid={errors.title ? true : undefined}
                  aria-describedby={errors.title ? titleErrorId : undefined}
                  {...register("title")}
                />
                {errors.title && (
                  <p id={titleErrorId} className="text-sm text-destructive">
                    {errors.title.message}
                  </p>
                )}
              </div>

              {/* 正文输入框在组合器里面；标签放这儿，读屏才知道那一大块是什么。 */}
              <Label htmlFor="moment-content" className="sr-only">
                正文
              </Label>
              <MarkdownComposer
                id="moment-content"
                registration={register("content")}
                getContent={() => getValues("content")}
                setContent={(content) => {
                  setValue("content", content, { shouldDirty: true });
                  scheduleDraftSave();
                }}
                onBusyChange={setUploading}
                invalid={errors.content ? true : undefined}
                describedBy={
                  errors.content ? "moment-content-error" : undefined
                }
              />
              {errors.content && (
                <p
                  id="moment-content-error"
                  className="text-sm text-destructive"
                >
                  {errors.content.message}
                </p>
              )}
            </div>

            <div className="space-y-4">
              <Panel title="发布">
                <p
                  id="moment-status-label"
                  className="mb-2 text-sm font-medium"
                >
                  状态
                </p>
                <div
                  role="radiogroup"
                  aria-labelledby="moment-status-label"
                  aria-describedby={
                    errors.status ? "moment-status-error" : undefined
                  }
                  className="grid grid-cols-2 gap-2"
                >
                  <StatusOption
                    value="published"
                    label="发布"
                    hint="前台马上能看到"
                    registration={register("status")}
                    invalid={errors.status ? true : false}
                  />
                  <StatusOption
                    value="draft"
                    label="存为草稿"
                    hint="只有后台能看到"
                    registration={register("status")}
                    invalid={errors.status ? true : false}
                  />
                </div>
                {errors.status && (
                  <p
                    id="moment-status-error"
                    className="mt-1.5 text-sm text-destructive"
                  >
                    {errors.status.message}
                  </p>
                )}

                <Field
                  id="moment-date"
                  label="发生日期"
                  hint="可以补记很久以前的事，时间轴按它排；留空就按现在算。"
                  error={errors.momentDate?.message}
                >
                  <Input
                    id="moment-date"
                    type="datetime-local"
                    step={60}
                    aria-invalid={errors.momentDate ? true : undefined}
                    aria-describedby={
                      errors.momentDate ? dateErrorId : "moment-date-hint"
                    }
                    {...register("momentDate")}
                  />
                </Field>

                <Button
                  type="submit"
                  className="mt-4 w-full"
                  disabled={isSubmitting}
                >
                  {isSubmitting
                    ? "正在保存…"
                    : status === "draft"
                      ? "存为草稿"
                      : moment
                        ? "保存并发布"
                        : "发布"}
                </Button>
              </Panel>

              <Panel title="封面">
                <div className="max-w-xs">
                  {coverUrl ? (
                    <Cover
                      src={coverUrl}
                      alt=""
                      className="aspect-video rounded-xl"
                    />
                  ) : (
                    <p className="grid aspect-video place-items-center rounded-xl border border-dashed border-border px-4 text-center text-xs text-muted-foreground">
                      还没有封面
                    </p>
                  )}
                </div>
                <Field
                  id="moment-cover-url"
                  label="封面图地址"
                  hint="填图片库里的地址，或者直接上传一张。"
                  error={errors.coverUrl?.message}
                  className="mt-3"
                >
                  <Input
                    id="moment-cover-url"
                    autoComplete="off"
                    aria-invalid={errors.coverUrl ? true : undefined}
                    aria-describedby={
                      errors.coverUrl
                        ? "moment-cover-url-error"
                        : "moment-cover-url-hint"
                    }
                    {...register("coverUrl")}
                  />
                </Field>
                <input
                  ref={coverInput}
                  type="file"
                  aria-label="选择封面图片"
                  accept={IMAGE_ACCEPT}
                  className="sr-only"
                  tabIndex={-1}
                  onChange={pickCover}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 w-full"
                  disabled={uploading}
                  onClick={() => coverInput.current?.click()}
                >
                  <ImagePlus className="size-4" aria-hidden="true" />
                  {uploading ? "正在上传…" : "上传封面"}
                </Button>
              </Panel>

              <Panel title="这一刻">
                <Field
                  id="moment-mood"
                  label="心情"
                  optional
                  error={errors.mood?.message}
                >
                  <Input
                    id="moment-mood"
                    maxLength={32}
                    placeholder="今天的心情"
                    aria-invalid={errors.mood ? true : undefined}
                    aria-describedby={
                      errors.mood ? "moment-mood-error" : undefined
                    }
                    {...register("mood")}
                  />
                </Field>
                <Field
                  id="moment-location"
                  label="地点"
                  optional
                  error={errors.location?.message}
                  className="mt-4"
                >
                  <Input
                    id="moment-location"
                    maxLength={120}
                    placeholder="在哪里"
                    aria-invalid={errors.location ? true : undefined}
                    aria-describedby={
                      errors.location ? "moment-location-error" : undefined
                    }
                    {...register("location")}
                  />
                </Field>
              </Panel>

              <Panel title="摘要">
                <Field
                  id="moment-summary"
                  label="摘要"
                  hint="显示在列表里；留空时自动从正文截取。"
                  error={errors.summary?.message}
                >
                  <Textarea
                    id="moment-summary"
                    rows={4}
                    maxLength={400}
                    aria-invalid={errors.summary ? true : undefined}
                    aria-describedby={
                      errors.summary
                        ? "moment-summary-error"
                        : "moment-summary-hint"
                    }
                    {...register("summary")}
                  />
                </Field>
                <p className="mt-1.5 text-right text-xs text-muted-foreground tabular-nums">
                  {summary.length}/400
                </p>
              </Panel>

              <Panel title="更多">
                <Field
                  id="moment-slug"
                  label="地址短名"
                  hint={
                    moment
                      ? "改了以后这篇的地址会跟着变。"
                      : "留空时按标题自动生成。"
                  }
                  error={errors.slug?.message}
                >
                  <Input
                    id="moment-slug"
                    maxLength={80}
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={errors.slug ? true : undefined}
                    aria-describedby={
                      errors.slug ? "moment-slug-error" : "moment-slug-hint"
                    }
                    {...register("slug")}
                  />
                </Field>

                <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-pink-dark"
                    {...register("allowComment")}
                  />
                  允许留言
                </label>

                <div className="mt-4 border-t border-border pt-4">
                  {removingPassword ? (
                    <p className="flex min-h-11 flex-wrap items-center gap-2 text-sm text-destructive">
                      保存后这篇记录就不再上锁。
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setValue("clearPassword", false, {
                            shouldDirty: true,
                          })
                        }
                      >
                        保留密码
                      </Button>
                    </p>
                  ) : showPasswordInput ? (
                    <>
                      <Label htmlFor="moment-password">访问密码</Label>
                      <Input
                        id="moment-password"
                        type="password"
                        autoComplete="new-password"
                        maxLength={128}
                        className="mt-1.5"
                        placeholder={
                          hasPassword ? "输入新的密码" : "不为空即上锁"
                        }
                        aria-invalid={errors.password ? true : undefined}
                        aria-describedby={
                          errors.password ? passwordErrorId : undefined
                        }
                        {...register("password")}
                      />
                      {errors.password ? (
                        <p
                          id={passwordErrorId}
                          className="mt-1.5 text-sm text-destructive"
                        >
                          {errors.password.message}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          {hasPassword ? "留空就是不改。" : "不为空即上锁。"}
                        </p>
                      )}
                      {hasPassword && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="mt-1"
                          onClick={() => {
                            setEditingPassword(false);
                            setValue("password", "", { shouldDirty: false });
                          }}
                        >
                          不改密码
                        </Button>
                      )}
                    </>
                  ) : (
                    <p className="flex min-h-11 flex-wrap items-center gap-2 text-sm">
                      <Lock
                        className="size-4 text-pink-dark"
                        aria-hidden="true"
                      />
                      已设置访问密码
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingPassword(true)}
                      >
                        更改密码
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() =>
                          setValue("clearPassword", true, { shouldDirty: true })
                        }
                      >
                        去掉密码
                      </Button>
                    </p>
                  )}
                  {/* 「去掉密码」记在表单里，好让「有没有改过」也算上它。 */}
                  <input
                    type="checkbox"
                    aria-label="去掉访问密码"
                    className="sr-only"
                    tabIndex={-1}
                    {...register("clearPassword")}
                  />
                </div>
              </Panel>
            </div>
          </div>
        </form>

        <noscript>
          <p className="noscript-note mt-4 rounded-xl">
            保存记录、上传图片需要启用 JavaScript。
          </p>
        </noscript>
      </div>
    </UnsavedGuard>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-card-sm sm:p-5">
      <h2 className="mb-3 font-serif text-lg">{title}</h2>
      {children}
    </section>
  );
}

function Field({
  id,
  label,
  hint,
  optional = false,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  optional?: boolean;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {optional && (
          <span className="text-xs font-normal text-muted-foreground">
            可不填
          </span>
        )}
      </Label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p
          id={`${id}-hint`}
          className="text-xs leading-relaxed text-muted-foreground"
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function StatusOption({
  value,
  label,
  hint,
  registration,
  invalid,
}: {
  value: "published" | "draft";
  label: string;
  hint: string;
  registration: UseFormRegisterReturn;
  invalid: boolean;
}) {
  return (
    <label
      className={cn(
        "flex min-h-16 cursor-pointer flex-col justify-center gap-0.5 rounded-2xl border border-border px-3 py-2.5 text-sm transition-colors",
        "has-[:checked]:border-primary has-[:checked]:bg-pink-softer has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50",
        invalid && "border-destructive",
      )}
    >
      <input type="radio" value={value} className="sr-only" {...registration} />
      <span className="font-medium">{label}</span>
      <span className="text-xs text-muted-foreground">{hint}</span>
    </label>
  );
}
