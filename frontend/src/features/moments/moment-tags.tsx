import { Clock, Lock, LockOpen, MapPin, Smile } from "lucide-react";
import type { ReactNode } from "react";
import { MetaTag } from "@/components/ui/meta-tag";
import type { MomentCard } from "@/lib/api-types";

type TagSource = Pick<
  MomentCard,
  "mood" | "location" | "loveDay" | "isLocked" | "isProtected"
>;

/**
 * 心情、地点、在一起第几天、是否上锁。
 * 上锁又没解开时后端只给一句提示当摘要，所以锁定状态在这里单独标出来。
 * leading 是排在最前面的一个标签，列表页在手机上用它放日期。
 */
export function MomentTags({
  moment,
  showDay = true,
  leading,
}: {
  moment: TagSource;
  showDay?: boolean;
  leading?: ReactNode;
}) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {leading}
      {moment.mood && <MetaTag icon={Smile}>{moment.mood}</MetaTag>}
      {moment.location && <MetaTag icon={MapPin}>{moment.location}</MetaTag>}
      {showDay && moment.loveDay > 0 && (
        <MetaTag icon={Clock}>第 {moment.loveDay} 天</MetaTag>
      )}
      {moment.isProtected && (
        <MetaTag
          icon={moment.isLocked ? Lock : LockOpen}
          tone={moment.isLocked ? "locked" : "unlocked"}
        >
          {moment.isLocked ? "已上锁" : "已解锁"}
        </MetaTag>
      )}
    </span>
  );
}
