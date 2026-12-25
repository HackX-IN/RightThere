import { Toast } from "@base-ui/react/toast";
import {
  CalendarCheck,
  type LucideIcon,
  MessageCircle,
  NotebookPen,
  ShieldCheck,
  TriangleAlert,
  X,
} from "lucide-react";
import { useRef } from "react";
import { BotAvatar, chatColors, readLook } from "../bots/avatar.tsx";
import { cards, useNotices } from "../lib/notices.ts";
import { Button } from "../ui/button.tsx";
import type { Notice, NoticeKind, NoticeTarget } from "./compose.ts";
import "./cards.css";

const ICONS: Record<NoticeKind, LucideIcon> = {
  approval: ShieldCheck,
  reply: MessageCircle,
  task: CalendarCheck,
  meeting: NotebookPen,
  problem: TriangleAlert,
};

/** Watches for news and shows it, as cards here or as notifications of the system. */
export function Notices(props: Parameters<typeof useNotices>[0]) {
  useNotices(props);
  return (
    <Toast.Provider toastManager={cards} limit={3}>
      <Toast.Portal>
        <Toast.Viewport className="notices" aria-label="Notifications">
          <Cards onOpen={props.onOpen} />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}

function Cards({ onOpen }: { onOpen: (target: NoticeTarget) => void }) {
  const { toasts, close } = Toast.useToastManager<Notice>();
  return toasts.map((toast) =>
    toast.data ? (
      <Card
        key={toast.id}
        toast={toast}
        notice={toast.data}
        onOpen={(target) => {
          close(toast.id);
          onOpen(target);
        }}
      />
    ) : null,
  );
}

function Card({
  toast,
  notice,
  onOpen,
}: {
  toast: Toast.Root.ToastObject<Notice>;
  notice: Notice;
  onOpen: (target: NoticeTarget) => void;
}) {
  const look = notice.bot ? readLook(notice.bot.avatar, notice.bot.id) : undefined;
  const Icon = notice.bad ? TriangleAlert : ICONS[notice.kind];
  const asks = notice.kind === "approval";
  const pressedAt = useRef({ x: 0, y: 0 });
  return (
    <Toast.Root
      toast={toast}
      swipeDirection={["right", "up"]}
      className="notice"
      style={look && chatColors(look)}
      onPointerDown={({ clientX: x, clientY: y }) => {
        pressedAt.current = { x, y };
      }}
      onClick={({ target, clientX, clientY }) => {
        // The buttons speak for themselves, and the end of a swipe is not a click.
        if ((target as Element).closest("button")) return;
        const { x, y } = pressedAt.current;
        if (Math.hypot(clientX - x, clientY - y) < 6) onOpen(notice.target);
      }}
    >
      <Toast.Content className="notice-content">
        <span className="notice-face" data-bare={!look || undefined} aria-hidden="true">
          {look ? (
            <BotAvatar look={look} size={34} mood={notice.bad ? "sad" : "idle"} />
          ) : (
            <Icon className="size-5" />
          )}
          {look ? (
            <span className="notice-badge" data-tone={notice.bad ? "bad" : asks ? "ask" : "plain"}>
              <Icon strokeWidth={2.4} />
            </span>
          ) : null}
        </span>
        <div className="min-w-0 flex-1">
          <Toast.Title className="line-clamp-2 pe-7 text-body text-balance font-medium text-ink wrap-anywhere" />
          <Toast.Description className="mt-0.5 line-clamp-3 text-body-sm text-pretty text-ink-secondary wrap-anywhere" />
          <div className="mt-2.5 flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate text-label text-ink-tertiary">
              {notice.place}
            </span>
            <Toast.Action
              render={<Button size="sm" variant={asks ? "bot" : "secondary"} />}
              onClick={() => onOpen(notice.target)}
            >
              {notice.action}
            </Toast.Action>
          </div>
        </div>
        <Toast.Close aria-label="Dismiss" className="notice-close">
          <X aria-hidden="true" />
        </Toast.Close>
      </Toast.Content>
    </Toast.Root>
  );
}
