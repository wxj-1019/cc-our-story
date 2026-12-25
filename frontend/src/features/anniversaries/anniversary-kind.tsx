import {
  Award,
  CalendarHeart,
  Gift,
  Heart,
  HeartHandshake,
  House,
  MapPin,
  Sparkles,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

/** 纪念日分类在页面上配的图标。键名是接口给的写法（小驼峰的英文）。 */
const icons: Record<string, LucideIcon> = {
  love: Heart,
  birthday: Gift,
  firstMeeting: UsersRound,
  wedding: CalendarHeart,
  travel: MapPin,
  festival: Sparkles,
  promise: HeartHandshake,
  family: House,
  milestone: Award,
  custom: CalendarHeart,
};

/** 某个分类的图标；不认识的（以后新加的、还没配图标的）按「特别日子」算。 */
export function kindIcon(kind: string | null | undefined): LucideIcon {
  return (kind ? icons[kind] : undefined) ?? CalendarHeart;
}
