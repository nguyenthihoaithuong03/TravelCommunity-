import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type CSSProperties, type ReactNode, type Dispatch, type SetStateAction } from "react";

import { useLocation } from "react-router-dom";

type HeaderPanel = "chat" | "notifications" | null;

interface SlotValue {
  activePanel: HeaderPanel;
  setActivePanel: Dispatch<SetStateAction<HeaderPanel>>;
  target: HTMLDivElement | null;
  registerSlot: (node: HTMLDivElement | null) => void;
  panelStyle: CSSProperties;
}
const SlotContext = createContext<SlotValue | null>(null);
export function ChatLauncherSlotProvider({ children }: { children: ReactNode }) {
  const [activePanel, setActivePanel] = useState<HeaderPanel>(null);
  const { key } = useLocation();
  useEffect(() => { setActivePanel(null); }, [key]);
  const [target, registerSlot] = useState<HTMLDivElement | null>(null);
  const [panelStyle, setPanelStyle] = useState<CSSProperties>({});
  // Display geometry only. No chat data or Socket ownership.
  useLayoutEffect(() => {
    if (!target) return;
    const update = () => {
      const rect = target.getBoundingClientRect();
      const header = target.closest("header")?.getBoundingClientRect();
      const width = Math.min(390, window.innerWidth - 20);
      const left = Math.max(10, Math.min(rect.right - width, window.innerWidth - width - 10));
      const top = Math.max(10, Math.min((header?.bottom ?? rect.bottom) + 8, window.innerHeight - 100));
      setPanelStyle({
        "--chat-panel-top": top + "px",
        "--chat-panel-left": left + "px",
        "--chat-panel-height": Math.max(80, window.innerHeight - top - 10) + "px",
      } as CSSProperties);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(target);
    const header = target.closest("header");
    if (header) observer.observe(header);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [target]);
  const value = useMemo(() => ({ target, registerSlot, panelStyle, activePanel, setActivePanel }), [target, panelStyle, activePanel]);
  return <SlotContext.Provider value={value}>{children}</SlotContext.Provider>;
}
export function useChatLauncherSlot() {
  const value = useContext(SlotContext);
  if (!value) throw new Error("Chat launcher requires ChatLauncherSlotProvider");
  return value;
}
