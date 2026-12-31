import type { ReactNode } from "react";

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** 内层面板样式；不同面板的高度/滚动策略不一样。 */
  panelClassName: string;
  children: ReactNode;
}

/** 四个面板共用的遮罩 + 容器。 */
export function Modal({ open, onClose, panelClassName, children }: ModalProps) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div className={panelClassName} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
