import {
  Archive,
  Bell,
  Camera,
  CalendarDays,
  CalendarHeart,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  MessageCircleHeart,
  Settings,
  Sparkles,
  Store,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

export type AdminSection = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** 只有两个人模式的站点才有；个人模式下不渲染，而不是只在浏览器里藏起来。 */
  coupleOnly?: boolean;
  /**
   * 新前台里这一块已经做好。
   * 还没迁过来的先标出来，不摆一个点开就是 404 的链接；做完一块就把这里改成 true。
   */
  ready?: boolean;
};

/** 后台的栏目。顺序和旧后台一致。 */
export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { href: "/admin", label: "总览", icon: LayoutDashboard, ready: true },
  { href: "/admin/moments", label: "点点滴滴", icon: Camera, ready: true },
  {
    href: "/admin/anniversaries",
    label: "纪念日",
    icon: CalendarHeart,
    ready: true,
  },
  {
    href: "/admin/affinity",
    label: "心有灵犀",
    icon: Sparkles,
    coupleOnly: true,
    ready: true,
  },
  {
    href: "/admin/shop",
    label: "心意商城",
    icon: Store,
    coupleOnly: true,
    ready: true,
  },
  {
    href: "/admin/comments",
    label: "留言",
    icon: MessageCircleHeart,
    ready: true,
  },
  {
    href: "/admin/atmosphere",
    label: "氛围组",
    icon: UsersRound,
    coupleOnly: true,
    ready: true,
  },
  {
    href: "/admin/cycles",
    label: "花信如期",
    icon: CalendarDays,
    coupleOnly: true,
    ready: true,
  },
  { href: "/admin/media", label: "图片", icon: ImageIcon, ready: true },
  {
    href: "/admin/notifications",
    label: "通知",
    icon: Bell,
    ready: true,
  },
  { href: "/admin/backup", label: "导出备份", icon: Archive, ready: true },
  { href: "/admin/settings", label: "站点设置", icon: Settings, ready: true },
  { href: "/admin/account", label: "账号", icon: KeyRound, ready: true },
];

/** 个人模式的站点只留下和「一个人」有关的栏目。 */
export function adminSections(personal: boolean): AdminSection[] {
  return ADMIN_SECTIONS.filter((item) => !item.coupleOnly || !personal);
}

/** 某个栏目是不是当前页：总览只在根路径；其余的，路径在它之后继续细分才算。 */
export function isAdminActive(pathname: string, href: string): boolean {
  return href === "/admin"
    ? pathname === "/admin"
    : pathname === href || pathname.startsWith(`${href}/`);
}
