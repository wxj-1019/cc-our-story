"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ApiError, GENERIC_ERROR_MESSAGE } from "@/lib/api-error";
import { apiSend } from "@/lib/client-api";
import type { Ack, PushDeviceData } from "@/lib/api-types";

type PushTestResult = { ok: boolean; message: string };

/** 当前账号的浏览器推送设备；测试和移除都只针对选中的那一台。 */
export function DeviceList({ devices }: { devices: PushDeviceData[] }) {
  const router = useRouter();
  const [removing, setRemoving] = useState<PushDeviceData | null>(null);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState<number | null>(null);

  async function test(device: PushDeviceData) {
    if (testingId !== null) return;
    setTestingId(device.id);
    try {
      const result = await apiSend<PushTestResult>("/api/push/test", {
        deviceId: device.id,
      });
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    } catch (cause) {
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setTestingId(null);
    }
  }

  async function remove() {
    if (!removing || busy) return;
    setBusy(true);
    try {
      await apiSend<Ack>(
        `/api/v1/admin/notifications/devices/${removing.id}/delete`,
        {},
      );
      toast.success("这台设备已经移除。");
      setRemoving(null);
      router.refresh();
    } catch (cause) {
      toast.error(
        cause instanceof ApiError ? cause.message : GENERIC_ERROR_MESSAGE,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="push-devices" className="mt-8">
      <h2 id="push-devices" className="font-serif text-2xl">
        推送设备
      </h2>
      {devices.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">
          还没有设备开启浏览器推送。
        </p>
      ) : (
        <ul className="mt-4 grid gap-3" data-js-only="">
          {devices.map((device) => (
            <li
              key={device.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3"
            >
              <div>
                <p className="text-sm font-medium">{device.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {device.lastPushedAt
                    ? `最近推送 ${device.lastPushedAt}`
                    : "还没有推送过"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={testingId !== null}
                  onClick={() => void test(device)}
                  className="rounded-full"
                >
                  {testingId === device.id ? "正在测试…" : "发一条测试"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setRemoving(device)}
                  className="rounded-full text-destructive"
                >
                  移除这台设备
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title="移除推送设备"
        description={
          removing
            ? `「${removing.name}」将不再收到浏览器推送，其他设备不受影响。`
            : ""
        }
        confirmText="移除"
        tone="destructive"
        busy={busy}
        onConfirm={() => void remove()}
      />
    </section>
  );
}
