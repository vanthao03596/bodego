import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { cn } from "../../src/lib/utils";
import type { FromPreview, ToPreview } from "../page";

export type Device = "computer" | "phone";
/** The edge of the drawn phone. */
const RIM = 6;
const widths: Record<Device, number> = { computer: 1280, phone: 390 };

/** The website itself, as wide as on that device, and shown as small as it has to be. */
export function PreviewFrame({
  device,
  onMessage,
  ...shown
}: Omit<ToPreview, "from" | "scale"> & {
  device: Device;
  onMessage: (message: FromPreview) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const width = widths[device];
  const rim = device === "phone" ? RIM : 0;
  const scale = room.width ? Math.min(1, (room.width - 2 * rim) / width) : 1;

  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return undefined;
    const measure = () =>
      setRoom({ width: at.clientWidth, height: at.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(at);
    return () => observer.disconnect();
  }, []);

  const send = useEffectEvent(() => {
    const message: ToPreview = { from: "editor", scale, ...shown };
    frame.current?.contentWindow?.postMessage(message, "*");
  });
  const hear = useEffectEvent(
    (event: MessageEvent<FromPreview | undefined>) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.data?.from !== "preview"
      )
        return;
      if (event.data.type === "ready") send();
      else onMessage(event.data);
    },
  );
  useEffect(() => {
    const listen = (event: MessageEvent<FromPreview | undefined>) =>
      hear(event);
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);
  const { page, selected, slide, over, go } = shown;
  useEffect(() => send(), [page, selected, slide, over, go, scale]);

  return (
    <div
      className={cn("size-full", device === "phone" ? "p-3 sm:py-5" : "sm:p-4")}
    >
      <div ref={box} className="relative size-full">
        <div
          className={cn(
            "mx-auto h-full overflow-hidden border-border-strong bg-surface",
            device === "phone"
              ? "box-border rounded-[1.75rem] border-[6px]"
              : "sm:rounded-lg sm:border",
          )}
          style={{
            width: device === "phone" ? width * scale + 2 * RIM : undefined,
          }}
        >
          <iframe
            ref={frame}
            title="Trang chủ, xem trước"
            src="preview.html"
            sandbox="allow-scripts"
            className="block origin-top-left border-0"
            style={{
              width,
              height: (room.height - 2 * rim) / scale,
              transform: `scale(${scale})`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
